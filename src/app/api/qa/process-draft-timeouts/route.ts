import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isQaHarnessEnabled } from "@/lib/qa/guard";
import { createQaAdminClient } from "@/lib/qa/admin-client";
import {
  generateDraftSchedule,
  getNextTurnState,
  isAsyncHardDeadlineExpired,
  normalizeDraftOrderType,
} from "@/lib/engine/draft-ordering";
import { generateSeasonScheduleV2 } from "@/lib/engine/season-generator";
import {
  computeEconomyState,
  selectTimeoutAutoPick,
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

const bodySchema = z
  .object({
    draftSessionId: uuidSchema.optional(),
    effectiveNow: z.string().datetime().optional(),
  })
  .optional();

/**
 * Staging QA Harness endpoint that executes the identical timeout auto-pick
 * algorithm used by `supabase/functions/process-draft-timeouts/index.ts`.
 * Strictly protected by the triple production kill-switch (HTTP 404 in prod).
 */
export async function POST(request: NextRequest) {
  if (!isQaHarnessEnabled()) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  let rawBody: unknown = undefined;
  try {
    rawBody = await request.json();
  } catch {
    rawBody = undefined;
  }

  const parsed = bodySchema.safeParse(rawBody);
  const effectiveNowIso =
    parsed.success && parsed.data?.effectiveNow
      ? parsed.data.effectiveNow
      : new Date().toISOString();
  const effectiveNowMs = Date.parse(effectiveNowIso);
  const targetSessionId = parsed.success ? parsed.data?.draftSessionId : undefined;

  const admin = createQaAdminClient();

  let sessionQuery = admin
    .from("draft_sessions")
    .select("*")
    .eq("status", "live");

  if (targetSessionId) {
    sessionQuery = sessionQuery.eq("id", targetSessionId);
  }

  const { data: liveSessions, error: sessError } = await sessionQuery;
  if (sessError) {
    return NextResponse.json({ error: sessError.message }, { status: 500 });
  }

  const expiredSessions = (liveSessions ?? []).filter((ds) => {
    const turnExpired =
      typeof ds.turn_expires_at === "string" &&
      ds.turn_expires_at <= effectiveNowIso;
    const hardCapExpired = isAsyncHardDeadlineExpired(
      typeof ds.hard_deadline_at === "string" ? ds.hard_deadline_at : null,
      effectiveNowMs
    );
    return turnExpired || hardCapExpired;
  });

  const processed: Array<{
    draftSessionId: string;
    pickNumber: number;
    speciesId: string;
    speciesName: string;
    source: "queue" | "bpa";
    memberId: string;
  }> = [];

  for (const ds of expiredSessions ?? []) {
    if (!ds.current_turn_member_id) continue;

    const { data: league } = await admin
      .from("leagues")
      .select("id, config")
      .eq("id", ds.league_id)
      .single();

    const { data: snapshot } = ds.board_snapshot_id
      ? await admin
          .from("league_board_snapshots")
          .select("entries, economy_model, budget_per_coach")
          .eq("id", ds.board_snapshot_id)
          .single()
      : await admin
          .from("league_board_snapshots")
          .select("entries, economy_model, budget_per_coach")
          .eq("league_id", ds.league_id)
          .order("created_at", { ascending: false })
          .limit(1)
          .single();

    const { data: picks } = await admin
      .from("draft_picks")
      .select("species_id, member_id, cost_paid, tier_slot")
      .eq("draft_session_id", ds.id);

    const { data: queueRows } = await admin
      .from("draft_queues")
      .select("species_id, rank_order")
      .eq("draft_session_id", ds.id)
      .eq("member_id", ds.current_turn_member_id)
      .order("rank_order", { ascending: true });

    const { data: memberRow } = await admin
      .from("league_members")
      .select("id, user_id, team_name, draft_budget_remaining")
      .eq("id", ds.current_turn_member_id)
      .single();

    const { data: catalogRows } = await admin
      .from("species_catalog")
      .select(
        "id, slug, name_en, dex_number, is_mega, type_primary, type_secondary, base_stats, abilities, sprite_path"
      );

    const catMap = new Map((catalogRows ?? []).map((r) => [r.id, r]));
    const rawEntries = Array.isArray(snapshot?.entries)
      ? (snapshot.entries as Array<Record<string, unknown>>)
      : [];

    const pool: DraftBoardSpecies[] = rawEntries
      .filter((e) => typeof e.species_id === "string")
      .map((e) => {
        const spId = String(e.species_id);
        const cat = catMap.get(spId);
        const stats = (e.base_stats ?? cat?.base_stats ?? {}) as Record<
          string,
          number
        >;
        return {
          speciesId: spId,
          slug: String(e.slug ?? cat?.slug ?? spId),
          nameEn: String(e.name_en ?? cat?.name_en ?? "Unknown"),
          dexNumber: Number(e.dex_number ?? cat?.dex_number ?? 9999),
          pointCost: Number(e.point_cost ?? 10),
          tierLabel: String(e.tier_label ?? "B"),
          isMega: Boolean(e.is_mega ?? cat?.is_mega ?? false),
          baseStats: {
            hp: Number(stats.hp ?? 80),
            atk: Number(stats.atk ?? 80),
            def: Number(stats.def ?? 80),
            spa: Number(stats.spa ?? 80),
            spd: Number(stats.spd ?? 80),
            spe: Number(stats.spe ?? 80),
          },
          typePrimary: String(e.type_primary ?? cat?.type_primary ?? "Normal"),
          typeSecondary:
            (e.type_secondary as string | null | undefined) ??
            cat?.type_secondary ??
            null,
          abilities: (e.abilities as string[] | undefined) ?? cat?.abilities ?? [],
          spritePath:
            (e.sprite_path as string | null | undefined) ??
            cat?.sprite_path ??
            null,
        };
      });

    const takenIds = new Set((picks ?? []).map((p) => p.species_id));
    const memberPicks = (picks ?? [])
      .filter((p) => p.member_id === ds.current_turn_member_id)
      .map((p) => ({
        speciesId: p.species_id,
        costPaid: p.cost_paid,
        tierSlot: p.tier_slot,
        isMega: catMap.get(p.species_id)?.is_mega ?? false,
      }));

    const rawCfg = (league?.config ?? {}) as {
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

    const economyState = computeEconomyState(economyConfig, memberPicks);
    const autoPick = selectTimeoutAutoPick({
      queueSpeciesIds: (queueRows ?? []).map((q) => q.species_id),
      availablePool: pool,
      economyState,
      config: economyConfig,
      takenSpeciesIds: takenIds,
    });

    if (!autoPick.selected || autoPick.source === "none") continue;

    const draftOrder = Array.isArray(ds.draft_order)
      ? (ds.draft_order as string[])
      : [];
    const schedule = generateDraftSchedule({
      memberIds: draftOrder,
      totalRounds: ds.total_rounds,
      orderType: normalizeDraftOrderType(ds.draft_type),
    });

    const coachCount = Math.max(1, draftOrder.length);
    const roundNumber = Math.floor((ds.current_pick_number - 1) / coachCount) + 1;
    const nextTurn = getNextTurnState(
      schedule,
      ds.current_pick_number,
      effectiveNowMs,
      ds.pick_timer_seconds
    );

    const { data: insertedPick, error: pickErr } = await admin
      .from("draft_picks")
      .insert({
        draft_session_id: ds.id,
        league_id: ds.league_id,
        member_id: ds.current_turn_member_id,
        species_id: autoPick.selected.speciesId,
        pick_number: ds.current_pick_number,
        round_number: roundNumber,
        cost_paid: autoPick.costPaid,
        tier_slot: autoPick.tierSlot,
        is_auto_pick: true,
      })
      .select("id")
      .single();

    if (pickErr || !insertedPick) continue;

    await admin.from("rosters").insert({
      league_id: ds.league_id,
      member_id: ds.current_turn_member_id,
      species_id: autoPick.selected.speciesId,
      acquisition_source: "draft",
      point_cost: autoPick.costPaid,
      tier_slot: autoPick.tierSlot,
      is_active: true,
    });

    if (memberRow) {
      await admin
        .from("league_members")
        .update({
          draft_budget_remaining: Math.max(
            0,
            memberRow.draft_budget_remaining - autoPick.costPaid
          ),
        })
        .eq("id", memberRow.id);
    }

    await admin
      .from("draft_sessions")
      .update({
        current_pick_number: nextTurn.isCompleted
          ? ds.current_pick_number
          : nextTurn.nextPickNumber,
        current_turn_member_id: nextTurn.isCompleted
          ? null
          : nextTurn.nextTurnMemberId,
        turn_expires_at: nextTurn.isCompleted
          ? null
          : nextTurn.nextTurnExpiresAtIso,
        status: nextTurn.isCompleted ? "completed" : "live",
        completed_at: nextTurn.isCompleted ? effectiveNowIso : null,
      })
      .eq("id", ds.id);

    await admin
      .from("draft_queues")
      .delete()
      .eq("draft_session_id", ds.id)
      .eq("species_id", autoPick.selected.speciesId);

    await admin.from("league_audit_logs").insert({
      league_id: ds.league_id,
      actor_user_id: memberRow?.user_id ?? null,
      actor_member_id: ds.current_turn_member_id,
      action: "auto_draft_timeout",
      target_type: "draft_pick",
      target_id: insertedPick.id,
      justification: `Automatic draft pick triggered after pick timer expiry (${autoPick.source}).`,
      metadata: {
        draft_session_id: ds.id,
        species_id: autoPick.selected.speciesId,
        source: autoPick.source,
        pick_number: ds.current_pick_number,
        cost_paid: autoPick.costPaid,
      },
    });

    if (nextTurn.isCompleted) {
      const { data: existingMatches } = await admin
        .from("matches")
        .select("id")
        .eq("league_id", ds.league_id)
        .limit(1);

      if (!existingMatches || existingMatches.length === 0) {
        const { data: playingMembers } = await admin
          .from("league_members")
          .select("id, team_name, seed, conference, division")
          .eq("league_id", ds.league_id)
          .eq("status", "active")
          .eq("is_playing", true)
          .order("seed", { ascending: true, nullsFirst: false })
          .order("joined_at", { ascending: true });

        const scheduleCfg = ((league?.config ?? {}) as {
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

          const maxRound = Math.max(1, ...generated.map((r) => r.roundNumber));
          for (let r = 1; r <= maxRound; r += 1) {
            await admin
              .from("rounds")
              .upsert(
                {
                  league_id: ds.league_id,
                  round_number: r,
                  stage: "regular",
                  label: `Week ${r}`,
                  status: r === 1 ? "active" : "upcoming",
                },
                { onConflict: "league_id,stage,round_number" }
              );
          }

          const { data: dbRounds } = await admin
            .from("rounds")
            .select("id, round_number")
            .eq("league_id", ds.league_id);
          const roundIdByNum = new Map(
            (dbRounds ?? []).map((r) => [r.round_number, r.id])
          );

          const matchRows = generated
            .filter((p) => p.coachAMemberId)
            .map((pair) => ({
              league_id: ds.league_id,
              round_id: roundIdByNum.get(pair.roundNumber),
              coach_a_member_id: pair.coachAMemberId,
              coach_b_member_id: pair.isBye ? null : pair.coachBMemberId,
              best_of: 3,
              status: pair.isBye ? "bye" : "scheduled",
              is_bye: pair.isBye,
              winner_member_id: pair.isBye ? pair.coachAMemberId : null,
              coach_a_games_won: pair.isBye ? 2 : 0,
              completed_at: pair.isBye ? effectiveNowIso : null,
            }));

          if (matchRows.length > 0) {
            await admin.from("matches").insert(matchRows);
            await admin
              .from("leagues")
              .update({ status: "active" })
              .eq("id", ds.league_id);
          }
        }
      }
    }

    processed.push({
      draftSessionId: ds.id,
      pickNumber: ds.current_pick_number,
      speciesId: autoPick.selected.speciesId,
      speciesName: autoPick.selected.nameEn,
      source: autoPick.source,
      memberId: ds.current_turn_member_id,
    });
  }

  return NextResponse.json({
    processedCount: processed.length,
    processed,
  });
}
