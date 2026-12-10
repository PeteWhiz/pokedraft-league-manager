import { notFound } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { LockedLeaguePanel } from "@/components/league/locked-league-panel";
import type { LeagueRulesetConfig } from "@/lib/governance/league-config";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LeagueDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const column = UUID_REGEX.test(id) ? "id" : "slug";
  const { data: league, error } = await supabase
    .from("leagues")
    .select(
      "id, slug, name, status, visibility, accent_color, config, ruleset_hash, locked_at"
    )
    .eq(column, id)
    .maybeSingle();

  if (error || !league) {
    notFound();
  }

  const { data: snapshot } = await supabase
    .from("league_board_snapshots")
    .select("entries")
    .eq("league_id", league.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { count: memberCount } = await supabase
    .from("league_members")
    .select("id", { count: "exact", head: true })
    .eq("league_id", league.id);

  const { data: auditLogs } = await supabase
    .from("league_audit_logs")
    .select("id, action, justification, created_at")
    .eq("league_id", league.id)
    .order("created_at", { ascending: false })
    .limit(10);

  const snapshotEntries = Array.isArray(snapshot?.entries)
    ? snapshot.entries
    : [];

  return (
    <LockedLeaguePanel
      league={{
        id: league.id,
        slug: league.slug,
        name: league.name,
        status: league.status,
        visibility: league.visibility,
        accentColor: league.accent_color,
        rulesetHash: league.ruleset_hash,
        lockedAt: league.locked_at,
        config: league.config as LeagueRulesetConfig,
      }}
      snapshotCount={snapshotEntries.length}
      memberCount={memberCount ?? 0}
      auditLogs={auditLogs ?? []}
    />
  );
}
