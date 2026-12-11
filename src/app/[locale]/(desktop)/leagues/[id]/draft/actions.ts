"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  generateDraftSchedule,
  getNextTurnState,
  normalizeDraftOrderType,
} from "@/lib/engine/draft-ordering";
import { generateSeasonScheduleV2 } from "@/lib/engine/season-generator";
import {
  computeEconomyState,
  validateDraftPickEconomy,
  type DraftBoardSpecies,
  type DraftEconomyConfig,
  type DraftEconomyMode,
} from "@/lib/engine/draft-economy";

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "Invalid UUID format"
  );

const submitPickSchema = z.object({
  leagueId: uuidSchema,
  draftSessionId: uuidSchema,
  speciesId: uuidSchema,
  bidAmount: z.number().int().min(0).optional(),
});

const upsertQueueSchema = z.object({
  leagueId: uuidSchema,
  draftSessionId: uuidSchema,
  speciesIds: z.array(uuidSchema).max(60),
});

export type SubmitDraftPickResult =
  | {
      ok: true;
      pickId: string;
      pickNumber: number;
      roundNumber: number;
      speciesId: string;
      speciesName: string;
      memberId: string;
      costPaid: number;
      tierSlot: string | null;
      snipedCount: number;
      remainingBudget: number;
      nextPickNumber: number;
      nextTurnMemberId: string | null;
      nextTurnExpiresAt: string | null;
      sessionStatus: string;
    }
  | {
      ok: false;
      error: string;
    };

export type UpsertDraftQueueResult =
  | {
      ok: true;
      speciesIds: string[];
    }
  | {
      ok: false;
      error: string;
    };

interface SnapshotEntryRaw {
  species_id?: string;
  slug?: string;
  name_en?: string;
  dex_number?: number;
  point_cost?: number;
  tier_label?: string;
  is_mega?: boolean;
  type_primary?: string;
  type_secondary?: string | null;
  base_stats?: {
    hp?: number;
    atk?: number;
    def?: number;
    spa?: number;
    spd?: number;
    spe?: number;
  };
  abilities?: string[];
  sprite_path?: string | null;
}

function normalizeSnapshotEntries(
  entries: unknown,
  fallbackCatalog: Map<
    string,
    {
      slug: string;
      name_en: string;
      dex_number: number;
      is_mega: boolean;
      type_primary: string;
      type_secondary: string | null;
      base_stats: Record<string, number>;
      abilities: string[];
      sprite_path: string | null;
    }
  >
): DraftBoardSpecies[] {
  if (!Array.isArray(entries)) return [];
  const result: DraftBoardSpecies[] = [];

  for (const raw of entries as SnapshotEntryRaw[]) {
    if (!raw.species_id) continue;
    const cat = fallbackCatalog.get(raw.species_id);
    const stats = raw.base_stats ?? cat?.base_stats ?? {};
    result.push({
      speciesId: raw.species_id,
      slug: raw.slug ?? cat?.slug ?? raw.species_id,
      nameEn: raw.name_en ?? cat?.name_en ?? "Unknown",
      dexNumber: raw.dex_number ?? cat?.dex_number ?? 9999,
      pointCost: raw.point_cost ?? 10,
      tierLabel: raw.tier_label ?? "B",
      isMega: Boolean(raw.is_mega ?? cat?.is_mega ?? false),
      baseStats: {
        hp: Number(stats.hp ?? 80),
        atk: Number(stats.atk ?? 80),
        def: Number(stats.def ?? 80),
        spa: Number(stats.spa ?? 80),
        spd: Number(stats.spd ?? 80),
        spe: Number(stats.spe ?? 80),
      },
      typePrimary: raw.type_primary ?? cat?.type_primary ?? "Normal",
      typeSecondary: raw.type_secondary ?? cat?.type_secondary ?? null,
      abilities: raw.abilities ?? cat?.abilities ?? [],
      spritePath: raw.sprite_path ?? cat?.sprite_path ?? null,
    });
  }
  return result;
}

/**
 * Broadcasts an event to Supabase Realtime REST Broadcast API using the
 * publishable key and calling user's session JWT (zero RLS bypass).
 */
async function broadcastDraftEvent(
  draftSessionId: string,
  event: string,
  payload: Record<string, unknown>,
  accessToken: string | null
): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return;

  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: publishableKey,
        Authorization: `Bearer ${accessToken ?? publishableKey}`,
      },
      body: JSON.stringify({
        messages: [
          {
            topic: `draft:${draftSessionId}`,
            event,
            payload,
          },
        ],
      }),
    });
  } catch {
    // Non-fatal: clients also subscribe to postgres_changes & receive client broadcast
  }
}

