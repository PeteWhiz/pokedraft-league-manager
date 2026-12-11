"use client";

import * as React from "react";
import {
  ArrowRight,
  Crown,
  Layers,
  MailCheck,
  PlusCircle,
  Swords,
  Ticket,
  Trophy,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";

export interface OnboardingLeagueCard {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: string;
  role: string;
  teamName: string;
  iconUrl: string | null;
  bannerUrl: string | null;
  draftStatus: string | null;
}

export interface PendingInviteCard {
  id: string;
  token: string;
  leagueId: string;
  leagueName: string;
  invitedEmail: string;
}

interface OnboardingHomeProps {
  coachDisplayName: string;
  leagues: OnboardingLeagueCard[];
  pendingInvites: PendingInviteCard[];
}

function extractToken(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/\/join\/([^/?#]+)/i);
  if (match?.[1]) return match[1].trim();
  return trimmed;
}

export function OnboardingHome({
  coachDisplayName,
  leagues,
  pendingInvites,
}: OnboardingHomeProps) {
  const tHome = useTranslations("onboarding");
  const locale = useLocale();
  const router = useRouter();
  const [inviteInput, setInviteInput] = React.useState("");

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const token = extractToken(inviteInput);
    if (!token) return;
    router.push(`/join/${encodeURIComponent(token)}`);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Focused Onboarding / Command Header */}
      <section
        data-testid="onboarding-home-banner"
        className="flex flex-col justify-between gap-4 rounded-md border border-border bg-card p-6 md:flex-row md:items-center"
      >
        <div>
          <span className="inline-flex items-center rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry text-[11px] font-semibold text-info">
            {coachDisplayName}
          </span>
          <h1 className="mt-2 font-broadcast-heading text-3xl font-bold tracking-wide text-foreground">
            {leagues.length === 0
              ? tHome("welcomeTitle")
              : tHome("myLeaguesTitle")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {leagues.length === 0
              ? tHome("welcomeSubtitle")
              : tHome("myLeaguesSubtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/leagues/create"
            data-testid="create-league-cta"
            className="inline-flex h-10 items-center gap-2 rounded-sm bg-crimson px-4 text-sm font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
          >
            <PlusCircle className="size-4" aria-hidden="true" />
            {tHome("createLeagueButton")}
          </Link>
        </div>
      </section>

      {/* Pending Direct Email Invites */}
      {pendingInvites.length > 0 && (
        <section
          data-testid="pending-email-invites"
          className="rounded-md border border-gold/40 bg-card p-5"
        >
          <div className="mb-3 flex items-center gap-2">
            <MailCheck className="size-4 text-gold" aria-hidden="true" />
            <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
              {tHome("pendingInvitesTitle")}
            </h2>
          </div>
          <div className="flex flex-col gap-2.5">
            {pendingInvites.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border bg-secondary px-4 py-3"
              >
                <div>
                  <div className="text-sm font-semibold text-foreground">
                    {inv.leagueName}
                  </div>
                  <div className="font-telemetry text-xs text-muted-foreground">
                    {inv.invitedEmail}
                  </div>
                </div>
                <Link
                  href={`/join/${encodeURIComponent(inv.token)}`}
                  data-testid={`accept-email-invite-${inv.token}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-sm bg-emerald px-3.5 text-xs font-semibold text-white transition-colors duration-150 ease-out hover:bg-emerald/90"
                >
                  {tHome("acceptInviteButton")}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Primary 2-Card Onboarding Flow when 0 leagues (or compact Join Box when >= 1 league) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-md border border-border bg-card p-5">
          <div>
            <div className="flex items-center gap-2 text-crimson">
              <Crown className="size-5" aria-hidden="true" />
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                {tHome("createCardTitle")}
              </h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {tHome("createCardBody")}
            </p>
          </div>
          <div className="mt-4">
            <Link
              href="/leagues/create"
              data-testid="onboarding-create-league-btn"
              className="inline-flex h-9 items-center gap-2 rounded-sm bg-crimson px-4 text-xs font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
            >
              <PlusCircle className="size-4" aria-hidden="true" />
              {tHome("createLeagueButton")}
            </Link>
          </div>
        </div>

        <form
          onSubmit={handleJoinSubmit}
          data-testid="onboarding-join-form"
          className="flex flex-col justify-between rounded-md border border-border bg-card p-5"
        >
          <div>
            <div className="flex items-center gap-2 text-info">
              <Ticket className="size-5" aria-hidden="true" />
              <h2 className="font-broadcast-heading text-xl font-bold text-foreground">
                {tHome("joinCardTitle")}
              </h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {tHome("joinCardBody")}
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <input
              type="text"
              data-testid="onboarding-invite-input"
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value)}
              placeholder={tHome("invitePlaceholder")}
              className="h-9 min-w-[200px] flex-1 rounded-sm border border-border bg-secondary px-3 text-xs text-foreground outline-none focus:border-info"
            />
            <Button
              type="submit"
              size="sm"
              data-testid="onboarding-join-submit"
              disabled={!inviteInput.trim()}
            >
              {tHome("joinLeagueButton")}
            </Button>
          </div>
        </form>
      </div>

      {/* Active Leagues Directory (>= 1 league) */}
      {leagues.length > 0 && (
        <section
          data-testid="active-leagues-grid"
          className="flex flex-col gap-3"
        >
          <h2 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
            {tHome("activeLeaguesHeading")}
          </h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {leagues.map((lg) => {
              const draftTarget =
                lg.draftStatus === "live" ||
                lg.draftStatus === "paused" ||
                lg.status === "drafting"
                  ? `/leagues/${lg.id}/draft`
                  : `/leagues/${lg.id}/draft/lobby`;
              return (
                <article
                  key={lg.id}
                  data-testid={`home-league-card-${lg.id}`}
                  className="flex flex-col justify-between rounded-md border border-border bg-card p-5"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[11px] font-bold text-gold">
                        {humanizeLabel(lg.status, locale)}
                      </span>
                      <span className="font-telemetry text-[11px] text-muted-foreground">
                        {humanizeLabel(lg.role, locale)} · {lg.teamName}
                      </span>
                    </div>
                    <h3 className="mt-2 font-broadcast-heading text-xl font-bold text-foreground">
                      {lg.name}
                    </h3>
                    {lg.description && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {lg.description}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                    <Link
                      href={`/leagues/${lg.id}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-crimson px-3 text-xs font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
                    >
                      <Crown className="size-3.5" aria-hidden="true" />
                      {tHome("openHubButton")}
                    </Link>
                    {(lg.status === "setup" || lg.status === "drafting") && (
                      <Link
                        href={draftTarget}
                        className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-secondary px-3 text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:bg-background"
                      >
                        <Layers className="size-3.5" aria-hidden="true" />
                        {lg.status === "drafting"
                          ? tHome("openDraftRoomButton")
                          : tHome("openDraftLobbyButton")}
                      </Link>
                    )}
                    <Link
                      href={`/leagues/${lg.id}/matches`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-secondary px-3 text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:bg-background"
                    >
                      <Swords className="size-3.5" aria-hidden="true" />
                      {tHome("scheduleButton")}
                    </Link>
                    <Link
                      href={`/leagues/${lg.id}/standings`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-secondary px-3 text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:bg-background"
                    >
                      <Trophy className="size-3.5" aria-hidden="true" />
                      {tHome("standingsButton")}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
