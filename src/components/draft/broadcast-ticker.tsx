"use client";

import * as React from "react";
import { Clock, Radio, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import type { DraftPickSlot } from "@/lib/engine/draft-ordering";

export interface DraftFeedPick {
  pickId: string;
  pickNumber: number;
  roundNumber: number;
  speciesId: string;
  speciesName: string;
  memberId: string;
  teamName: string;
  costPaid: number;
  isAutoPick: boolean;
}

interface BroadcastTickerProps {
  leagueName: string;
  status: string;
  currentPickNumber: number;
  totalPicks: number;
  onClockMemberId: string | null;
  onClockTeamName: string;
  isCallerTurn: boolean;
  turnExpiresAtIso: string | null;
  upcomingSlots: readonly DraftPickSlot[];
  memberNameById: ReadonlyMap<string, string>;
  recentPicks: readonly DraftFeedPick[];
  isOddCoachCount: boolean;
  coachCount: number;
  initialServerNowMs: number;
}

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function BroadcastTicker({
  leagueName,
  status,
  currentPickNumber,
  totalPicks,
  onClockTeamName,
  isCallerTurn,
  turnExpiresAtIso,
  upcomingSlots,
  memberNameById,
  recentPicks,
  isOddCoachCount,
  coachCount,
  initialServerNowMs,
}: BroadcastTickerProps) {
  const [nowMs, setNowMs] = React.useState<number>(initialServerNowMs);

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, []);

  const remainingSeconds = turnExpiresAtIso
    ? Math.max(0, Math.ceil((Date.parse(turnExpiresAtIso) - nowMs) / 1000))
    : 0;

  const isUnder15s = status === "live" && turnExpiresAtIso !== null && remainingSeconds < 15;
  const currentRound = Math.floor((currentPickNumber - 1) / Math.max(1, coachCount)) + 1;

  return (
    <section
      data-testid="draft-broadcast-ticker"
      className="flex flex-col gap-3 rounded-md border border-border bg-card p-4"
    >
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 font-telemetry text-[11px] font-bold text-white",
              status === "live" ? "bg-crimson" : "bg-emerald"
            )}
          >
            <Radio className="size-3" aria-hidden="true" />
            {humanizeLabel(status)}
          </span>

          <h1 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
            {leagueName} · Draft War Room
          </h1>

          {isOddCoachCount && (
            <span className="rounded-sm border border-amber/40 bg-amber/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-amber">
              {coachCount} COACHES · ODD BYE PARITY
            </span>
          )}
        </div>

        {/* Active Clock & On-the-Clock Coach */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 rounded-sm border border-border bg-secondary px-3 py-1.5">
            <span className="text-[11px] font-semibold uppercase text-muted-foreground">
              Pick
            </span>
            <span
              data-testid="ticker-pick-counter"
              className="font-telemetry text-sm font-bold text-foreground"
            >
              R{currentRound} · #{currentPickNumber}/{totalPicks}
            </span>
          </div>

          <div
            data-testid="on-clock-badge"
            className={cn(
              "flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs font-semibold",
              isCallerTurn
                ? "border-emerald/50 bg-emerald/15 text-emerald"
                : "border-info/40 bg-info/15 text-info"
            )}
          >
            <Zap className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {status === "completed"
                ? "Draft Complete"
                : isCallerTurn
                  ? `YOUR TURN · ${onClockTeamName}`
                  : `ON CLOCK: ${onClockTeamName}`}
            </span>
          </div>

          <div
            data-testid="draft-countdown-clock"
            className={cn(
              "flex items-center gap-1.5 rounded-sm border px-3 py-1.5 font-telemetry text-sm font-bold",
              isUnder15s
                ? "border-crimson bg-crimson text-white"
                : "border-border bg-secondary text-foreground"
            )}
          >
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{formatClock(remainingSeconds)}</span>
          </div>
        </div>
      </div>

      {/* Upcoming Picks & Recent Feed */}
      <div className="grid grid-cols-1 gap-2 border-t border-border pt-2.5 lg:grid-cols-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <span className="shrink-0 text-[11px] font-semibold uppercase text-muted-foreground">
            Up Next:
          </span>
          {upcomingSlots.slice(0, 6).map((slot, idx) => (
            <span
              key={slot.pickNumber}
              className={cn(
                "shrink-0 rounded-sm border px-2 py-0.5 font-telemetry text-[11px]",
                idx === 0
                  ? "border-gold/50 bg-gold/15 font-bold text-gold"
                  : "border-border bg-secondary text-muted-foreground"
              )}
            >
              #{slot.pickNumber} {memberNameById.get(slot.memberId) ?? "Coach"}
            </span>
          ))}
        </div>

        <div
          data-testid="recent-picks-feed"
          className="flex items-center gap-1.5 overflow-x-auto lg:justify-end"
        >
          <span className="shrink-0 text-[11px] font-semibold uppercase text-muted-foreground">
            Recent:
          </span>
          {recentPicks.length === 0 ? (
            <span className="text-xs text-muted-foreground">
              No picks recorded yet.
            </span>
          ) : (
            recentPicks.slice(0, 5).map((pick) => (
              <span
                key={pick.pickId}
                className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border bg-secondary px-2 py-0.5 font-telemetry text-[11px] text-foreground"
              >
                <span className="text-gold">#{pick.pickNumber}</span>
                <span>{pick.speciesName}</span>
                {pick.isAutoPick && (
                  <span className="rounded-sm bg-amber/20 px-1 text-[9px] font-bold text-amber">
                    AUTO
                  </span>
                )}
              </span>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
