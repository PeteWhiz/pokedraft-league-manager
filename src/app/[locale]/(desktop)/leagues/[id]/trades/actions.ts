"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  evaluateTradeFairness,
  observedSelectionRate,
  hasTradeCatalogEvidence,
  type TradeAssetInput,
} from "@/lib/analytics/trade-fairness";
import {
  DEFAULT_TIEBREAKER_CASCADE,
  type LeagueRulesetConfig,
} from "@/lib/governance/league-config";
import type { CompletedMatchRecord, ScoringModel } from "@/lib/engine/scoring-models";
import {
  computeInverseStandingsWaiverOrder,
  computeStandings,
  type SeasonCoach,
  type TiebreakerKey,
} from "@/lib/engine/tiebreakers";

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "Invalid UUID format"
  );

const proposeTradeSchema = z.object({
  leagueId: uuidSchema,
  recipientMemberId: uuidSchema,
  proposerRosterIds: z.array(uuidSchema).min(1).max(6),
  recipientRosterIds: z.array(uuidSchema).min(1).max(6),
  notes: z.string().max(400).optional(),
  submitImmediately: z.boolean().default(true),
});

const respondTradeSchema = z.object({
  leagueId: uuidSchema,
  tradeId: uuidSchema,
  decision: z.enum([
    "submit",
    "cancel",
    "accept",
    "reject",
    "veto",
    "complete",
  ]),
  vetoReason: z.string().max(400).optional(),
});

const submitWaiverSchema = z.object({
  leagueId: uuidSchema,
  addSpeciesId: uuidSchema,
  dropRosterId: uuidSchema.nullable().optional(),
  faabBid: z.number().int().min(0).max(500).default(0),
  priorityRank: z.number().int().min(1).max(20).default(1),
});

function revalidateTradePaths(leagueId: string) {
  revalidatePath(`/en/leagues/${leagueId}/trades`);
  revalidatePath(`/en/leagues/${leagueId}/standings`);
  revalidatePath(`/en/leagues/${leagueId}/governance`);
  revalidatePath(`/en/leagues/${leagueId}`);
}

