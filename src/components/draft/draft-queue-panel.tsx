"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  GripVertical,
  Lock,
  Trash2,
} from "lucide-react";
import type { DraftBoardSpecies } from "@/lib/engine/draft-economy";

export interface SnipeAlertBannerData {
  id: string;
  speciesName: string;
  pickedByTeam: string;
  pickNumber: number;
}

interface DraftQueuePanelProps {
  queuedSpecies: readonly DraftBoardSpecies[];
  snipeAlert: SnipeAlertBannerData | null;
  savingQueue: boolean;
  onMoveItem: (index: number, direction: -1 | 1) => void;
  onReorderDrag: (fromIndex: number, toIndex: number) => void;
  onRemoveItem: (speciesId: string) => void;
  onDismissSnipe: () => void;
}

export function DraftQueuePanel({
  queuedSpecies,
  snipeAlert,
  savingQueue,
  onMoveItem,
  onReorderDrag,
  onRemoveItem,
  onDismissSnipe,
}: DraftQueuePanelProps) {
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);

  return (
    <section
      data-testid="draft-queue-panel"
      className="flex flex-col gap-3 rounded-md border border-border bg-card p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-emerald" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-base font-bold tracking-wide text-foreground">
            Private Priority Queue
          </h2>
        </div>
        <span className="rounded-sm border border-emerald/40 bg-emerald/15 px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-emerald">
          {savingQueue ? "SYNCING..." : "RLS SEALED"}
        </span>
      </div>

      {snipeAlert && (
        <div
          role="alert"
          data-testid="snipe-alert-banner"
          className="flex items-start justify-between gap-2 rounded-sm border border-crimson bg-crimson/15 px-3 py-2 text-xs text-crimson"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-bold uppercase tracking-wide">
                Snipe Alert · Pick #{snipeAlert.pickNumber}
              </div>
              <div className="text-[11px] text-foreground">
                <strong>{snipeAlert.pickedByTeam}</strong> drafted your queued
                target <strong>{snipeAlert.speciesName}</strong>.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissSnipe}
            className="rounded-sm border border-crimson/40 px-1.5 py-0.5 text-[10px] font-semibold text-crimson hover:bg-crimson/20"
          >
            Dismiss
          </button>
        </div>
      )}

      {queuedSpecies.length === 0 ? (
        <div
          data-testid="empty-queue-message"
          className="rounded-sm border border-border bg-secondary px-3 py-4 text-center text-xs text-muted-foreground"
        >
          Your private auto-pick queue is empty. Click &ldquo;Queue&rdquo; on any
          species to rank targets.
        </div>
      ) : (
        <ol className="flex flex-col gap-1.5" data-testid="draft-queue-list">
          {queuedSpecies.map((sp, idx) => (
            <li
              key={sp.speciesId}
              draggable
              onDragStart={() => setDragIndex(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIndex !== null && dragIndex !== idx) {
                  onReorderDrag(dragIndex, idx);
                }
                setDragIndex(null);
              }}
              data-testid={`queue-item-${sp.slug}`}
              className="flex items-center justify-between gap-2 rounded-sm border border-border bg-secondary px-2.5 py-2 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <GripVertical
                  className="size-3.5 shrink-0 cursor-grab text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="font-telemetry font-bold text-gold">
                  #{idx + 1}
                </span>
                <span className="truncate font-medium text-foreground">
                  {sp.nameEn}
                </span>
                <span className="font-telemetry text-[11px] text-muted-foreground">
                  {sp.pointCost}p
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => onMoveItem(idx, -1)}
                  aria-label={`Move ${sp.nameEn} up`}
                  className="inline-flex size-6 items-center justify-center rounded-sm border border-border bg-card text-foreground hover:bg-background disabled:opacity-40"
                >
                  <ArrowUp className="size-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={idx === queuedSpecies.length - 1}
                  onClick={() => onMoveItem(idx, 1)}
                  aria-label={`Move ${sp.nameEn} down`}
                  className="inline-flex size-6 items-center justify-center rounded-sm border border-border bg-card text-foreground hover:bg-background disabled:opacity-40"
                >
                  <ArrowDown className="size-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveItem(sp.speciesId)}
                  aria-label={`Remove ${sp.nameEn}`}
                  className="inline-flex size-6 items-center justify-center rounded-sm border border-crimson/40 bg-crimson/10 text-crimson hover:bg-crimson/20"
                >
                  <Trash2 className="size-3" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