/**
 * User-JWT Server Action submitting a live draft pick.
 * Zero RLS bypass: uses exclusively `createServerSupabaseClient()`.
 */
export async function submitDraftPickAction(
  rawInput: unknown
): Promise<SubmitDraftPickResult> {
  const parsed = submitPickSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: "Invalid draft pick payload." };
  }

  const { leagueId, draftSessionId, speciesId, bidAmount } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: "Authentication required to submit a draft pick." };
  }

  const {
    data: { session: authSession },
  } = await supabase.auth.getSession();

  const { data: league, error: leagueError } = await supabase
    .from("leagues")
    .select("id, config")
    .eq("id", leagueId)
    .single();

  if (leagueError || !league) {
    return { ok: false, error: "League not found." };
  }

  const { data: draftSession, error: dsError } = await supabase
    .from("draft_sessions")
    .select("*")
    .eq("id", draftSessionId)
    .eq("league_id", leagueId)
    .single();

  if (dsError || !draftSession) {
    return { ok: false, error: "Draft session not found." };
  }

  if (draftSession.status !== "live") {
    return {
      ok: false,
      error: "Draft session is currently paused or not live.",
    };
  }

  const { data: callerMember, error: memberError } = await supabase
    .from("league_members")
    .select("id, draft_budget_remaining, team_name")
    .eq("league_id", leagueId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (memberError || !callerMember) {
    return { ok: false, error: "Active league membership not found." };
  }

  if (draftSession.current_turn_member_id !== callerMember.id) {
    return {
      ok: false,
      error: "Not on the clock: wait for your active draft turn.",
    };
  }

  // Load board snapshot + species catalog metadata
  const { data: snapshot } = draftSession.board_snapshot_id
    ? await supabase
        .from("league_board_snapshots")
        .select("entries, economy_model, budget_per_coach")
        .eq("id", draftSession.board_snapshot_id)
        .single()
    : await supabase
        .from("league_board_snapshots")
        .select("entries, economy_model, budget_per_coach")
        .eq("league_id", leagueId)
        .order("created_at", { ascending: false })
        .limit(1)
        .single();

  const { data: catalogRows } = await supabase
    .from("species_catalog")
    .select(
      "id, slug, name_en, dex_number, is_mega, type_primary, type_secondary, base_stats, abilities, sprite_path"
    );

  const catalogMap = new Map(
    (catalogRows ?? []).map((row) => [row.id, row])
  );
  const boardSpecies = normalizeSnapshotEntries(snapshot?.entries, catalogMap);
  const targetSpecies = boardSpecies.find((s) => s.speciesId === speciesId);

  if (!targetSpecies) {
    return {
      ok: false,
      error: "Selected species is not present in the league board snapshot.",
    };
  }

  const { data: existingPicks } = await supabase
    .from("draft_picks")
    .select("species_id, member_id, cost_paid, tier_slot")
    .eq("draft_session_id", draftSessionId);

  const takenIds = new Set((existingPicks ?? []).map((p) => p.species_id));
  const myPicks = (existingPicks ?? [])
    .filter((p) => p.member_id === callerMember.id)
    .map((p) => ({
      speciesId: p.species_id,
      costPaid: p.cost_paid,
      tierSlot: p.tier_slot,
      isMega: catalogMap.get(p.species_id)?.is_mega ?? false,
    }));

  const rawCfg = (league.config ?? {}) as {
    economy?: {
      economy_mode?: string;
      point_budget_cap?: number;
      min_roster_size?: number;
      max_roster_size?: number;
      captain_slot_cap?: number;
    };
  };

  const economyConfig: DraftEconomyConfig = {
    economyMode: (rawCfg.economy?.economy_mode ??
      snapshot?.economy_model ??
      "point_budget") as DraftEconomyMode,
    pointBudgetCap:
      rawCfg.economy?.point_budget_cap ?? snapshot?.budget_per_coach ?? 100,
    minRosterSize: rawCfg.economy?.min_roster_size ?? 8,
    maxRosterSize: rawCfg.economy?.max_roster_size ?? 10,
    captainSlotCap: rawCfg.economy?.captain_slot_cap ?? 1,
  };

  const economyState = computeEconomyState(economyConfig, myPicks);
  const validation = validateDraftPickEconomy({
    species: targetSpecies,
    economyState,
    config: economyConfig,
    takenSpeciesIds: takenIds,
    bidAmount,
  });

  if (!validation.valid) {
    return { ok: false, error: validation.reason ?? "Economy validation failed." };
  }

  const draftOrder = Array.isArray(draftSession.draft_order)
    ? (draftSession.draft_order as string[])
    : [];
  const schedule = generateDraftSchedule({
    memberIds: draftOrder,
    totalRounds: draftSession.total_rounds,
    orderType: normalizeDraftOrderType(draftSession.draft_type),
  });

  const nowMs = Date.now();
  const nextTurn = getNextTurnState(
    schedule,
    draftSession.current_pick_number,
    nowMs,
    draftSession.pick_timer_seconds
  );

  const { data: rpcRows, error: rpcError } = await supabase.rpc(
    "commit_draft_pick",
    {
      p_draft_session_id: draftSessionId,
      p_species_id: speciesId,
      p_cost_paid: validation.effectiveCost,
      p_tier_slot: validation.effectiveTierSlot,
      p_next_pick_number: nextTurn.nextPickNumber,
      p_next_turn_member_id: nextTurn.nextTurnMemberId,
      p_next_turn_expires_at: nextTurn.nextTurnExpiresAtIso,
      p_is_completed: nextTurn.isCompleted,
    }
  );

  if (rpcError || !Array.isArray(rpcRows) || rpcRows.length === 0) {
    return {
      ok: false,
      error: rpcError?.message ?? "Failed committing draft pick.",
    };
  }

  const committed = rpcRows[0] as {
    pick_id: string;
    pick_number: number;
    round_number: number;
    sniped_count: number;
    remaining_budget: number;
    session_status: string;
  };

  const broadcastPayload = {
    pickId: committed.pick_id,
    draftSessionId,
    leagueId,
    pickNumber: committed.pick_number,
    roundNumber: committed.round_number,
    speciesId,
    speciesName: targetSpecies.nameEn,
    memberId: callerMember.id,
    teamName: callerMember.team_name,
    costPaid: validation.effectiveCost,
    tierSlot: validation.effectiveTierSlot,
    isAutoPick: false,
    snipedCount: committed.sniped_count,
    nextPickNumber: nextTurn.nextPickNumber,
    nextTurnMemberId: nextTurn.nextTurnMemberId,
    nextTurnExpiresAt: nextTurn.nextTurnExpiresAtIso,
    sessionStatus: committed.session_status,
  };

  await broadcastDraftEvent(
    draftSessionId,
    "draft:pick",
    broadcastPayload,
    authSession?.access_token ?? null
  );

  if (committed.sniped_count > 0) {
    await broadcastDraftEvent(
      draftSessionId,
      "draft:snipe_alert",
      {
        draftSessionId,
        speciesId,
        speciesName: targetSpecies.nameEn,
        snipedCount: committed.sniped_count,
        pickedByTeam: callerMember.team_name,
        pickNumber: committed.pick_number,
      },
      authSession?.access_token ?? null
    );
  }

  if (nextTurn.isCompleted) {
    const { data: playingMembers } = await supabase
      .from("league_members")
      .select("id, team_name, seed, conference, division")
      .eq("league_id", leagueId)
      .eq("status", "active")
      .eq("is_playing", true)
      .order("seed", { ascending: true, nullsFirst: false })
      .order("joined_at", { ascending: true });

    const scheduleCfg = ((league.config ?? {}) as {
      schedule?: { schedule_format?: string; regular_season_rounds?: number };
    }).schedule;
    const coaches = (playingMembers ?? []).map((m, idx) => ({
      memberId: m.id,
      teamName: m.team_name,
      seed: m.seed ?? idx + 1,
      conference: m.conference ?? null,
      division: m.division ?? null,
    }));
    if (coaches.length >= 2) {
      const fmt = scheduleCfg?.schedule_format;
      const generated = generateSeasonScheduleV2({
        format:
          fmt === "double_round_robin" ||
          fmt === "custom_weeks" ||
          fmt === "divisions_conferences" ||
          fmt === "single_round_robin" ||
          fmt === "round_robin" ||
          fmt === "swiss" ||
          fmt === "conferences"
            ? fmt
            : "single_round_robin",
        coaches,
        customWeeks: scheduleCfg?.regular_season_rounds,
      });

      const pairingsPayload = generated.map((pair) => ({
        roundNumber: pair.roundNumber,
        stage: pair.stage ?? "regular",
        coachAMemberId: pair.coachAMemberId,
        coachBMemberId: pair.coachBMemberId,
        isBye: pair.isBye,
      }));

      await supabase.rpc("generate_league_schedule", {
        p_league_id: leagueId,
        p_pairings: pairingsPayload,
      });
    }
  }

  revalidatePath(`/leagues/${leagueId}/draft`);
  revalidatePath(`/leagues/${leagueId}`);
  revalidatePath(`/leagues/${leagueId}/matches`);

  return {
    ok: true,
    pickId: committed.pick_id,
    pickNumber: committed.pick_number,
    roundNumber: committed.round_number,
    speciesId,
    speciesName: targetSpecies.nameEn,
    memberId: callerMember.id,
    costPaid: validation.effectiveCost,
    tierSlot: validation.effectiveTierSlot,
    snipedCount: committed.sniped_count,
    remainingBudget: committed.remaining_budget,
    nextPickNumber: nextTurn.nextPickNumber,
    nextTurnMemberId: nextTurn.nextTurnMemberId,
    nextTurnExpiresAt: nextTurn.nextTurnExpiresAtIso,
    sessionStatus: committed.session_status,
  };
}

