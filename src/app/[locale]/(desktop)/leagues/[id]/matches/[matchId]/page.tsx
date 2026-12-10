import { notFound } from "next/navigation";
import { ArrowLeft, Swords } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  computeCombinedSpeedTiers,
  parsePokepaste,
  type ParsedPokemonSet,
  type RosterSpeciesRef,
} from "@/lib/engine/team-sheet-validator";
import {
  OtsRevealGate,
  type TeamSheetViewRecord,
} from "@/components/match/ots-reveal-gate";
import { CombinedSpeedTier } from "@/components/match/combined-speed-tier";
import { When2MeetGrid } from "@/components/schedule/when2meet-grid";
import { DisputeInspectionModal } from "@/components/match/dispute-inspection-modal";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MatchHubDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string; matchId: string }>;
}) {
  const { id, matchId } = await params;
  const supabase = await createServerSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const column = UUID_REGEX.test(id) ? "id" : "slug";
  const { data: league } = await supabase
    .from("leagues")
    .select("id, name, slug, config, regulation_id")
    .eq(column, id)
    .maybeSingle();

  if (!league) {
    notFound();
  }

  const { data: match } = await supabase
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .eq("league_id", league.id)
    .maybeSingle();

  if (!match) {
    notFound();
  }

  const { data: round } = await supabase
    .from("rounds")
    .select("label, round_number")
    .eq("id", match.round_id)
    .maybeSingle();

  const { data: memberRows } = await supabase
    .from("league_members")
    .select("id, user_id, team_name, role")
    .eq("league_id", league.id);

  const memberById = new Map((memberRows ?? []).map((m) => [m.id, m]));
  const callerMember = user
    ? (memberRows ?? []).find((m) => m.user_id === user.id) ?? null
    : null;

  const isParticipant =
    callerMember !== null &&
    (callerMember.id === match.coach_a_member_id ||
      callerMember.id === match.coach_b_member_id);

  const isCommissioner =
    callerMember?.role === "commissioner" ||
    callerMember?.role === "co_commissioner";

  const coachAName =
    memberById.get(match.coach_a_member_id)?.team_name ?? "Coach A";
  const coachBName =
    (match.coach_b_member_id &&
      memberById.get(match.coach_b_member_id)?.team_name) ??
    "Coach B";

  // Load caller's active drafted roster (if participant)
  const { data: callerRosterRows } = callerMember
    ? await supabase
        .from("rosters")
        .select(
          "species_id, species_catalog ( id, slug, name_en, dex_number, base_species_slug, is_mega, base_stats, abilities, type_primary, type_secondary )"
        )
        .eq("league_id", league.id)
        .eq("member_id", callerMember.id)
        .eq("is_active", true)
    : { data: [] };

  const callerRoster: RosterSpeciesRef[] = (callerRosterRows ?? [])
    .map((r) => {
      const cat = Array.isArray(r.species_catalog)
        ? r.species_catalog[0]
        : r.species_catalog;
      if (!cat) return null;
      const stats = (cat.base_stats ?? {}) as Record<string, number>;
      return {
        speciesId: cat.id,
        slug: cat.slug,
        nameEn: cat.name_en,
        dexNumber: cat.dex_number,
        baseSpeciesSlug: cat.base_species_slug,
        isMega: cat.is_mega,
        baseStats: {
          hp: Number(stats.hp ?? 80),
          atk: Number(stats.atk ?? 80),
          def: Number(stats.def ?? 80),
          spa: Number(stats.spa ?? 80),
          spd: Number(stats.spd ?? 80),
          spe: Number(stats.spe ?? 80),
        },
        abilities: cat.abilities ?? [],
        typePrimary: cat.type_primary,
        typeSecondary: cat.type_secondary,
      };
    })
    .filter((x): x is RosterSpeciesRef => x !== null);

  // Strictly governed by team_sheets_select_sealed RLS policy!
  const { data: visibleSheets } = await supabase
    .from("team_sheets")
    .select(
      "id, member_id, raw_pokepaste, parsed_team, is_valid, locked_at, is_revealed"
    )
    .eq("match_id", match.id);

  const normalizeSheet = (
    row: {
      id: string;
      member_id: string;
      raw_pokepaste: string;
      parsed_team: unknown;
      is_valid: boolean;
      locked_at: string | null;
      is_revealed: boolean;
    } | null
  ): TeamSheetViewRecord | null => {
    if (!row) return null;
    const parsed =
      Array.isArray(row.parsed_team) && row.parsed_team.length > 0
        ? (row.parsed_team as ParsedPokemonSet[])
        : parsePokepaste(row.raw_pokepaste);
    return {
      id: row.id,
      memberId: row.member_id,
      rawPokepaste: row.raw_pokepaste,
      parsedTeam: parsed,
      isValid: row.is_valid,
      lockedAt: row.locked_at,
      isRevealed: row.is_revealed,
    };
  };

  const callerSheet = callerMember
    ? normalizeSheet(
        (visibleSheets ?? []).find((s) => s.member_id === callerMember.id) ??
          null
      )
    : normalizeSheet(
        (visibleSheets ?? []).find(
          (s) => s.member_id === match.coach_a_member_id
        ) ?? null
      );

  const opponentSheet = callerMember
    ? normalizeSheet(
        (visibleSheets ?? []).find((s) => s.member_id !== callerMember.id) ??
          null
      )
    : normalizeSheet(
        (visibleSheets ?? []).find(
          (s) => s.member_id === match.coach_b_member_id
        ) ?? null
      );

  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();
  const initialServerNowIso = new Date(nowMs).toISOString();
  const matchStartReached =
    match.scheduled_time !== null && Date.parse(match.scheduled_time) <= nowMs;
  const bothRevealed =
    Boolean(callerSheet?.isRevealed) && Boolean(opponentSheet?.isRevealed);
  const isRevealedGateActive =
    bothRevealed ||
    (matchStartReached && callerSheet !== null && opponentSheet !== null);

  // Compute Combined Speed Tier Report ONLY when simultaneously revealed
  let speedTierReport = null;
  if (isRevealedGateActive && callerSheet && opponentSheet) {
    const { data: allSpecies } = await supabase
      .from("species_catalog")
      .select(
        "id, slug, name_en, dex_number, base_species_slug, is_mega, base_stats, abilities, type_primary, type_secondary"
      );

    const speciesByName = new Map<string, RosterSpeciesRef>();
    for (const cat of allSpecies ?? []) {
      const stats = (cat.base_stats ?? {}) as Record<string, number>;
      const ref: RosterSpeciesRef = {
        speciesId: cat.id,
        slug: cat.slug,
        nameEn: cat.name_en,
        dexNumber: cat.dex_number,
        baseSpeciesSlug: cat.base_species_slug,
        isMega: cat.is_mega,
        baseStats: {
          hp: Number(stats.hp ?? 80),
          atk: Number(stats.atk ?? 80),
          def: Number(stats.def ?? 80),
          spa: Number(stats.spa ?? 80),
          spd: Number(stats.spd ?? 80),
          spe: Number(stats.spe ?? 80),
        },
        abilities: cat.abilities ?? [],
        typePrimary: cat.type_primary,
        typeSecondary: cat.type_secondary,
      };
      speciesByName.set(cat.slug.toLowerCase(), ref);
      speciesByName.set(
        cat.name_en.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        ref
      );
    }

    const sheetA =
      callerSheet.memberId === match.coach_a_member_id
        ? callerSheet
        : opponentSheet;
    const sheetB =
      sheetA.id === callerSheet.id ? opponentSheet : callerSheet;

    speedTierReport = computeCombinedSpeedTiers({
      coachALabel: coachAName,
      teamA: sheetA.parsedTeam,
      coachBLabel: coachBName,
      teamB: sheetB.parsedTeam,
      speciesByName,
    });
  }

  // Load When2Meet availability & activity logs
  const { data: availRows } = await supabase
    .from("match_availability")
    .select("member_id, slot_start, slot_end")
    .eq("match_id", match.id);

  const callerSlots = (availRows ?? [])
    .filter((a) => callerMember && a.member_id === callerMember.id)
    .map((a) => ({ slotStart: a.slot_start, slotEnd: a.slot_end }));

  const opponentSlots = (availRows ?? [])
    .filter((a) => !callerMember || a.member_id !== callerMember.id)
    .map((a) => ({ slotStart: a.slot_start, slotEnd: a.slot_end }));

  const { data: activityLogs } = await supabase
    .from("match_activity_logs")
    .select("id, event_type, payload, created_at")
    .eq("match_id", match.id)
    .order("created_at", { ascending: false });

  const { data: activeDisputes } = await supabase
    .from("disputes")
    .select("id, reason, status")
    .eq("match_id", match.id)
    .in("status", ["open", "under_review"])
    .limit(1);

  const openDispute = activeDisputes?.[0] ?? null;
  const canInspectDispute = Boolean(
    openDispute && isCommissioner && !isParticipant
  );

  const rawCfg = (league.config ?? {}) as {
    format?: {
      level_50_auto_adjust?: boolean;
      species_clause?: boolean;
      item_clause?: boolean;
      enabled_gimmick_slugs?: string[];
    };
    economy?: {
      active_gameday_squad_size?: number;
      captain_slot_cap?: number;
    };
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <Link
          href={`/leagues/${league.id}/matches`}
          className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:bg-card"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to Matches
        </Link>
        <span className="font-telemetry text-xs text-muted-foreground">
          {round?.label ?? "Matchup"} · BO{match.best_of}
        </span>
      </div>

      {/* Match Header Banner */}
      <section className="flex flex-col justify-between gap-3 rounded-md border border-border bg-card p-5 md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Swords className="size-4 text-crimson" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-info">
              {league.name}
            </span>
          </div>
          <h1 className="mt-1 font-broadcast-heading text-2xl font-bold tracking-wide text-foreground">
            {coachAName} vs {coachBName}
          </h1>
        </div>

        <div className="flex items-center gap-3 font-telemetry text-lg font-bold text-foreground">
          <span>{match.coach_a_games_won}</span>
          <span className="text-xs text-muted-foreground">—</span>
          <span>{match.coach_b_games_won}</span>
        </div>
      </section>

      {openDispute && (
        <DisputeInspectionModal
          disputeId={openDispute.id}
          disputeReason={openDispute.reason}
          canInspect={canInspectDispute}
        />
      )}

      <OtsRevealGate
        leagueId={league.id}
        matchId={match.id}
        callerMemberId={callerMember?.id ?? null}
        isParticipant={isParticipant}
        coachAName={coachAName}
        coachBName={coachBName}
        callerRoster={callerRoster}
        validationOptions={{
          expectedSquadSize: rawCfg.economy?.active_gameday_squad_size ?? 6,
          levelCap: 50,
          level50AutoAdjust: rawCfg.format?.level_50_auto_adjust ?? true,
          speciesClause: rawCfg.format?.species_clause ?? true,
          itemClause: rawCfg.format?.item_clause ?? true,
          captainSlotCap: rawCfg.economy?.captain_slot_cap ?? 1,
          enabledGimmickSlugs: rawCfg.format?.enabled_gimmick_slugs ?? [
            "mega_evolution",
          ],
        }}
        callerSheet={callerSheet}
        opponentSheet={opponentSheet}
        isRevealedGateActive={isRevealedGateActive}
      />

      {speedTierReport && <CombinedSpeedTier report={speedTierReport} />}

      <When2MeetGrid
        leagueId={league.id}
        matchId={match.id}
        callerMemberId={callerMember?.id ?? null}
        isParticipant={isParticipant}
        scheduledTime={match.scheduled_time}
        initialServerNowIso={initialServerNowIso}
        callerSlots={callerSlots}
        opponentSlots={opponentSlots}
        activityLogs={(activityLogs ?? []).map((l) => ({
          id: l.id,
          event_type: l.event_type,
          payload: (l.payload ?? {}) as Record<string, unknown>,
          created_at: l.created_at,
        }))}
      />
    </div>
  );
}
