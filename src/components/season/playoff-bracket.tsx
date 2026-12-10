"use client";

import * as React from "react";
import { GitBranch } from "lucide-react";
import type { PlayoffBracketResult, PlayoffMatchNode } from "@/lib/engine/season-generator";

interface PlayoffBracketProps {
  bracket: PlayoffBracketResult;
  leagueAccent: string;
}

export function PlayoffBracket({ bracket, leagueAccent }: PlayoffBracketProps) {
  if (bracket.nodes.length === 0) {
    return (
      <section className="rounded-md border border-border bg-card p-5 text-xs text-muted-foreground">
        Playoff bracket will populate once at least 2 seeded coaches qualify.
      </section>
    );
  }

  // Group nodes by bracket stage + roundNumber
  const columns = new Map<string, { title: string; nodes: PlayoffMatchNode[] }>();

  for (const node of bracket.nodes) {
    const colKey = `${node.bracket}-R${node.roundNumber}`;
    const existing = columns.get(colKey);
    if (existing) {
      existing.nodes.push(node);
    } else {
      const title =
        node.bracket === "play_in"
          ? "Play-In Gate"
          : node.bracket === "finals"
            ? "Championship"
            : node.bracket === "losers"
              ? `Losers R${node.roundNumber}`
              : `Round ${node.roundNumber}`;
      columns.set(colKey, { title, nodes: [node] });
    }
  }

  return (
    <section
      data-testid="playoff-bracket"
      className="rounded-md border border-border bg-card p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitBranch className="size-4 text-gold" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
            Playoff Elimination Bracket
          </h2>
        </div>
        <span className="font-telemetry text-[11px] text-muted-foreground">
          {bracket.doubleElimination ? "DOUBLE ELIM" : "SINGLE ELIM"}
          {bracket.playInEnabled ? " · PLAY-IN" : ""}
        </span>
      </div>

      <div className="flex gap-5 overflow-x-auto pb-2">
        {[...columns.entries()].map(([key, col]) => (
          <div key={key} className="flex min-w-[230px] flex-col gap-3">
            <div className="border-b border-border pb-1 font-telemetry text-[11px] font-bold uppercase text-muted-foreground">
              {col.title}
            </div>
            <div className="flex flex-1 flex-col justify-around gap-3">
              {col.nodes.map((node) => (
                <div
                  key={node.slotId}
                  data-testid={`bracket-slot-${node.slotId}`}
                  className="rounded-sm border border-border bg-secondary p-2.5 text-xs"
                  /* Approved --league-accent Slot #3: Playoff bracket connector lines */
                  style={{
                    borderLeftWidth: "3px",
                    borderLeftColor: leagueAccent,
                  }}
                >
                  <div className="mb-1.5 flex items-center justify-between font-telemetry text-[10px] text-muted-foreground">
                    <span>{node.label}</span>
                    <span>{node.slotId}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-sm bg-background px-2 py-1">
                    <span className="truncate font-semibold text-foreground">
                      {node.seedA !== null ? `#${node.seedA} ` : ""}
                      {node.coachAName}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between rounded-sm bg-background px-2 py-1">
                    <span className="truncate text-muted-foreground">
                      {node.seedB !== null ? `#${node.seedB} ` : ""}
                      {node.coachBName}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
