"use client";

import { Activity, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DraftBoardSpecies } from "@/lib/engine/draft-economy";
import { computeRosterSynergy } from "@/lib/engine/roster-synergy";

interface SynergyAnalyzerProps {
  rosterSpecies: readonly DraftBoardSpecies[];
}

export function SynergyAnalyzer({ rosterSpecies }: SynergyAnalyzerProps) {
  const report = computeRosterSynergy(rosterSpecies);

  return (
    <section
      data-testid="synergy-analyzer-panel"
      className="flex flex-col gap-3 rounded-md border border-border bg-card p-4"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="size-4 text-info" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-base font-bold tracking-wide text-foreground">
            Roster Synergy Analyzer
          </h2>
        </div>
        <span
          data-testid="synergy-roster-count"
          className="font-telemetry text-xs font-bold text-foreground"
        >
          {report.rosterSize} DRAFTED
        </span>
      </div>

      {/* Drafted Roster Chips */}
      {rosterSpecies.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="my-drafted-roster">
          {rosterSpecies.map((sp) => (
            <span
              key={sp.speciesId}
              className="rounded-sm border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground"
            >
              {sp.nameEn}{" "}
              <span className="font-telemetry text-gold">{sp.pointCost}p</span>
            </span>
          ))}
        </div>
      )}

      {/* Speed Tier Distribution */}
      <div className="rounded-sm border border-border bg-secondary p-3">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Speed-Tier Distribution
        </div>
        <div className="mt-2 grid grid-cols-4 gap-2 text-center">
          {[
            { label: "TR <=55", val: report.speedTiers.trickRoom },
            { label: "Mid 56-95", val: report.speedTiers.mid },
            { label: "Fast 96-115", val: report.speedTiers.fast },
            { label: "Hyper 116+", val: report.speedTiers.hyper },
          ].map((bucket) => (
            <div
              key={bucket.label}
              className="rounded-sm border border-border bg-card px-1.5 py-1.5"
            >
              <div className="font-telemetry text-sm font-bold text-foreground">
                {bucket.val}
              </div>
              <div className="text-[9px] text-muted-foreground">
                {bucket.label}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Defensive Type Coverage Highlights */}
      <div className="rounded-sm border border-border bg-secondary p-3">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Shield className="size-3" aria-hidden="true" />
            Defensive Coverage Matrix
          </span>
          <span>STAB: {report.offensiveStabTypes.length}/18</span>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-1.5 text-[10px]">
          {report.defensiveMatrix.slice(0, 9).map((entry) => (
            <div
              key={entry.attackType}
              className={cn(
                "flex items-center justify-between rounded-sm border px-1.5 py-1",
                entry.netScore > 0
                  ? "border-emerald/40 bg-emerald/10 text-emerald"
                  : entry.netScore < 0
                    ? "border-crimson/40 bg-crimson/10 text-crimson"
                    : "border-border bg-card text-muted-foreground"
              )}
            >
              <span>{entry.attackType}</span>
              <span className="font-telemetry font-bold">
                {entry.netScore > 0 ? `+${entry.netScore}` : entry.netScore}
              </span>
            </div>
          ))}
        </div>

        {report.uncoveredWeaknesses.length > 0 && (
          <div className="mt-2 text-[11px] text-amber">
            Uncovered Weaknesses: {report.uncoveredWeaknesses.join(", ")}
          </div>
        )}
      </div>
    </section>
  );
}
