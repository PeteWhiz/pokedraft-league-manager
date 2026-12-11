"use client";

import { ArrowRight, Calendar, ShieldAlert, Swords } from "lucide-react";
import { useLocale } from "next-intl";
import { Link } from "@/i18n/navigation";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import { cn } from "@/lib/utils";

export type MatchBroadcastBadge =
  | "SCHEDULED"
  | "OTS_SEALED"
  | "OTS_REVEALED"
  | "DISPUTED"
  | "FINAL";

export interface MatchupCardProps {
  leagueId: string;
  matchId: string;
  roundLabel: string;
  coachAName: string;
  coachBName: string;
  coachAGamesWon: number;
  coachBGamesWon: number;
  bestOf: number;
  scheduledTime: string | null;
  statusBadge: MatchBroadcastBadge;
}

const BADGE_CLASSES: Record<MatchBroadcastBadge, string> = {
  SCHEDULED: "border-border bg-secondary text-muted-foreground",
  OTS_SEALED: "border-amber/40 bg-amber/15 text-amber",
  OTS_REVEALED: "border-info/40 bg-info/15 text-info",
  DISPUTED: "border-crimson/50 bg-crimson/15 text-crimson",
  FINAL: "border-emerald/40 bg-emerald/15 text-emerald",
};

export function MatchupCard({
  leagueId,
  matchId,
  roundLabel,
  coachAName,
  coachBName,
  coachAGamesWon,
  coachBGamesWon,
  bestOf,
  scheduledTime,
  statusBadge,
}: MatchupCardProps) {
  const locale = useLocale();
  return (
    <article
      data-testid={`matchup-card-${matchId}`}
      className="flex flex-col justify-between gap-3 rounded-md border border-border bg-card p-4 transition-colors duration-150 ease-out hover:border-info/50"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
          {roundLabel} · BO{bestOf}
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-telemetry text-[10px] font-bold",
            BADGE_CLASSES[statusBadge]
          )}
        >
          {statusBadge === "DISPUTED" && (
            <ShieldAlert className="size-3" aria-hidden="true" />
          )}
          {humanizeLabel(statusBadge.toLowerCase(), locale)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-sm border border-border bg-secondary px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-foreground">
            {coachAName}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 font-telemetry text-base font-bold text-foreground">
          <span>{coachAGamesWon}</span>
          <Swords className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <span>{coachBGamesWon}</span>
        </div>

        <div className="min-w-0 flex-1 text-right">
          <div className="truncate text-sm font-semibold text-foreground">
            {coachBName}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-telemetry text-[11px] text-muted-foreground">
          <Calendar className="size-3.5" aria-hidden="true" />
          {scheduledTime
            ? `${scheduledTime.slice(0, 16).replace("T", " ")} UTC`
            : "Unscheduled"}
        </span>

        <Link
          href={`/leagues/${leagueId}/matches/${matchId}`}
          data-testid={`open-match-${matchId}`}
          className="inline-flex items-center gap-1 rounded-sm border border-border bg-secondary px-2.5 py-1 text-xs font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background"
        >
          <span>Open Hub</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