export async function proposeTradeAction(rawInput: unknown) {
  const parsed = proposeTradeSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid trade proposal.",
    };
  }

  const {
    leagueId,
    recipientMemberId,
    proposerRosterIds,
    recipientRosterIds,
    notes,
    submitImmediately,
  } = parsed.data;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data: proposerMember } = await supabase
    .from("league_members")
    .select("id")
    .eq("league_id", leagueId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (!proposerMember) {
    return {
      ok: false as const,
      error: "Only active league members may propose trades.",
    };
  }

  if (proposerMember.id === recipientMemberId) {
    return {
      ok: false as const,
      error: "Cannot trade with yourself.",
    };
  }

  const { data: league } = await supabase
    .from("leagues")
    .select("regulation_id, config")
    .eq("id", leagueId)
    .single();

  const { data: snapshot } = await supabase
    .from("league_board_snapshots")
    .select("entries")
    .eq("league_id", leagueId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: analyticsRows } = league
    ? await supabase
        .from("mv_species_analytics")
        .select("species_id, draft_count, avg_cost_paid, games_brought_six, games_brought_four")
        .eq("regulation_id", league.regulation_id)
    : { data: [] };

  const { data: rosterRows } = await supabase
    .from("rosters")
    .select(
      "id, member_id, species_id, point_cost, tier_slot, species_catalog ( id, name_en, is_mega, type_primary, type_secondary, base_stats, abilities )"
    )
    .eq("league_id", leagueId)
    .in("member_id", [proposerMember.id, recipientMemberId])
    .eq("is_active", true);

  const snapshotMap = new Map<
    string,
    { point_cost?: number; tier_label?: string }
  >();
  if (Array.isArray(snapshot?.entries)) {
    for (const e of snapshot.entries as Array<Record<string, unknown>>) {
      if (typeof e.species_id === "string") {
        snapshotMap.set(e.species_id, {
          point_cost:
            typeof e.point_cost === "number" ? e.point_cost : undefined,
          tier_label:
            typeof e.tier_label === "string" ? e.tier_label : undefined,
        });
      }
    }
  }

  const analyticsMap = new Map(
    (analyticsRows ?? []).map((a) => [a.species_id, a])
  );

  const toAsset = (row: NonNullable<typeof rosterRows>[number]): TradeAssetInput => {
    const cat = Array.isArray(row.species_catalog)
      ? row.species_catalog[0]
      : row.species_catalog;
    const snap = snapshotMap.get(row.species_id);
    const mv = analyticsMap.get(row.species_id);
    const baseStatsRaw = (cat?.base_stats ?? {}) as Record<string, number>;
    return {
      rosterId: row.id,
      speciesId: row.species_id,
      nameEn: cat?.name_en ?? "Unknown",
      pointCost: row.point_cost > 0 ? row.point_cost : (snap?.point_cost ?? 10),
      tierLabel: row.tier_slot ?? snap?.tier_label ?? "B",
      isMega: Boolean(cat?.is_mega),
      typePrimary: cat?.type_primary ?? "Normal",
      typeSecondary: cat?.type_secondary ?? null,
      baseStats: {
        hp: Number(baseStatsRaw.hp ?? 80),
        atk: Number(baseStatsRaw.atk ?? 80),
        def: Number(baseStatsRaw.def ?? 80),
        spa: Number(baseStatsRaw.spa ?? 80),
        spd: Number(baseStatsRaw.spd ?? 80),
        spe: Number(baseStatsRaw.spe ?? 80),
      },
      abilities: Array.isArray(cat?.abilities) ? (cat.abilities as string[]) : [],
      catalogDataAvailable: hasTradeCatalogEvidence(cat),
      draftCount: Number(mv?.draft_count ?? 0),
      avgCostPaid: Number(mv?.draft_count ?? 0) > 0 ? Number(mv?.avg_cost_paid ?? 0) : undefined,
      usageRate: observedSelectionRate(mv),
    };
  };

  const propRows = (rosterRows ?? []).filter(
    (r) => r.member_id === proposerMember.id
  );
  const recipRows = (rosterRows ?? []).filter(
    (r) => r.member_id === recipientMemberId
  );

  const propGiving = propRows.filter((r) => proposerRosterIds.includes(r.id));
  const recipGiving = recipRows.filter((r) =>
    recipientRosterIds.includes(r.id)
  );

  if (
    propGiving.length !== proposerRosterIds.length ||
    recipGiving.length !== recipientRosterIds.length
  ) {
    return {
      ok: false as const,
      error: "One or more selected roster Pokémon are no longer active.",
    };
  }

  const economyCfg = ((league?.config ?? {}) as Partial<LeagueRulesetConfig>)
    .economy;
  const minRoster = economyCfg?.min_roster_size ?? 6;
  const maxRoster = economyCfg?.max_roster_size ?? 12;
  const propResultCount =
    propRows.length - propGiving.length + recipGiving.length;
  const recipResultCount =
    recipRows.length - recipGiving.length + propGiving.length;

  if (
    propResultCount < minRoster ||
    propResultCount > maxRoster ||
    recipResultCount < minRoster ||
    recipResultCount > maxRoster
  ) {
    return {
      ok: false as const,
      error: `Trade violates league roster size limits (${minRoster}-${maxRoster} Pokémon per coach).`,
    };
  }

  if (economyCfg?.economy_mode === "point_budget") {
    const budgetCap = economyCfg.point_budget_cap ?? 100;
    const calcAfterPoints = (
      rows: typeof propRows,
      give: typeof propGiving,
      receive: typeof recipGiving
    ) => {
      const giveSet = new Set(give.map((g) => g.id));
      const keptPoints = rows
        .filter((r) => !giveSet.has(r.id))
        .reduce((acc, r) => acc + toAsset(r).pointCost, 0);
      const recvPoints = receive.reduce((acc, r) => acc + toAsset(r).pointCost, 0);
      return keptPoints + recvPoints;
    };

    const propPts = calcAfterPoints(propRows, propGiving, recipGiving);
    const recipPts = calcAfterPoints(recipRows, recipGiving, propGiving);
    if (propPts > budgetCap || recipPts > budgetCap) {
      return {
        ok: false as const,
        error: `Trade exceeds league Point-Buy budget cap (${budgetCap} pts).`,
      };
    }
  }

  const fairness = evaluateTradeFairness({
    proposerRoster: propRows.map(toAsset),
    recipientRoster: recipRows.map(toAsset),
    proposerGives: propGiving.map(toAsset),
    recipientGives: recipGiving.map(toAsset),
  });

  // Insert as 'draft' first to satisfy trade_items_write_draft_proposer RLS policy
  const { data: tradeRow, error: tradeInsertErr } = await supabase
    .from("trades")
    .insert({
      league_id: leagueId,
      proposer_member_id: proposerMember.id,
      recipient_member_id: recipientMemberId,
      status: "draft",
      fairness_score: fairness.fairnessIndex,
      proposer_notes: notes?.trim() || null,
    })
    .select("id")
    .single();

  if (tradeInsertErr || !tradeRow) {
    return {
      ok: false as const,
      error: tradeInsertErr?.message ?? "Failed creating trade record.",
    };
  }

  const tradeItemRows = [
    ...propGiving.map((r) => ({
      trade_id: tradeRow.id,
      league_id: leagueId,
      from_member_id: proposerMember.id,
      to_member_id: recipientMemberId,
      roster_id: r.id,
      species_id: r.species_id,
    })),
    ...recipGiving.map((r) => ({
      trade_id: tradeRow.id,
      league_id: leagueId,
      from_member_id: recipientMemberId,
      to_member_id: proposerMember.id,
      roster_id: r.id,
      species_id: r.species_id,
    })),
  ];

  const { error: itemsErr } = await supabase
    .from("trade_items")
    .insert(tradeItemRows);

  if (itemsErr) {
    await supabase.from("trades").delete().eq("id", tradeRow.id);
    return { ok: false as const, error: itemsErr.message };
  }

  let finalStatus: "draft" | "proposed" = "draft";
  if (submitImmediately) {
    const { error: promoteErr } = await supabase
      .from("trades")
      .update({
        status: "proposed",
        proposed_at: new Date().toISOString(),
      })
      .eq("id", tradeRow.id);

    if (promoteErr) {
      return { ok: false as const, error: promoteErr.message };
    }
    finalStatus = "proposed";
  }

  revalidateTradePaths(leagueId);
  return {
    ok: true as const,
    tradeId: tradeRow.id,
    status: finalStatus,
    fairness,
  };
}

