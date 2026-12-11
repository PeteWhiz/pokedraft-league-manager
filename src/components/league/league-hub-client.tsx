"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Layers,
  Lock,
  MailPlus,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShieldOff,
  Swords,
  Ticket,
  Trophy,
  Users,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { attemptMutateLockedConfigAction } from "@/app/[locale]/(desktop)/leagues/new/actions";
import {
  createEmailInviteAction,
  regenerateLinkInviteAction,
} from "@/app/[locale]/(desktop)/join/actions";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import type { LeagueRulesetConfig } from "@/lib/governance/league-config";

export interface HubMemberItem {
  id: string;
  userId: string;
  teamName: string;
  role: string;
  isPlaying: boolean;
  primaryColor: string;
  secondaryColor: string;
  teamLogoUrl: string | null;
  draftBudgetRemaining: number;
}

export interface HubInviteItem {
  id: string;
  inviteType: "link" | "email";
  token: string;
  invitedEmail: string | null;
  maxUses: number;
  usesCount: number;
  status: string;
}

interface LeagueHubClientProps {
  league: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    status: string;
    visibility: string;
    accentColor: string;
    rulesetHash: string;
    lockedAt: string | null;
    iconUrl: string | null;
    bannerUrl: string | null;
    regulationName: string;
    config: LeagueRulesetConfig;
  };
  draftStatus: string | null;
  isCommissioner: boolean;
  snapshotCount: number;
  members: HubMemberItem[];
  invites: HubInviteItem[];
  auditLogs: Array<{
    id: string;
    action: string;
    justification: string | null;
    created_at: string;
  }>;
}

