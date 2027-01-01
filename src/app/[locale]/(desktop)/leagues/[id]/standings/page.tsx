import { notFound } from "next/navigation";
import { Trophy } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import { resolveLeagueAccentPair } from "@/lib/theme/league-accent";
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
import { generatePlayoffBracket } from "@/lib/engine/season-generator";
import {
  StandingsTable,
  type MatchReportCardItem,
} from "@/components/season/standings-table";
import { PlayoffBracket } from "@/components/season/playoff-bracket";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LeagueStandingsPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const supabase = await createServerSupabaseClient();

  const column = UUID_REGEX.test(id) ? "id" : "slug";
  const { data: league } = await supabase
    .from("leagues")
    .select("id, name, slug, accent_color, config")
    .eq(column, id)
    .maybeSingle();

  if (!league) {
    notFound();
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: members }, { data: rounds }, { data: matches }, { data: games }] =
    await Promise.all([
      supabase
        .from("league_members")
        .select("id, user_id, team_name, seed, role, is_playing, conference, division, status")
        .eq("league_id", league.id)
        .eq("status", "active")
        .order("seed", { ascending: true }),
      supabase
        .from("rounds")
        .select("id, round_number, stage, label, status")
        .eq("league_id", league.id)
        .order("round_number", { ascending: true }),
      supabase
        .from("matches")
        .select(
          "id, round_id, coach_a_member_id, coach_b_member_id, is_bye, best_of, status, winner_member_id, coach_a_games_won, coach_b_games_won, coach_a_ko_diff, coach_a_confirmed_at, coach_b_confirmed_at, result_revision"
        )
        .eq("league_id", league.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("match_games")
        .select(
          "match_id, game_number, winner_member_id, coach_a_kos, coach_b_kos, coach_a_indirect_kos, coach_b_indirect_kos, replay_url"
        )
        .eq("league_id", league.id)
        .order("game_number", { ascending: true }),
    ]);

  const config = (league.config ?? {}) as Partial<LeagueRulesetConfig>;
  const scoringModel: ScoringModel =
    config.scoring?.scoring_model ?? "weighted_bo3";
  const tiebreakerCascade: readonly TiebreakerKey[] =
    config.scoring?.tiebreaker_cascade ?? DEFAULT_TIEBREAKER_CASCADE;
  const threeWayH2h = config.scoring?.three_way_h2h_mini_league ?? true;
  const swissOwpExcludeByes = config.scoring?.swiss_owp_exclude_byes ?? true;
  const indirectKoEnabled = config.scoring?.indirect_ko_attribution ?? true;
  const qualifierCount = config.schedule?.playoff_qualifier_count ?? 4;
  const playInEnabled = config.schedule?.play_in_bracket_enabled ?? false;
  const totalConfiguredRounds = config.schedule?.regular_season_rounds ?? 7;

  const competingMembers = (members ?? []).filter((m) => m.is_playing);
  const seasonCoaches: SeasonCoach[] = competingMembers.map((m, idx) => ({
    memberId: m.id,
    teamName: m.team_name,
    seed: m.seed ?? idx + 1,
    conference: m.conference ?? null,
    division: m.division ?? null,
  }));

  const roundNumberById = new Map(
    (rounds ?? []).map((r) => [r.id, r.round_number])
  );
  const roundLabelById = new Map((rounds ?? []).map((r) => [r.id, r.label]));
  const memberNameById = new Map(
    (members ?? []).map((m) => [m.id, m.team_name])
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

  const completedRecords: CompletedMatchRecord[] = (matches ?? [])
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

  const playedRoundsCount = new Set(
    completedRecords.map((r) => r.roundNumber)
  ).size;
  const remainingRounds = Math.max(0, totalConfiguredRounds - playedRoundsCount);

  const standingsResult = computeStandings({
    coaches: seasonCoaches,
    matches: completedRecords,
    scoringModel,
    tiebreakerCascade,
    threeWayH2hMiniLeague: threeWayH2h,
    swissOwpExcludeByes,
    indirectKoAttribution: indirectKoEnabled,
    remainingRounds,
    qualifierCount: Math.min(qualifierCount, seasonCoaches.length),
  });

  const bracket = generatePlayoffBracket({
    rankedCoaches: standingsResult.rows,
    qualifierCount: Math.min(qualifierCount, seasonCoaches.length),
    playInEnabled,
  });

  const callerMember = user
    ? (members ?? []).find((m) => m.user_id === user.id) ?? null
    : null;
  const isCommissioner =
    callerMember?.role === "commissioner" ||
    callerMember?.role === "co_commissioner";

  const matchItems: MatchReportCardItem[] = (matches ?? [])
    .filter((m) => !m.is_bye)
    .map((m) => ({
      id: m.id,
      roundLabel: roundLabelById.get(m.round_id) ?? "Round",
      coachAMemberId: m.coach_a_member_id,
      coachAName: memberNameById.get(m.coach_a_member_id) ?? "Coach A",
      coachBMemberId: m.coach_b_member_id,
      coachBName: m.coach_b_member_id
        ? (memberNameById.get(m.coach_b_member_id) ?? "Coach B")
        : "BYE",
      bestOf: m.best_of,
      status: m.status,
      coachAGamesWon: m.coach_a_games_won,
      coachBGamesWon: m.coach_b_games_won,
      coachAKoDiff: m.coach_a_ko_diff,
      coachAConfirmedAt: m.coach_a_confirmed_at,
      coachBConfirmedAt: m.coach_b_confirmed_at,
      resultRevision: m.result_revision,
      games: (gamesByMatch.get(m.id) ?? []).map((g) => ({
        gameNumber: g.game_number,
        winnerMemberId: g.winner_member_id,
        coachAKos: g.coach_a_kos,
        coachBKos: g.coach_b_kos,
        coachAIndirectKos: g.coach_a_indirect_kos,
        coachBIndirectKos: g.coach_b_indirect_kos,
        replayUrl: g.replay_url,
      })),
    }));

  const accentPair = resolveLeagueAccentPair(league.accent_color);

  return (
    <div className="flex flex-col gap-5">
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-5"
        style={{
          borderBottomWidth: "3px",
          borderBottomColor: accentPair.dark,
        }}
      >
        <div>
          <div className="flex items-center gap-2">
            <Trophy className="size-4 text-gold" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-info">
              SEASON ENGINE · {humanizeLabel(scoringModel, locale)}
            </span>
          </div>
          <h1 className="mt-1 font-broadcast-heading text-2xl font-bold tracking-wide text-foreground">
            {league.name} · Standings &amp; Playoffs
          </h1>
        </div>
        <span className="font-telemetry text-xs text-muted-foreground">
          {seasonCoaches.length} COACHES · {completedRecords.length} FINALIZED
        </span>
      </section>

      <StandingsTable
        leagueId={league.id}
        standings={standingsResult.rows}
        indirectKoEnabled={indirectKoEnabled}
        callerMemberId={callerMember?.id ?? null}
        isCommissioner={isCommissioner}
        matches={matchItems}
      />

      <PlayoffBracket bracket={bracket} leagueAccent={accentPair.dark} />
    </div>
  );
}
