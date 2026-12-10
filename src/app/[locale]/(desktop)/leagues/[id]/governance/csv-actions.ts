"use server";

import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  exportDraftBoardCsv,
  exportStandingsCsv,
  parseDraftBoardCsvImport,
  type CsvBoardEntry,
} from "@/lib/integrations/sheets-csv";
import {
  DEFAULT_TIEBREAKER_CASCADE,
  type LeagueRulesetConfig,
} from "@/lib/governance/league-config";
import type {
  CompletedMatchRecord,
  ScoringModel,
} from "@/lib/engine/scoring-models";
import {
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

export async function exportLeagueBoardCsvAction(leagueIdRaw: unknown) {
  const parsed = uuidSchema.safeParse(leagueIdRaw);
  if (!parsed.success) {
    return { ok: false as const, error: "Invalid league ID." };
  }

  const supabase = await createServerSupabaseClient();
  const { data: league } = await supabase
    .from("leagues")
    .select("id, slug")
    .eq("id", parsed.data)
    .maybeSingle();

  if (!league) {
    return { ok: false as const, error: "League not found or access denied." };
  }

  const { data: snapshot } = await supabase
    .from("league_board_snapshots")
    .select("entries")
    .eq("league_id", league.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const rawEntries = Array.isArray(snapshot?.entries)
    ? (snapshot.entries as Array<Record<string, unknown>>)
    : [];

  const boardEntries: CsvBoardEntry[] = rawEntries.map((e) => ({
    species_slug: typeof e.slug === "string" ? e.slug : String(e.species_id ?? ""),
    name_en: typeof e.name_en === "string" ? e.name_en : undefined,
    point_cost: typeof e.point_cost === "number" ? e.point_cost : 10,
    tier_label: typeof e.tier_label === "string" ? e.tier_label : "B",
    is_mega: Boolean(e.is_mega),
    utility_tags: Array.isArray(e.abilities)
      ? (e.abilities as string[])
      : [],
  }));

  const csv = exportDraftBoardCsv(boardEntries);
  return {
    ok: true as const,
    filename: `${league.slug}-draft-board.csv`,
    csv,
    rowCount: boardEntries.length,
  };
}

export async function exportLeagueStandingsCsvAction(leagueIdRaw: unknown) {
  const parsed = uuidSchema.safeParse(leagueIdRaw);
  if (!parsed.success) {
    return { ok: false as const, error: "Invalid league ID." };
  }

  const supabase = await createServerSupabaseClient();
  const { data: league } = await supabase
    .from("leagues")
    .select("id, slug, config")
    .eq("id", parsed.data)
    .maybeSingle();

  if (!league) {
    return { ok: false as const, error: "League not found or access denied." };
  }

  const [{ data: members }, { data: rounds }, { data: matches }, { data: games }] =
    await Promise.all([
      supabase
        .from("league_members")
        .select("id, team_name, seed, is_playing, conference, division, status")
        .eq("league_id", league.id)
        .eq("status", "active"),
      supabase
        .from("rounds")
        .select("id, round_number")
        .eq("league_id", league.id),
      supabase
        .from("matches")
        .select(
          "id, round_id, coach_a_member_id, coach_b_member_id, is_bye, best_of, status, winner_member_id, coach_a_games_won, coach_b_games_won"
        )
        .eq("league_id", league.id),
      supabase
        .from("match_games")
        .select(
          "match_id, game_number, winner_member_id, coach_a_kos, coach_b_kos, coach_a_indirect_kos, coach_b_indirect_kos"
        )
        .eq("league_id", league.id),
    ]);

  const config = (league.config ?? {}) as Partial<LeagueRulesetConfig>;
  const scoringModel: ScoringModel =
    config.scoring?.scoring_model ?? "weighted_bo3";
  const tiebreakerCascade: readonly TiebreakerKey[] =
    config.scoring?.tiebreaker_cascade ?? DEFAULT_TIEBREAKER_CASCADE;
  const roundNumberById = new Map(
    (rounds ?? []).map((r) => [r.id, r.round_number])
  );
  const gamesByMatch = new Map<
    string,
    NonNullable<typeof games>[number][]
  >();
  for (const g of games ?? []) {
    const arr = gamesByMatch.get(g.match_id) ?? [];
    arr.push(g);
    gamesByMatch.set(g.match_id, arr);
  }

  const coaches: SeasonCoach[] = (members ?? [])
    .filter((m) => m.is_playing)
    .map((m, i) => ({
      memberId: m.id,
      teamName: m.team_name,
      seed: m.seed ?? i + 1,
      conference: m.conference,
      division: m.division,
    }));

  const completed: CompletedMatchRecord[] = (matches ?? [])
    .filter(
      (m) =>
        m.status === "completed" ||
        m.status === "forfeit" ||
        m.status === "bye"
    )
    .map((m) => ({
      matchId: m.id,
      roundNumber: roundNumberById.get(m.round_id) ?? 1,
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
      games: (gamesByMatch.get(m.id) ?? []).map((g) => ({
        gameNumber: g.game_number,
        winnerMemberId: g.winner_member_id,
        coachAKos: g.coach_a_kos,
        coachBKos: g.coach_b_kos,
        coachAIndirectKos: g.coach_a_indirect_kos,
        coachBIndirectKos: g.coach_b_indirect_kos,
      })),
    }));

  const standings = computeStandings({
    coaches,
    matches: completed,
    scoringModel,
    tiebreakerCascade,
    threeWayH2hMiniLeague: config.scoring?.three_way_h2h_mini_league ?? true,
    swissOwpExcludeByes: config.scoring?.swiss_owp_exclude_byes ?? true,
    indirectKoAttribution: config.scoring?.indirect_ko_attribution ?? true,
  });

  const csv = exportStandingsCsv(standings.rows);
  return {
    ok: true as const,
    filename: `${league.slug}-standings.csv`,
    csv,
    rowCount: standings.rows.length,
  };
}

export async function validateLeagueCsvImportAction(rawInput: {
  leagueId: string;
  csvText: string;
}) {
  const parsedId = uuidSchema.safeParse(rawInput.leagueId);
  if (!parsedId.success) {
    return { ok: false as const, error: "Invalid league ID." };
  }

  const supabase = await createServerSupabaseClient();
  const { data: league } = await supabase
    .from("leagues")
    .select("id, regulation_id, locked_at")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (!league) {
    return { ok: false as const, error: "League not found." };
  }

  const { data: poolRows } = await supabase
    .from("regulation_legal_pools")
    .select("species_catalog ( slug )")
    .eq("regulation_id", league.regulation_id)
    .eq("is_legal", true);

  const legalSlugs = new Set<string>();
  for (const row of poolRows ?? []) {
    const cat = Array.isArray(row.species_catalog)
      ? row.species_catalog[0]
      : row.species_catalog;
    if (cat?.slug) legalSlugs.add(cat.slug);
  }

  const result = parseDraftBoardCsvImport(
    rawInput.csvText,
    legalSlugs.size > 0 ? legalSlugs : undefined
  );

  return {
    ok: result.ok,
    rows: result.rows,
    errors: result.errors,
    isRulesetLocked: league.locked_at !== null,
  };
}
