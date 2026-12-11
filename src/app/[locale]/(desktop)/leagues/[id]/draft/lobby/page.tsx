import { notFound } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  DraftLobbyClient,
  type LobbyCoachRow,
} from "@/components/draft/draft-lobby-client";
import type { LeagueRulesetConfig } from "@/lib/governance/league-config";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function DraftLobbyPage({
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
  const { data: league } = await supabase
    .from("leagues")
    .select("id, name, status, config")
    .eq(column, id)
    .maybeSingle();

  if (!league) {
    notFound();
  }

  const [{ data: memberRows }, { data: sessionRow }] = await Promise.all([
    supabase
      .from("league_members")
      .select(
        "id, user_id, team_name, role, is_playing, is_ready, primary_color, team_logo_url"
      )
      .eq("league_id", league.id)
      .eq("status", "active")
      .order("joined_at", { ascending: true }),
    supabase
      .from("draft_sessions")
      .select("status, pacing_mode")
      .eq("league_id", league.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const callerMember = user
    ? (memberRows ?? []).find((m) => m.user_id === user.id) ?? null
    : null;
  const isCommissioner =
    callerMember?.role === "commissioner" ||
    callerMember?.role === "co_commissioner";

  const cfg = (league.config ?? {}) as Partial<LeagueRulesetConfig>;
  const plannedCoaches = cfg.draft?.planned_coach_count ?? 8;
  const draftMode = cfg.economy?.economy_mode ?? "point_budget";
  const pacingMode = sessionRow?.pacing_mode ?? cfg.draft?.pacing_mode ?? "live";

  const coaches: LobbyCoachRow[] = (memberRows ?? []).map((m) => ({
    id: m.id,
    teamName: m.team_name,
    role: m.role,
    isPlaying: m.is_playing,
    isReady: m.is_ready ?? true,
    primaryColor: m.primary_color ?? "#D92D3A",
    teamLogoUrl: m.team_logo_url ?? null,
  }));

  return (
    <DraftLobbyClient
      leagueId={league.id}
      leagueName={league.name}
      plannedCoaches={plannedCoaches}
      draftMode={draftMode}
      pacingMode={pacingMode}
      draftStatus={sessionRow?.status ?? "scheduled"}
      isCommissioner={isCommissioner}
      coaches={coaches}
    />
  );
}
