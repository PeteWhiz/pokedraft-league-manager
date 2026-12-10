import { notFound } from "next/navigation";
import { Layers } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Link } from "@/i18n/navigation";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MobileLeagueDraftPage({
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

  const [{ data: session }, { data: snapshot }] = await Promise.all([
    supabase
      .from("draft_sessions")
      .select("status, current_pick_number, total_rounds")
      .eq("league_id", league.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("league_board_snapshots")
      .select("entries")
      .eq("league_id", league.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const entries = Array.isArray(snapshot?.entries)
    ? (snapshot.entries as Array<Record<string, unknown>>).slice(0, 18)
    : [];

  return (
    <div
      data-testid="mobile-draft-view"
      className="flex flex-col gap-4"
    >
      <section className="rounded-md border border-border bg-card p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="size-4 text-crimson" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-gold">
              MOBILE DRAFT COMPANION
            </span>
          </div>
          <span className="rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry text-[10px] font-bold uppercase text-info">
            {session ? `PICK #${session.current_pick_number}` : "BOARD READY"}
          </span>
        </div>
        <h1 className="mt-1 truncate font-broadcast-heading text-xl font-bold text-foreground">
          {league.name}
        </h1>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link
            href={`/leagues/${league.id}/draft`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-sm bg-crimson px-3 text-xs font-semibold text-white"
          >
            Open Full War Room
          </Link>
        </div>
      </section>

      {/* Sticky Left Column Horizontal Scroller */}
      <section className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full min-w-[460px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border bg-secondary font-telemetry text-[10px] uppercase text-muted-foreground">
              <th className="sticky left-0 z-10 bg-secondary px-3 py-2">
                Species
              </th>
              <th className="px-3 py-2 text-right">Pts</th>
              <th className="px-3 py-2 text-right">Tier</th>
              <th className="px-3 py-2 text-right">Spe</th>
              <th className="px-3 py-2">Type</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, idx) => {
              const stats = (entry.base_stats ?? {}) as Record<string, number>;
              return (
                <tr key={idx} className="border-b border-border">
                  <td className="sticky left-0 z-10 bg-card px-3 py-2.5 font-semibold text-foreground">
                    {typeof entry.name_en === "string" ? entry.name_en : "Species"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-telemetry font-bold tabular-nums text-gold">
                    {typeof entry.point_cost === "number" ? entry.point_cost : 10}
                  </td>
                  <td className="px-3 py-2.5 text-right font-telemetry">
                    {typeof entry.tier_label === "string" ? entry.tier_label : "B"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-telemetry tabular-nums">
                    {Number(stats.spe ?? 80)}
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {typeof entry.type_primary === "string"
                      ? entry.type_primary
                      : "Normal"}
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
