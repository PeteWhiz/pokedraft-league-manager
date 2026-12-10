import { notFound } from "next/navigation";
import { Swords } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Link } from "@/i18n/navigation";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MobileLeagueMatchPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();
  const column = UUID_REGEX.test(id) ? "id" : "slug";

  const { data: league } = await supabase
    .from("leagues")
    .select("id, name")
    .eq(column, id)
    .maybeSingle();

  if (!league) {
    notFound();
  }

  const [{ data: members }, { data: matches }] = await Promise.all([
    supabase
      .from("league_members")
      .select("id, team_name")
      .eq("league_id", league.id),
    supabase
      .from("matches")
      .select(
        "id, coach_a_member_id, coach_b_member_id, is_bye, status, coach_a_games_won, coach_b_games_won"
      )
      .eq("league_id", league.id)
      .order("created_at", { ascending: true }),
  ]);

  const nameById = new Map((members ?? []).map((m) => [m.id, m.team_name]));

  return (
    <div
      data-testid="mobile-match-view"
      className="flex flex-col gap-3"
    >
      <section className="rounded-md border border-border bg-card p-3.5">
        <div className="flex items-center gap-2">
          <Swords className="size-4 text-crimson" aria-hidden="true" />
          <span className="font-telemetry text-[11px] font-bold uppercase text-info">
            MOBILE MATCH COMPANION
          </span>
        </div>
        <h1 className="mt-1 truncate font-broadcast-heading text-xl font-bold text-foreground">
          {league.name} · Matches
        </h1>
      </section>

      {(matches ?? []).map((m) => (
        <div
          key={m.id}
          className="flex flex-col gap-2 rounded-md border border-border bg-card p-3.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-foreground">
              {nameById.get(m.coach_a_member_id) ?? "Coach A"} vs{" "}
              {m.is_bye
                ? "BYE"
                : m.coach_b_member_id
                  ? (nameById.get(m.coach_b_member_id) ?? "Coach B")
                  : "TBD"}
            </span>
            <span className="rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[10px] font-bold uppercase text-gold">
              {m.status}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-telemetry text-sm font-bold tabular-nums text-foreground">
              {m.coach_a_games_won} - {m.coach_b_games_won}
            </span>
            <Link
              href={`/leagues/${league.id}/matches/${m.id}`}
              className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-sm border border-border bg-secondary px-3 text-xs font-semibold text-foreground"
            >
              Open OTS &amp; Schedule
            </Link>
          </div>
        </div>
      ))}
    </div>
  );
}