/**
 * User-JWT Server Action managing the calling coach's private priority queue.
 * Strictly isolated via `draft_queues_owner_only_all` RLS policy.
 */
export async function upsertDraftQueueAction(
  rawInput: unknown
): Promise<UpsertDraftQueueResult> {
  const parsed = upsertQueueSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: "Invalid draft queue payload." };
  }

  const { leagueId, draftSessionId, speciesIds } = parsed.data;
  const dedupedIds = [...new Set(speciesIds)];

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: "Authentication required to save draft queue." };
  }

  const { data: member, error: memberError } = await supabase
    .from("league_members")
    .select("id")
    .eq("league_id", leagueId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (memberError || !member) {
    return { ok: false, error: "Active league membership not found." };
  }

  // Delete caller's existing queue rows for this session (owner-only RLS)
  const { error: deleteError } = await supabase
    .from("draft_queues")
    .delete()
    .eq("draft_session_id", draftSessionId)
    .eq("member_id", member.id);

  if (deleteError) {
    return { ok: false, error: deleteError.message };
  }

  if (dedupedIds.length > 0) {
    const rows = dedupedIds.map((spId, idx) => ({
      draft_session_id: draftSessionId,
      league_id: leagueId,
      member_id: member.id,
      user_id: user.id,
      species_id: spId,
      rank_order: idx + 1,
    }));

    const { error: insertError } = await supabase
      .from("draft_queues")
      .insert(rows);

    if (insertError) {
      return { ok: false, error: insertError.message };
    }
  }

  return { ok: true, speciesIds: dedupedIds };
}

