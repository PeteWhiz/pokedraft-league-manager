import { notFound } from "next/navigation";
import { Gavel } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { resolveLeagueAccentPair } from "@/lib/theme/league-accent";
import {
  DisputeConsole,
  type AuditTrailItem,
  type DisputeConsoleItem,
  type OrphanTransferMemberOption,
  type ReplacementCandidateOption,
} from "@/components/season/dispute-console";
import { CsvSheetsPanel } from "@/components/governance/csv-sheets-panel";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LeagueGovernancePage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const column = UUID_REGEX.test(id) ? "id" : "slug";
  const { data: league } = await supabase
    .from("leagues")
    .select("id, name, slug, accent_color")
    .eq(column, id)
    .maybeSingle();

  if (!league) {
    notFound();
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [
    { data: members },
    { data: matches },
    { data: rounds },
    { data: matchGames },
    { data: disputes },
    { data: activityLogs },
    { data: auditLogs },
    { data: profilesRows },
  ] = await Promise.all([
    supabase
      .from("league_members")
      .select("id, user_id, team_name, role, is_playing, status")
      .eq("league_id", league.id)
      .eq("status", "active"),
    supabase
      .from("matches")
      .select("id, round_id, coach_a_member_id, coach_b_member_id, status")
      .eq("league_id", league.id),
    supabase
      .from("rounds")
      .select("id, label")
      .eq("league_id", league.id),
    supabase
      .from("match_games")
      .select("match_id, game_number")
      .eq("league_id", league.id),
    supabase
      .from("disputes")
      .select(
        "id, match_id, opened_by_member_id, reason, evidence_urls, status, resolution_notes, created_at"
      )
      .eq("league_id", league.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("match_activity_logs")
      .select("match_id, event_type, payload, created_at")
      .eq("league_id", league.id)
      .eq("event_type", "emergency_rematch_valve")
      .order("created_at", { ascending: false }),
    supabase
      .from("league_audit_logs")
      .select("id, action, justification, created_at")
      .eq("league_id", league.id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("profiles")
      .select("id, username, display_name")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const callerMember = user
    ? (members ?? []).find((m) => m.user_id === user.id) ?? null
    : null;
  const callerIsCommissioner =
    callerMember?.role === "commissioner" ||
    callerMember?.role === "co_commissioner";

  const memberNameById = new Map(
    (members ?? []).map((m) => [m.id, m.team_name])
  );
  const matchById = new Map((matches ?? []).map((m) => [m.id, m]));
  const roundLabelById = new Map((rounds ?? []).map((r) => [r.id, r.label]));

  const gameCountByMatch = new Map<string, number>();
  for (const g of matchGames ?? []) {
    gameCountByMatch.set(
      g.match_id,
      (gameCountByMatch.get(g.match_id) ?? 0) + 1
    );
  }

  const rematchTokenByMatch = new Map<string, string>();
  for (const act of activityLogs ?? []) {
    const payload = (act.payload ?? {}) as Record<string, unknown>;
    if (
      typeof payload.rematch_token === "string" &&
      !rematchTokenByMatch.has(act.match_id)
    ) {
      rematchTokenByMatch.set(act.match_id, payload.rematch_token);
    }
  }

  const disputeItems: DisputeConsoleItem[] = (disputes ?? []).map((d) => {
    const match = matchById.get(d.match_id);
    const coachAId = match?.coach_a_member_id ?? "";
    const coachBId = match?.coach_b_member_id ?? null;
    return {
      id: d.id,
      matchId: d.match_id,
      matchLabel: match
        ? (roundLabelById.get(match.round_id) ?? "Match")
        : "Match",
      coachAMemberId: coachAId,
      coachAName: memberNameById.get(coachAId) ?? "Coach A",
      coachBMemberId: coachBId,
      coachBName: coachBId ? (memberNameById.get(coachBId) ?? "Coach B") : "BYE",
      preservedGamesCount: gameCountByMatch.get(d.match_id) ?? 0,
      openedByName: memberNameById.get(d.opened_by_member_id) ?? "Coach",
      reason: d.reason,
      evidenceUrls: d.evidence_urls ?? [],
      status: d.status,
      resolutionNotes: d.resolution_notes,
      rematchToken: rematchTokenByMatch.get(d.match_id) ?? null,
    };
  });

  const existingMemberUserIds = new Set((members ?? []).map((m) => m.user_id));
  const replacementCandidates: ReplacementCandidateOption[] = (
    profilesRows ?? []
  )
    .filter((p) => !existingMemberUserIds.has(p.id))
    .map((p) => ({
      userId: p.id,
      displayName: p.display_name,
      username: p.username,
    }));

  const activeMembers: OrphanTransferMemberOption[] = (members ?? [])
    .filter((m) => m.is_playing)
    .map((m) => ({
      memberId: m.id,
      teamName: m.team_name,
      role: m.role,
    }));

  const auditItems: AuditTrailItem[] = (auditLogs ?? []).map((a) => ({
    id: a.id,
    action: a.action,
    justification: a.justification,
    createdAt: a.created_at,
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
            <Gavel className="size-4 text-crimson" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-info">
              GOVERNANCE CONSOLE &amp; SELF-RECUSAL ENFORCEMENT
            </span>
          </div>
          <h1 className="mt-1 font-broadcast-heading text-2xl font-bold tracking-wide text-foreground">
            {league.name} · Disputes &amp; Governance
          </h1>
        </div>
        <span className="font-telemetry text-xs text-muted-foreground">
          {callerMember
            ? `${callerMember.team_name} (${callerMember.role})`
            : "SPECTATOR / GUEST"}
        </span>
      </section>

      <DisputeConsole
        leagueId={league.id}
        callerMemberId={callerMember?.id ?? null}
        callerIsCommissioner={callerIsCommissioner}
        disputes={disputeItems}
        activeMembers={activeMembers}
        replacementCandidates={replacementCandidates}
        auditLogs={auditItems}
      />

      <CsvSheetsPanel leagueId={league.id} />
    </div>
  );
}
