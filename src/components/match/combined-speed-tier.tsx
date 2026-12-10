"use client";

import * as React from "react";
import { ArrowDownUp, Gauge } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CombinedSpeedTierReport } from "@/lib/engine/team-sheet-validator";

interface CombinedSpeedTierProps {
  report: CombinedSpeedTierReport;
}

export function CombinedSpeedTier({ report }: CombinedSpeedTierProps) {
  const [trickRoomMode, setTrickRoomMode] = React.useState(false);

  const rows = trickRoomMode ? report.trickRoomOrder : report.normalOrder;

  return (
    <section
      data-testid="combined-speed-tier"
      className="flex flex-col gap-3 rounded-md border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gauge className="size-4 text-info" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-lg font-bold tracking-wide text-foreground">
            Combined Head-to-Head Speed Tier Ladder
          </h2>
        </div>

        <button
          type="button"
          data-testid="toggle-trick-room-sort"
          onClick={() => setTrickRoomMode((v) => !v)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-sm border px-3 text-xs font-semibold transition-colors duration-150 ease-out",
            trickRoomMode
              ? "border-gold bg-gold/20 text-gold"
              : "border-border bg-secondary text-foreground hover:bg-background"
          )}
        >
          <ArrowDownUp className="size-3.5" aria-hidden="true" />
          {trickRoomMode ? "Trick Room (Slowest First)" : "Standard (Fastest First)"}
        </button>
      </div>

      <div className="overflow-x-auto rounded-sm border border-border">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-secondary text-[11px] uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">Coach</th>
              <th className="px-3 py-2">Pokémon</th>
              <th className="px-2 py-2">Base</th>
              <th className="px-2 py-2">Actual (L50)</th>
              <th className="px-2 py-2">+Spe Max</th>
              <th className="px-2 py-2">Scarf (1.5x)</th>
              <th className="px-2 py-2">Tailwind (2x)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {rows.map((entry, idx) => (
              <tr
                key={`${entry.side}-${entry.speciesName}-${idx}`}
                data-testid="speed-tier-row"
              >
                <td className="px-3 py-2 font-telemetry text-muted-foreground">
                  {idx + 1}
                </td>
                <td className="px-3 py-2">
                  <span
                    className={cn(
                      "rounded-sm border px-1.5 py-0.5 font-telemetry text-[10px] font-bold",
                      entry.side === "A"
                        ? "border-crimson/40 bg-crimson/15 text-crimson"
                        : "border-info/40 bg-info/15 text-info"
                    )}
                  >
                    {entry.coachLabel}
                  </span>
                </td>
                <td className="px-3 py-2 font-semibold text-foreground">
                  {entry.speciesName}
                  {entry.item && (
                    <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                      @ {entry.item}
                    </span>
                  )}
                </td>
                <td className="px-2 py-2 font-telemetry text-muted-foreground">
                  {entry.baseSpeed}
                </td>
                <td className="px-2 py-2 font-telemetry font-bold text-gold">
                  {entry.actualSpeed}
                  {entry.speedNatureModifier !== "0"
                    ? entry.speedNatureModifier
                    : ""}
                </td>
                <td className="px-2 py-2 font-telemetry text-muted-foreground">
                  {entry.maxPlusSpeSpeed}
                </td>
                <td className="px-2 py-2 font-telemetry text-foreground">
                  {entry.choiceScarfSpeed}
                </td>
                <td className="px-2 py-2 font-telemetry text-emerald">
                  {entry.tailwindSpeed}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
