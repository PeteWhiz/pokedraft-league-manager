import { notFound } from "next/navigation";
import { Bell } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MobileLeagueAlertsPage({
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

  const { data: logs } = await supabase
    .from("league_audit_logs")
    .select("id, action, justification, created_at")
    .eq("league_id", league.id)
    .order("created_at", { ascending: false })
    .limit(20);

  return (
    <div
      data-testid="mobile-alerts-view"
      className="flex flex-col gap-3"
    >
      <section className="rounded-md border border-border bg-card p-3.5">
        <div className="flex items-center gap-2">
          <Bell className="size-4 text-gold" aria-hidden="true" />
          <span className="font-telemetry text-[11px] font-bold uppercase text-gold">
            MOBILE BROADCAST ALERTS
          </span>
        </div>
        <h1 className="mt-1 truncate font-broadcast-heading text-xl font-bold text-foreground">
          {league.name} · Telemetry Feed
        </h1>
      </section>

      {(logs ?? []).length === 0 ? (
        <div className="rounded-md border border-border bg-card p-4 text-xs text-muted-foreground">
          No governance or match alerts recorded yet.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {(logs ?? []).map((log) => (
            <div
              key={log.id}
              className="rounded-md border border-border bg-card p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-telemetry font-bold text-gold">
                  {log.action}
                </span>
                <span className="font-telemetry text-[10px] tabular-nums text-muted-foreground">
                  {log.created_at}
                </span>
              </div>
              {log.justification && (
                <p className="mt-1 text-muted-foreground">
                  {log.justification}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
