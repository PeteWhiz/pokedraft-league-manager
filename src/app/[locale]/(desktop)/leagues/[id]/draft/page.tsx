import { notFound } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  WarRoomClient,
  type WarRoomMember,
  type WarRoomSessionState,
} from "@/components/draft/war-room-client";
import type {
  DraftBoardSpecies,
  DraftEconomyConfig,
  DraftEconomyMode,
} from "@/lib/engine/draft-economy";
import type { DraftFeedPick } from "@/components/draft/broadcast-ticker";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function DraftWarRoomPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const column = UUID_REGEX.test(id) ? "id" : "slug";
  const { data: league, error: leagueError } = await supabase
    .from("leagues")
    .select("id, slug, name, config")
    .eq(column, id)
    .maybeSingle();

  if (leagueError || !league) {
    notFound();
  }

  const { data: memberRows } = await supabase
    .from("league_members")
    .select("id, user_id, team_name, role, is_playing, draft_budget_remaining")
    .eq("league_id", league.id)
    .eq("status", "active")
    .order("seed", { ascending: true, nullsFirst: false });

  const members: WarRoomMember[] = (memberRows ?? []).map((m) => ({
    id: m.id,
    userId: m.user_id,
    teamName: m.team_name,
    role: m.role,
    isPlaying: m.is_playing,
    draftBudgetRemaining: m.draft_budget_remaining,
  }));

  const callerMember = user
    ? members.find((m) => m.userId === user.id) ?? null
    : null;

  const isCommissioner =
    callerMember?.role === "commissioner" ||
    callerMember?.role === "co_commissioner";

  const { data: sessionRow } = await supabase
    .from("draft_sessions")
    .select("*")
    .eq("league_id", league.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const session: WarRoomSessionState | null = sessionRow
    ? {
        id: sessionRow.id,
        draftType: sessionRow.draft_type,
        status: sessionRow.status,
        totalRounds: sessionRow.total_rounds,
        pickTimerSeconds: sessionRow.pick_timer_seconds,
        currentPickNumber: sessionRow.current_pick_number,
        currentTurnMemberId: sessionRow.current_turn_member_id,
        turnExpiresAt: sessionRow.turn_expires_at,
        pacingMode: String(sessionRow.pacing_mode ?? "live"),
        hardDeadlineAt: sessionRow.hard_deadline_at
          ? String(sessionRow.hard_deadline_at)
          : null,
        draftOrder: Array.isArray(sessionRow.draft_order)
          ? (sessionRow.draft_order as string[])
          : [],
      }
    : null;

  const { data: snapshotRow } = sessionRow?.board_snapshot_id
    ? await supabase
        .from("league_board_snapshots")
        .select("entries, economy_model, budget_per_coach")
        .eq("id", sessionRow.board_snapshot_id)
        .maybeSingle()
    : await supabase
        .from("league_board_snapshots")
        .select("entries, economy_model, budget_per_coach")
        .eq("league_id", league.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

  const { data: catalogRows } = await supabase
    .from("species_catalog")
    .select(
      "id, slug, name_en, dex_number, is_mega, type_primary, type_secondary, base_stats, abilities, sprite_path"
    );

  const catalogById = new Map((catalogRows ?? []).map((c) => [c.id, c]));

  const rawEntries = Array.isArray(snapshotRow?.entries)
    ? (snapshotRow.entries as Array<Record<string, unknown>>)
    : [];

  const boardSpecies: DraftBoardSpecies[] = rawEntries
    .filter((e) => typeof e.species_id === "string")
    .map((e) => {
      const spId = String(e.species_id);
      const cat = catalogById.get(spId);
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

  const speciesById = new Map(boardSpecies.map((sp) => [sp.speciesId, sp]));
  const memberById = new Map(members.map((m) => [m.id, m]));

  const { data: pickRows } = session
    ? await supabase
        .from("draft_picks")
        .select(
          "id, pick_number, round_number, species_id, member_id, cost_paid, is_auto_pick"
        )
        .eq("draft_session_id", session.id)
        .order("pick_number", { ascending: false })
    : { data: [] };

  const initialPicks: DraftFeedPick[] = (pickRows ?? []).map((p) => ({
    pickId: p.id,
    pickNumber: p.pick_number,
    roundNumber: p.round_number,
    speciesId: p.species_id,
    speciesName: speciesById.get(p.species_id)?.nameEn ?? "Unknown",
    memberId: p.member_id,
    teamName: memberById.get(p.member_id)?.teamName ?? "Coach",
    costPaid: p.cost_paid,
    isAutoPick: p.is_auto_pick,
  }));

  // Strictly scoped by RLS `draft_queues_owner_only_all` — commissioners see ONLY their own queue
  const { data: queueRows } =
    session && user
      ? await supabase
          .from("draft_queues")
          .select("species_id, rank_order")
          .eq("draft_session_id", session.id)
          .order("rank_order", { ascending: true })
      : { data: [] };

  const initialQueueSpeciesIds = (queueRows ?? []).map((q) => q.species_id);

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
      snapshotRow?.economy_model ??
      "point_budget") as DraftEconomyMode,
    pointBudgetCap:
      rawCfg.economy?.point_budget_cap ?? snapshotRow?.budget_per_coach ?? 100,
    minRosterSize: rawCfg.economy?.min_roster_size ?? 8,
    maxRosterSize: rawCfg.economy?.max_roster_size ?? 10,
    captainSlotCap: rawCfg.economy?.captain_slot_cap ?? 1,
  };

  // eslint-disable-next-line react-hooks/purity
  const initialServerNowMs = Date.now();

  return (
    <WarRoomClient
      leagueId={league.id}
      leagueName={league.name}
      callerMemberId={callerMember?.id ?? null}
      isCommissioner={isCommissioner}
      session={session}
      boardSpecies={boardSpecies}
      members={members}
      initialPicks={initialPicks}
      initialQueueSpeciesIds={initialQueueSpeciesIds}
      economyConfig={economyConfig}
      initialServerNowMs={initialServerNowMs}
    />
  );
}
