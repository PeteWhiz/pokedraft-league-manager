import { notFound } from "next/navigation";
import { Shield } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MobileLeagueRosterPage({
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

  const { data: rosters } = await supabase
    .from("rosters")
    .select(
      "id, member_id, point_cost, acquisition_source, league_members ( team_name ), species_catalog ( name_en, type_primary, base_stats )"
    )
    .eq("league_id", league.id)
    .eq("is_active", true)
    .order("acquired_at", { ascending: false });

  return (
    <div
      data-testid="mobile-roster-view"
      className="flex flex-col gap-3"
    >
      <section className="rounded-md border border-border bg-card p-3.5">
        <div className="flex items-center gap-2">
          <Shield className="size-4 text-emerald" aria-hidden="true" />
          <span className="font-telemetry text-[11px] font-bold uppercase text-emerald">
            MOBILE ACTIVE ROSTERS
          </span>
        </div>
        <h1 className="mt-1 truncate font-broadcast-heading text-xl font-bold text-foreground">
          {league.name} · Rosters
        </h1>
      </section>

      <section className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full min-w-[460px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border bg-secondary font-telemetry text-[10px] uppercase text-muted-foreground">
              <th className="sticky left-0 z-10 bg-secondary px-3 py-2">
                Pokémon
              </th>
              <th className="px-3 py-2">Coach</th>
              <th className="px-3 py-2 text-right">Pts</th>
              <th className="px-3 py-2 text-right">Spe</th>
              <th className="px-3 py-2">Source</th>
            </tr>
          </thead>
          <tbody>
            {(rosters ?? []).map((r) => {
              const cat = Array.isArray(r.species_catalog)
                ? r.species_catalog[0]
                : r.species_catalog;
              const lm = Array.isArray(r.league_members)
                ? r.league_members[0]
                : r.league_members;
              const stats = (cat?.base_stats ?? {}) as Record<string, number>;
              return (
                <tr key={r.id} className="border-b border-border">
                  <td className="sticky left-0 z-10 bg-card px-3 py-2.5 font-semibold text-foreground">
                    {cat?.name_en ?? "Pokemon"}
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {lm?.team_name ?? "Coach"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-telemetry font-bold tabular-nums text-gold">
                    {r.point_cost}
                  </td>
                  <td className="px-3 py-2.5 text-right font-telemetry tabular-nums">
                    {Number(stats.spe ?? 80)}
                  </td>
                  <td className="px-3 py-2.5 font-telemetry text-[10px] uppercase text-muted-foreground">
                    {r.acquisition_source}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
