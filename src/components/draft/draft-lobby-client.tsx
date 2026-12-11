"use client";

import * as React from "react";
import {
  CheckCircle2,
  Clock,
  Crown,
  Play,
  Shuffle,
  UserMinus,
  Users,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import {
  removeLobbyCoachAction,
  startRandomizedDraftAction,
} from "@/app/[locale]/(desktop)/join/actions";

export interface LobbyCoachRow {
  id: string;
  teamName: string;
  role: string;
  isPlaying: boolean;
  isReady: boolean;
  primaryColor: string;
  teamLogoUrl: string | null;
}

interface DraftLobbyClientProps {
  leagueId: string;
  leagueName: string;
  plannedCoaches: number;
  draftMode: string;
  pacingMode: string;
  draftStatus: string;
  isCommissioner: boolean;
  coaches: LobbyCoachRow[];
}

export function DraftLobbyClient({
  leagueId,
  leagueName,
  plannedCoaches,
  draftMode,
  pacingMode,
  draftStatus,
  isCommissioner,
  coaches,
}: DraftLobbyClientProps) {
  const tLobby = useTranslations("draftLobby");
  const locale = useLocale();
  const router = useRouter();

  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const competingCoaches = coaches.filter((c) => c.isPlaying);
  const seatsRemaining = Math.max(0, plannedCoaches - competingCoaches.length);
  const allSeatsFilled = competingCoaches.length >= plannedCoaches;

  const handleRemoveSeat = async (memberId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await removeLobbyCoachAction({ leagueId, memberId });
      if (!res.ok) {
        setError(res.error);
      } else {
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleStartDraft = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await startRandomizedDraftAction({ leagueId });
      if (!res.ok) {
        setError(res.error);
      } else {
        router.push(`/leagues/${leagueId}/draft`);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5" data-testid="draft-lobby-page">
      <section className="flex flex-col justify-between gap-4 rounded-md border border-border bg-card p-5 md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-gold" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-gold">
              {tLobby("eyebrow")} · {humanizeLabel(draftStatus, locale)}
            </span>
          </div>
          <h1 className="mt-1 font-broadcast-heading text-3xl font-bold tracking-wide text-foreground">
            {leagueName} · {tLobby("title")}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {humanizeLabel(draftMode, locale)} ·{" "}
            {humanizeLabel(pacingMode, locale)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            data-testid="lobby-seat-occupancy"
            className="rounded-sm border border-border bg-secondary px-4 py-2 text-right"
          >
            <div className="text-[10px] font-semibold uppercase text-muted-foreground">
              {tLobby("occupancyLabel")}
            </div>
            <div className="font-telemetry text-lg font-bold tabular-nums text-foreground">
              {competingCoaches.length} / {plannedCoaches}
            </div>
          </div>

          {draftStatus === "live" || draftStatus === "paused" ? (
            <Link
              href={`/leagues/${leagueId}/draft`}
              data-testid="enter-live-draft-btn"
              className="inline-flex h-10 items-center gap-2 rounded-sm bg-emerald px-4 text-xs font-semibold text-white"
            >
              <Play className="size-4" aria-hidden="true" />
              {tLobby("goToLiveRoom")}
            </Link>
          ) : (
            isCommissioner && (
              <Button
                type="button"
                data-testid="start-randomized-draft-btn"
                disabled={busy || !allSeatsFilled}
                onClick={handleStartDraft}
                className="h-10 bg-crimson px-4 text-white hover:bg-crimson/90"
              >
                <Shuffle className="size-4" aria-hidden="true" />
                {tLobby("startDraftButton")}
              </Button>
            )
          )}
        </div>
      </section>

      {error && (
        <div
          data-testid="lobby-error-banner"
          className="rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
        >
          {error}
        </div>
      )}

      {/* Joined Seats + Empty Placeholders */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="size-4 text-info" aria-hidden="true" />
            <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
              {tLobby("rosterSeatsTitle")}
            </h2>
          </div>
          <span className="font-telemetry text-xs text-muted-foreground">
            {seatsRemaining > 0
              ? `${seatsRemaining} Open Seat(s) Waiting`
              : "All Seats Ready"}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {competingCoaches.map((c, idx) => (
            <div
              key={c.id}
              data-testid={`lobby-coach-card-${c.id}`}
              className="flex flex-col justify-between rounded-sm border border-border bg-secondary p-3.5"
              style={{
                borderLeftWidth: "3px",
                borderLeftColor: c.primaryColor,
              }}
            >
              <div>
                <div className="flex items-center justify-between text-[11px] font-telemetry text-muted-foreground">
                  <span>Seat #{idx + 1}</span>
                  <span className="inline-flex items-center gap-1 text-emerald">
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                    Ready
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 font-broadcast-heading text-base font-bold text-foreground">
                  {c.role === "commissioner" && (
                    <Crown className="size-3.5 text-gold" aria-hidden="true" />
                  )}
                  <span className="truncate">{c.teamName}</span>
                </div>
                <div className="mt-0.5 font-telemetry text-[11px] text-muted-foreground">
                  {humanizeLabel(c.role, locale)}
                </div>
              </div>

              {isCommissioner &&
                c.role !== "commissioner" &&
                draftStatus === "scheduled" && (
                  <button
                    type="button"
                    data-testid={`remove-lobby-coach-${c.id}`}
                    disabled={busy}
                    onClick={() => handleRemoveSeat(c.id)}
                    className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-crimson hover:underline"
                  >
                    <UserMinus className="size-3" aria-hidden="true" />
                    Reopen Seat
                  </button>
                )}
            </div>
          ))}

          {Array.from({ length: seatsRemaining }).map((_, idx) => (
            <div
              key={`empty-${idx}`}
              data-testid="lobby-empty-seat"
              className="flex flex-col items-center justify-center rounded-sm border border-dashed border-border bg-card p-5 text-center text-xs text-muted-foreground"
            >
              <span>Open Coach Seat</span>
              <span className="mt-1 font-telemetry text-[10px]">
                Waiting for Invite Acceptance
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