/**
 * Commissioner-only user-JWT Server Action to start a live draft session
 * if the league does not yet have one.
 */
export async function startLeagueDraftAction(leagueId: string): Promise<{
  ok: boolean;
  draftSessionId?: string;
  error?: string;
}> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Authentication required." };
  }

  const { data: existing } = await supabase
    .from("draft_sessions")
    .select("id")
    .eq("league_id", leagueId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing) {
    return { ok: true, draftSessionId: existing.id };
  }

  const { data: league } = await supabase
    .from("leagues")
    .select("id, config")
    .eq("id", leagueId)
    .single();

  const { data: snapshot } = await supabase
    .from("league_board_snapshots")
    .select("id")
    .eq("league_id", leagueId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: members } = await supabase
    .from("league_members")
    .select("id, is_playing, seed, joined_at")
    .eq("league_id", leagueId)
    .eq("status", "active")
    .eq("is_playing", true)
    .order("seed", { ascending: true, nullsFirst: false })
    .order("joined_at", { ascending: true });

  const playingOrder = (members ?? []).map((m) => m.id);
  if (playingOrder.length === 0) {
    return { ok: false, error: "No playing coaches in this league yet." };
  }

  const rawCfg = (league?.config ?? {}) as {
    draft?: { draft_order_type?: string; live_pick_clock_seconds?: number };
    economy?: { max_roster_size?: number };
  };

  const rawOrder = rawCfg.draft?.draft_order_type ?? "snake";
  const dbDraftType =
    rawOrder === "3rr" ? "third_round_reversal" : rawOrder;
  const pickTimerSeconds = rawCfg.draft?.live_pick_clock_seconds ?? 120;
  const totalRounds = rawCfg.economy?.max_roster_size ?? 10;

  const { data: created, error } = await supabase
    .from("draft_sessions")
    .insert({
      league_id: leagueId,
      board_snapshot_id: snapshot?.id ?? null,
      draft_type: dbDraftType,
      status: "live",
      total_rounds: totalRounds,
      pick_timer_seconds: pickTimerSeconds,
      current_pick_number: 1,
      current_turn_member_id: playingOrder[0],
      turn_expires_at: new Date(Date.now() + pickTimerSeconds * 1000).toISOString(),
      draft_order: playingOrder,
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error || !created) {
    return {
      ok: false,
      error: error?.message ?? "Only commissioners can start a draft session.",
    };
  }

  await supabase
    .from("leagues")
    .update({ status: "drafting" })
    .eq("id", leagueId);

  revalidatePath(`/leagues/${leagueId}/draft`);
  return { ok: true, draftSessionId: created.id };
}
