import { notFound } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  LeagueHubClient,
  type HubInviteItem,
  type HubMemberItem,
} from "@/components/league/league-hub-client";
import type { LeagueRulesetConfig } from "@/lib/governance/league-config";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LeagueHubPage({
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
  const { data: league, error } = await supabase
    .from("leagues")
    .select(
      "id, slug, name, description, status, visibility, accent_color, icon_url, banner_url, config, ruleset_hash, locked_at, regulations ( name )"
    )
    .eq(column, id)
    .maybeSingle();

  if (error || !league) {
    notFound();
  }

  const [
    { data: snapshot },
    { data: memberRows },
    { data: draftRow },
    { data: auditLogs },
  ] = await Promise.all([
    supabase
      .from("league_board_snapshots")
      .select("entries")
      .eq("league_id", league.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("league_members")
      .select(
        "id, user_id, team_name, role, is_playing, primary_color, secondary_color, team_logo_url, draft_budget_remaining"
      )
      .eq("league_id", league.id)
      .eq("status", "active")
      .order("seed", { ascending: true, nullsFirst: false }),
    supabase
      .from("draft_sessions")
      .select("status")
      .eq("league_id", league.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("league_audit_logs")
      .select("id, action, justification, created_at")
      .eq("league_id", league.id)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  const members: HubMemberItem[] = (memberRows ?? []).map((m) => ({
    id: m.id,
    userId: m.user_id,
    teamName: m.team_name,
    role: m.role,
    isPlaying: m.is_playing,
    primaryColor: m.primary_color ?? "#D92D3A",
    secondaryColor: m.secondary_color ?? "#1A202C",
    teamLogoUrl: m.team_logo_url ?? null,
    draftBudgetRemaining: m.draft_budget_remaining,
  }));

  const callerMember = user
    ? members.find((m) => m.userId === user.id) ?? null
    : null;
  const isCommissioner =
    callerMember?.role === "commissioner" ||
    callerMember?.role === "co_commissioner";

  let invites: HubInviteItem[] = [];
  if (isCommissioner) {
    const { data: inviteRows } = await supabase
      .from("league_invites")
      .select("id, invite_type, token, invited_email, max_uses, uses_count, status")
      .eq("league_id", league.id)
      .order("created_at", { ascending: false });

    invites = (inviteRows ?? []).map((i) => ({
      id: i.id,
      inviteType: i.invite_type as "link" | "email",
      token: i.token,
      invitedEmail: i.invited_email,
      maxUses: i.max_uses,
      usesCount: i.uses_count,
      status: i.status,
    }));
  }

  const snapshotEntries = Array.isArray(snapshot?.entries)
    ? snapshot.entries
    : [];
  const regObj = Array.isArray(league.regulations)
    ? league.regulations[0]
    : league.regulations;

  return (
    <LeagueHubClient
      league={{
        id: league.id,
        slug: league.slug,
        name: league.name,
        description: league.description,
        status: league.status,
        visibility: league.visibility,
        accentColor: league.accent_color,
        iconUrl: league.icon_url ?? null,
        bannerUrl: league.banner_url ?? null,
        regulationName: regObj?.name ?? "Pokémon Champions — Regulation Set M-D",
        rulesetHash: league.ruleset_hash,
        lockedAt: league.locked_at,
        config: league.config as LeagueRulesetConfig,
      }}
      draftStatus={draftRow?.status ?? null}
      isCommissioner={isCommissioner}
      snapshotCount={snapshotEntries.length}
      members={members}
      invites={invites}
      auditLogs={auditLogs ?? []}
    />
  );
}
