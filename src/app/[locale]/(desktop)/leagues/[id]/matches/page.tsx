import { notFound } from "next/navigation";
import { Swords } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  MatchupCard,
  type MatchBroadcastBadge,
} from "@/components/match/matchup-card";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LeagueMatchesPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const column = UUID_REGEX.test(id) ? "id" : "slug";
  const { data: league } = await supabase
    .from("leagues")
    .select("id, name, slug")
    .eq(column, id)
    .maybeSingle();

  if (!league) {
    notFound();
  }

  const { data: roundRows } = await supabase
    .from("rounds")
    .select("id, round_number, stage, label")
    .eq("league_id", league.id)
    .order("round_number", { ascending: true });

  const { data: matchRows } = await supabase
    .from("matches")
    .select(
      "id, round_id, coach_a_member_id, coach_b_member_id, is_bye, best_of, scheduled_time, status, coach_a_games_won, coach_b_games_won"
    )
    .eq("league_id", league.id)
    .order("created_at", { ascending: true });

  const { data: memberRows } = await supabase
    .from("league_members")
    .select("id, team_name")
    .eq("league_id", league.id);

  const { data: revealedSheets } = await supabase
    .from("team_sheets")
    .select("match_id, is_revealed, locked_at")
    .eq("league_id", league.id);

  const roundLabelById = new Map((roundRows ?? []).map((r) => [r.id, r.label]));
  const memberNameById = new Map(
    (memberRows ?? []).map((m) => [m.id, m.team_name])
  );

  const sheetsByMatch = new Map<
    string,
    Array<{ is_revealed: boolean; locked_at: string | null }>
  >();
  for (const s of revealedSheets ?? []) {
    const arr = sheetsByMatch.get(s.match_id) ?? [];
    arr.push(s);
    sheetsByMatch.set(s.match_id, arr);
  }

  const resolveStatusBadge = (match: {
    id: string;
    status: string;
  }): MatchBroadcastBadge => {
    if (match.status === "disputed") return "DISPUTED";
    if (match.status === "completed" || match.status === "forfeit") {
      return "FINAL";
    }
    const sheets = sheetsByMatch.get(match.id) ?? [];
    if (sheets.some((s) => s.is_revealed)) return "OTS_REVEALED";
    if (sheets.some((s) => s.locked_at !== null)) return "OTS_SEALED";
    return "SCHEDULED";
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="flex items-center justify-between rounded-md border border-border bg-card p-5">
        <div>
          <div className="flex items-center gap-2">
            <Swords className="size-4 text-crimson" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-info">
              MATCHUP HUB &amp; OTS GATE
            </span>
          </div>
          <h1 className="mt-1 font-broadcast-heading text-2xl font-bold tracking-wide text-foreground">
            {league.name} · Schedule &amp; Matchups
          </h1>
        </div>
        <span className="font-telemetry text-xs text-muted-foreground">
          {(matchRows ?? []).length} MATCHES
        </span>
      </section>

      {(matchRows ?? []).length === 0 ? (
        <section className="rounded-md border border-border bg-card p-6 text-center text-xs text-muted-foreground">
          No rounds or matchups have been generated for this league yet.
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(matchRows ?? []).map((match) => (
            <MatchupCard
              key={match.id}
              leagueId={league.id}
              matchId={match.id}
              roundLabel={roundLabelById.get(match.round_id) ?? "Round"}
              coachAName={
                memberNameById.get(match.coach_a_member_id) ?? "Coach A"
              }
              coachBName={
                match.is_bye
                  ? "BYE"
                  : (match.coach_b_member_id &&
                      memberNameById.get(match.coach_b_member_id)) ??
                    "Coach B"
              }
              coachAGamesWon={match.coach_a_games_won}
              coachBGamesWon={match.coach_b_games_won}
              bestOf={match.best_of}
              scheduledTime={match.scheduled_time}
              statusBadge={resolveStatusBadge(match)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