export async function respondTradeAction(rawInput: unknown) {
  const parsed = respondTradeSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid trade response.",
    };
  }

  const { leagueId, tradeId, decision, vetoReason } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  if (decision === "accept" || decision === "complete") {
    const { data, error } = await supabase.rpc("execute_accepted_trade", {
      p_trade_id: tradeId,
      p_auto_complete: true,
    });

    if (error) {
      return { ok: false as const, error: error.message };
    }

    revalidateTradePaths(leagueId);
    return { ok: true as const, result: data };
  }

  const nowIso = new Date().toISOString();
  const updatePayload =
    decision === "submit"
      ? { status: "proposed", proposed_at: nowIso }
      : decision === "cancel"
        ? { status: "cancelled" }
        : decision === "reject"
          ? { status: "rejected", responded_at: nowIso }
          : {
              status: "vetoed",
              veto_reason: vetoReason?.trim() || "Commissioner vetoed trade.",
              responded_at: nowIso,
            };

  const { error } = await supabase
    .from("trades")
    .update(updatePayload)
    .eq("id", tradeId)
    .eq("league_id", leagueId);

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateTradePaths(leagueId);
  return { ok: true as const, result: { trade_id: tradeId, status: updatePayload.status } };
}

export async function submitWaiverClaimAction(rawInput: unknown) {
  const parsed = submitWaiverSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid waiver claim.",
    };
  }

  const { leagueId, addSpeciesId, dropRosterId, faabBid, priorityRank } =
    parsed.data;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data: member } = await supabase
    .from("league_members")
    .select("id")
    .eq("league_id", leagueId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (!member) {
    return {
      ok: false as const,
      error: "Only active league members may submit waiver claims.",
    };
  }

  if (!dropRosterId) {
    const [{ data: leagueRow }, { count: activeRosterCount }] =
      await Promise.all([
        supabase
          .from("leagues")
          .select("config")
          .eq("id", leagueId)
          .single(),
        supabase
          .from("rosters")
          .select("id", { count: "exact", head: true })
          .eq("league_id", leagueId)
          .eq("member_id", member.id)
          .eq("is_active", true),
      ]);
    const maxRoster =
      ((leagueRow?.config ?? {}) as Partial<LeagueRulesetConfig>).economy
        ?.max_roster_size ?? 12;
    if ((activeRosterCount ?? 0) >= maxRoster) {
      return {
        ok: false as const,
        error: `Roster is at maximum capacity (${maxRoster}); select a Pokémon to drop.`,
      };
    }
  }

  const { data: claim, error } = await supabase
    .from("waiver_claims")
    .insert({
      league_id: leagueId,
      member_id: member.id,
      add_species_id: addSpeciesId,
      drop_roster_id: dropRosterId ?? null,
      faab_bid: faabBid,
      priority_rank: priorityRank,
      status: "pending",
    })
    .select("id, status, faab_bid")
    .single();

  if (error || !claim) {
    return {
      ok: false as const,
      error: error?.message ?? "Failed creating waiver claim.",
    };
  }

  revalidateTradePaths(leagueId);
  return { ok: true as const, claim };
}