export function LeagueHubClient({
  league,
  draftStatus,
  isCommissioner,
  snapshotCount,
  members,
  invites,
  auditLogs,
}: LeagueHubClientProps) {
  const tHub = useTranslations("hub");
  const locale = useLocale();
  const router = useRouter();

  const [emailInput, setEmailInput] = React.useState("");
  const [inviteBusy, setInviteBusy] = React.useState(false);
  const [inviteFeedback, setInviteFeedback] = React.useState<string | null>(
    null
  );
  const [copiedToken, setCopiedToken] = React.useState<string | null>(null);

  const [testingLock, setTestingLock] = React.useState(false);
  const [lockProbeResult, setLockProbeResult] = React.useState<{
    mutated: boolean;
    errorCode: string | null;
    errorMessage: string | null;
  } | null>(null);

  const plannedCoaches = league.config.draft?.planned_coach_count ?? 8;
  const playingCount = members.filter((m) => m.isPlaying).length;
  const activeLinkInvite =
    invites.find((i) => i.inviteType === "link" && i.status === "active") ??
    invites.find((i) => i.inviteType === "link");

  const draftHref =
    draftStatus === "live" || draftStatus === "paused" || league.status === "drafting"
      ? `/leagues/${league.id}/draft`
      : `/leagues/${league.id}/draft/lobby`;

  const handleCopyToken = async (token: string) => {
    const shareUrl = `${window.location.origin}/${locale}/join/${token}`;
    await navigator.clipboard.writeText(shareUrl);
    setCopiedToken(token);
  };

  const handleSendEmailInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    setInviteBusy(true);
    setInviteFeedback(null);
    try {
      const res = await createEmailInviteAction({
        leagueId: league.id,
        email: emailInput.trim(),
      });
      if (!res.ok) {
        setInviteFeedback(res.error);
      } else {
        setInviteFeedback(
          `Direct invite issued for ${res.invite.invited_email} (Code: ${res.invite.token}).`
        );
        setEmailInput("");
        router.refresh();
      }
    } finally {
      setInviteBusy(false);
    }
  };

  const handleRegenerateLink = async () => {
    setInviteBusy(true);
    setInviteFeedback(null);
    try {
      const res = await regenerateLinkInviteAction({ leagueId: league.id });
      if (!res.ok) {
        setInviteFeedback(res.error);
      } else {
        setInviteFeedback(
          `Generated fresh capped link (${res.invite.token}, max ${res.invite.max_uses} uses).`
        );
        router.refresh();
      }
    } finally {
      setInviteBusy(false);
    }
  };

  const handleVerifyLock = async () => {
    setTestingLock(true);
    try {
      const tampered = {
        ...league.config,
        economy: {
          ...league.config.economy,
          point_budget_cap: 999,
        },
      };
      const result = await attemptMutateLockedConfigAction(league.id, tampered);
      setLockProbeResult(result);
    } finally {
      setTestingLock(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* League Header Banner */}
      <section
        className="flex flex-col justify-between gap-4 rounded-md border border-border bg-card p-5 md:flex-row md:items-center"
        style={{
          borderBottomWidth: "3px",
          borderBottomColor: league.accentColor,
        }}
      >
        <div className="flex items-start gap-3">
          {league.iconUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={league.iconUrl}
              alt={league.name}
              className="size-12 shrink-0 rounded-sm border border-border object-cover"
            />
          ) : (
            <div className="flex size-12 shrink-0 items-center justify-center rounded-sm border border-border bg-secondary text-gold">
              <Crown className="size-6" aria-hidden="true" />
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="league-lock-badge"
                className="inline-flex items-center gap-1 rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[11px] font-bold text-gold"
              >
                <Lock className="size-3" aria-hidden="true" />
                {humanizeLabel(league.status, locale)}
              </span>
              <span className="rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry text-[11px] font-semibold text-info">
                {playingCount} / {plannedCoaches} Coaches
              </span>
              <span className="rounded-sm border border-border bg-secondary px-2 py-0.5 font-telemetry text-[11px] text-muted-foreground">
                {league.regulationName}
              </span>
            </div>
            <h1 className="mt-2 font-broadcast-heading text-3xl font-bold tracking-wide text-foreground">
              {league.name}
            </h1>
            {league.description && (
              <p className="mt-1 text-xs text-muted-foreground">
                {league.description}
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-md border border-border bg-secondary px-3.5 py-2">
            <div className="text-[10px] font-semibold uppercase text-muted-foreground">
              {tHub("draftModeLabel")}
            </div>
            <div className="font-broadcast-heading text-sm font-bold text-foreground">
              {humanizeLabel(league.config.economy?.economy_mode ?? "point_budget", locale)}
            </div>
          </div>
          <div className="rounded-md border border-border bg-secondary px-3.5 py-2">
            <div className="text-[10px] font-semibold uppercase text-muted-foreground">
              {tHub("legalPoolLabel")}
            </div>
            <div
              data-testid="snapshot-species-count"
              className="font-telemetry text-lg font-bold text-foreground"
            >
              {snapshotCount}
            </div>
          </div>
        </div>
      </section>

      {/* Primary Quick Navigation Strip */}
      <section className="flex flex-wrap items-center gap-2.5 rounded-md border border-border bg-card p-4">
        <Link
          href={draftHref}
          data-testid="enter-draft-war-room-link"
          className="inline-flex h-9 items-center gap-2 rounded-sm bg-crimson px-3.5 text-xs font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
        >
          <Layers className="size-4" aria-hidden="true" />
          {draftStatus === "live" || draftStatus === "paused"
            ? tHub("enterDraftRoom")
            : tHub("enterDraftLobby")}
        </Link>
        <Link
          href={`/leagues/${league.id}/matches`}
          data-testid="enter-matchup-hub-link"
          className="inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-secondary px-3 text-xs font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background"
        >
          <Swords className="size-4" aria-hidden="true" />
          {tHub("scheduleMatches")}
        </Link>
        <Link
          href={`/leagues/${league.id}/standings`}
          data-testid="enter-standings-link"
          className="inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-secondary px-3 text-xs font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background"
        >
          <Trophy className="size-4" aria-hidden="true" />
          {tHub("standings")}
        </Link>
        <Link
          href={`/leagues/${league.id}/trades`}
          data-testid="enter-trades-link"
          className="inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-secondary px-3 text-xs font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background"
        >
          <ArrowLeftRight className="size-4" aria-hidden="true" />
          {tHub("transactions")}
        </Link>
        {isCommissioner && (
          <Link
            href={`/leagues/${league.id}/governance`}
            data-testid="enter-governance-link"
            className="inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-secondary px-3 text-xs font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background"
          >
            <Settings className="size-4" aria-hidden="true" />
            {tHub("leagueSettings")}
          </Link>
        )}
      </section>

      {/* Commissioner Invite Controls (Capped Link + Direct Email Invites) */}
      {isCommissioner && (
        <section
          data-testid="commissioner-invite-panel"
          className="rounded-md border border-border bg-card p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ticket className="size-4 text-gold" aria-hidden="true" />
              <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
                {tHub("invitesTitle")}
              </h2>
            </div>
            <span className="font-telemetry text-xs text-muted-foreground">
              {playingCount} / {plannedCoaches} Seats Filled
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Capped Invite Link */}
            <div className="flex flex-col justify-between gap-2.5 rounded-sm border border-border bg-secondary p-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    {tHub("cappedLinkHeading")}
                  </span>
                  {activeLinkInvite && (
                    <span
                      data-testid="link-invite-usage"
                      className="rounded-sm border border-border bg-card px-2 py-0.5 font-telemetry text-[11px] font-bold text-gold"
                    >
                      {activeLinkInvite.usesCount} / {activeLinkInvite.maxUses} Used
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {tHub("cappedLinkBody")}
                </p>
              </div>

              {activeLinkInvite ? (
                <div className="flex flex-wrap items-center gap-2">
                  <code
                    data-testid="league-invite-token"
                    className="flex-1 rounded-sm border border-border bg-card px-2.5 py-1.5 font-telemetry text-xs text-foreground"
                  >
                    {activeLinkInvite.token}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="copy-invite-link-btn"
                    onClick={() => handleCopyToken(activeLinkInvite.token)}
                  >
                    {copiedToken === activeLinkInvite.token ? (
                      <Check className="size-3.5 text-emerald" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                    Copy Link
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={inviteBusy}
                    onClick={handleRegenerateLink}
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    Reset Link
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  disabled={inviteBusy}
                  onClick={handleRegenerateLink}
                >
                  Generate Capped Invite Link
                </Button>
              )}
            </div>

            {/* Direct Email Invite Form */}
            <form
              onSubmit={handleSendEmailInvite}
              data-testid="email-invite-form"
              className="flex flex-col justify-between gap-2.5 rounded-sm border border-border bg-secondary p-4"
            >
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <MailPlus className="size-3.5 text-info" aria-hidden="true" />
                  <span>{tHub("emailInviteHeading")}</span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {tHub("emailInviteBody")}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  data-testid="input-invite-email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="coach@example.com"
                  className="h-9 min-w-[180px] flex-1 rounded-sm border border-border bg-card px-3 text-xs text-foreground outline-none focus:border-info"
                />
                <Button
                  type="submit"
                  size="sm"
                  data-testid="send-email-invite-btn"
                  disabled={inviteBusy || !emailInput.trim()}
                >
                  Send Invite
                </Button>
              </div>
            </form>
          </div>

          {inviteFeedback && (
            <div
              data-testid="invite-action-feedback"
              className="mt-3 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2 text-xs text-emerald"
            >
              {inviteFeedback}
            </div>
          )}

          {invites.filter((i) => i.inviteType === "email").length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {invites
                .filter((i) => i.inviteType === "email")
                .map((inv) => (
                  <span
                    key={inv.id}
                    className="rounded-sm border border-border bg-secondary px-2.5 py-1 font-telemetry text-[11px] text-muted-foreground"
                  >
                    {inv.invitedEmail} · {inv.token} ·{" "}
                    <strong className="text-foreground">
                      {humanizeLabel(inv.status, locale)}
                    </strong>
                  </span>
                ))}
            </div>
          )}
        </section>
      )}

      {/* Joined Teams & Coaches Directory */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="size-4 text-info" aria-hidden="true" />
            <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
              {tHub("coachDirectoryTitle")}
            </h2>
          </div>
          <span className="font-telemetry text-xs text-muted-foreground">
            {members.length} Active Profiles
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {members.map((m) => (
            <div
              key={m.id}
              data-testid={`hub-member-${m.id}`}
              className="flex items-center justify-between rounded-sm border border-border bg-secondary px-3.5 py-2.5"
              style={{
                borderLeftWidth: "3px",
                borderLeftColor: m.primaryColor,
              }}
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-foreground">
                  {m.teamName}
                </div>
                <div className="font-telemetry text-[11px] text-muted-foreground">
                  {humanizeLabel(m.role, locale)} ·{" "}
                  {m.isPlaying ? "Competing" : "Staff"}
                </div>
              </div>
              <span className="font-telemetry text-xs font-bold tabular-nums text-gold">
                {m.draftBudgetRemaining} Pts
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Ruleset Hash Lock Verification */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-emerald" aria-hidden="true" />
            <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
              {tHub("rulesetVerificationTitle")}
            </h2>
          </div>

          <Button
            type="button"
            variant="outline"
            data-testid="verify-immutability-lock-btn"
            disabled={testingLock}
            onClick={handleVerifyLock}
          >
            <ShieldOff className="size-4 text-crimson" aria-hidden="true" />
            {testingLock ? "Verifying Lock..." : "Verify Post-Lock Protection"}
          </Button>
        </div>

        <code
          data-testid="locked-ruleset-hash"
          className="mt-3 block break-all rounded-sm border border-border bg-secondary px-3 py-2 font-telemetry text-xs text-foreground"
        >
          {league.rulesetHash}
        </code>

        {lockProbeResult && (
          <div
            data-testid="lock-probe-result"
            className={
              !lockProbeResult.mutated
                ? "mt-3 flex items-start gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2.5 text-xs text-emerald"
                : "mt-3 flex items-start gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2.5 text-xs text-crimson"
            }
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold">
                {!lockProbeResult.mutated
                  ? `Blocked by PostgreSQL Trigger (${lockProbeResult.errorCode ?? "55000"})`
                  : "UNEXPECTED: Mutation succeeded!"}
              </div>
              {lockProbeResult.errorMessage && (
                <div className="mt-0.5 font-telemetry text-[11px]">
                  {lockProbeResult.errorMessage}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Human-Readable Audit Log */}
      <section className="rounded-md border border-border bg-card p-5">
        <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
          {tHub("auditTrailTitle")}
        </h2>
        <div className="mt-3 flex flex-col gap-2" data-testid="league-audit-list">
          {auditLogs.map((log) => (
            <div
              key={log.id}
              className="rounded-sm border border-border bg-secondary px-3 py-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-gold">
                  {humanizeLabel(log.action, locale)}
                </span>
                <span className="font-telemetry text-[11px] text-muted-foreground">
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
      </section>
    </div>
  );
}