export async function processLeagueWaiversAction(leagueIdRaw: unknown) {
  const parsed = uuidSchema.safeParse(leagueIdRaw);
  if (!parsed.success) {
    return { ok: false as const, error: "Invalid league ID." };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const leagueId = parsed.data;
  const [{ data: leagueRow }, { data: membersRows }, { data: roundsRows }, { data: matchesRows }] =
    await Promise.all([
      supabase
        .from("leagues")
        .select("config")
        .eq("id", leagueId)
        .single(),
      supabase
        .from("league_members")
        .select("id, team_name, seed, conference, division, is_playing")
        .eq("league_id", leagueId)
        .eq("status", "active"),
      supabase
        .from("rounds")
        .select("id, round_number")
        .eq("league_id", leagueId),
      supabase
        .from("matches")
        .select(
          "id, round_id, coach_a_member_id, coach_b_member_id, is_bye, best_of, status, winner_member_id, coach_a_games_won, coach_b_games_won"
        )
        .eq("league_id", leagueId),
    ]);

  const config = (leagueRow?.config ?? {}) as Partial<LeagueRulesetConfig>;
  const roundNumById = new Map((roundsRows ?? []).map((r) => [r.id, r.round_number]));
  const seasonCoaches: SeasonCoach[] = (membersRows ?? [])
    .filter((m) => m.is_playing)
    .map((m, idx) => ({
      memberId: m.id,
      teamName: m.team_name,
      seed: m.seed ?? idx + 1,
      conference: m.conference ?? null,
      division: m.division ?? null,
    }));

  const completedMatches: CompletedMatchRecord[] = (matchesRows ?? [])
    .filter(
      (m) =>
        m.status === "completed" ||
        m.status === "forfeit" ||
        m.status === "bye"
    )
    .map((m) => ({
      matchId: m.id,
      roundNumber: roundNumById.get(m.round_id) ?? 1,
      coachAMemberId: m.coach_a_member_id,
      coachBMemberId: m.coach_b_member_id,
      isBye: m.is_bye,
      bestOf: (m.best_of as 1 | 3 | 5) ?? 3,
      status:
        m.status === "bye"
          ? "bye"
          : m.status === "forfeit"
            ? m.winner_member_id === null
              ? "double_game_loss"
              : "forfeit"
            : "completed",
      winnerMemberId: m.winner_member_id,
      coachAGamesWon: m.coach_a_games_won,
      coachBGamesWon: m.coach_b_games_won,
      games: [],
    }));

  const standingsRes = computeStandings({
    coaches: seasonCoaches,
    matches: completedMatches,
    scoringModel: (config.scoring?.scoring_model ?? "weighted_bo3") as ScoringModel,
    tiebreakerCascade:
      (config.scoring?.tiebreaker_cascade as readonly TiebreakerKey[]) ??
      DEFAULT_TIEBREAKER_CASCADE,
    threeWayH2hMiniLeague: config.scoring?.three_way_h2h_mini_league ?? true,
    swissOwpExcludeByes: config.scoring?.swiss_owp_exclude_byes ?? true,
    indirectKoAttribution: config.scoring?.indirect_ko_attribution ?? true,
    remainingRounds: 0,
    qualifierCount: config.schedule?.playoff_qualifier_count ?? 4,
  });

  const reverseStandingsOrder = computeInverseStandingsWaiverOrder(
    standingsRes.rows
  );

  const { data, error } = await supabase.rpc("process_waiver_claims", {
    p_league_id: leagueId,
    p_reverse_standings_order:
      reverseStandingsOrder.length > 0 ? reverseStandingsOrder : null,
  });

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateTradePaths(leagueId);
  return {
    ok: true as const,
    result: data as { approved_count: number; rejected_count: number },
  };
}
