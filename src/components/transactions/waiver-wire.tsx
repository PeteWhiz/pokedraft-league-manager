"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { CheckCircle2, Coins, EyeOff, PlusCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import {
  processLeagueWaiversAction,
  submitWaiverClaimAction,
} from "@/app/[locale]/(desktop)/leagues/[id]/trades/actions";

export interface FreeAgentOption {
  speciesId: string;
  nameEn: string;
  pointCost: number;
  tierLabel: string | null;
}

export interface WaiverClaimItem {
  id: string;
  memberId: string;
  memberName: string;
  addSpeciesName: string;
  faabBid: number;
  priorityRank: number;
  status: string;
}

interface WaiverWireProps {
  leagueId: string;
  waiverSystem: string;
  callerMemberId: string | null;
  callerFabRemaining: number;
  callerIsCommissioner: boolean;
  freeAgents: FreeAgentOption[];
  callerRosterDrops: Array<{ rosterId: string; nameEn: string }>;
  claims: WaiverClaimItem[];
  waiverPriorityOrder?: Array<{
    memberId: string;
    teamName: string;
    rank: number;
  }>;
}

export function WaiverWire({
  leagueId,
  waiverSystem,
  callerMemberId,
  callerFabRemaining,
  callerIsCommissioner,
  freeAgents,
  callerRosterDrops,
  claims,
  waiverPriorityOrder = [],
}: WaiverWireProps) {
  const locale = useLocale();
  const router = useRouter();
  const [addSpeciesId, setAddSpeciesId] = React.useState<string>(
    freeAgents[0]?.speciesId ?? ""
  );
  const [dropRosterId, setDropRosterId] = React.useState<string>("");
  const [faabBid, setFaabBid] = React.useState<number>(10);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addSpeciesId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await submitWaiverClaimAction({
        leagueId,
        addSpeciesId,
        dropRosterId: dropRosterId || null,
        faabBid: waiverSystem === "fab" ? faabBid : 0,
        priorityRank: 1,
      });
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: `Submitted blind waiver claim (${res.claim.faab_bid} FAB).`,
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleProcessWaivers = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await processLeagueWaiversAction(leagueId);
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: `Processed waivers: ${res.result.approved_count} approved, ${res.result.rejected_count} rejected.`,
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      data-testid="waiver-wire-panel"
      className="rounded-md border border-border bg-card p-5"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Coins className="size-4 text-gold" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
            Waiver Wire · {humanizeLabel(waiverSystem, locale)}
          </h2>
        </div>

        <div className="flex items-center gap-3">
          {callerMemberId && (
            <span className="rounded-sm border border-gold/40 bg-gold/15 px-2.5 py-1 font-telemetry text-xs font-bold tabular-nums text-gold">
              FAB REMAINING: {callerFabRemaining}
            </span>
          )}
          {callerIsCommissioner && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="process-waivers-btn"
              disabled={busy}
              onClick={handleProcessWaivers}
            >
              Process Pending Waivers
            </Button>
          )}
        </div>
      </div>

      {waiverPriorityOrder.length > 0 && (
        <div
          data-testid="waiver-priority-order"
          className="mb-4 rounded-sm border border-border bg-secondary px-3 py-2 text-xs"
        >
          <span className="font-telemetry text-[11px] font-bold uppercase text-muted-foreground">
            Inverse Standings Priority (Worst to Best):{" "}
          </span>
          <span className="text-foreground">
            {waiverPriorityOrder
              .map((entry) => `${entry.rank}. ${entry.teamName}`)
              .join(" → ")}
          </span>
        </div>
      )}

      {feedback && (
        <div className="mb-3 flex items-center gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2 text-xs text-emerald">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          <span>{feedback.message}</span>
        </div>
      )}

      {callerMemberId && (
        <form
          onSubmit={handleSubmitClaim}
          className="grid grid-cols-1 gap-3 rounded-sm border border-border bg-secondary p-3.5 md:grid-cols-4"
        >
          <div>
            <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
              Free Agent Target
            </label>
            <select
              value={addSpeciesId}
              onChange={(e) => setAddSpeciesId(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            >
              {freeAgents.map((fa) => (
                <option key={fa.speciesId} value={fa.speciesId}>
                  {fa.nameEn} ({fa.pointCost}p)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
              Optional Drop Slot
            </label>
            <select
              value={dropRosterId}
              onChange={(e) => setDropRosterId(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            >
              <option value="">No Drop (Open Slot)</option>
              {callerRosterDrops.map((r) => (
                <option key={r.rosterId} value={r.rosterId}>
                  Drop {r.nameEn}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
              Blind FAB Bid
            </label>
            <input
              type="number"
              min={0}
              max={callerFabRemaining}
              value={faabBid}
              onChange={(e) => setFaabBid(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-sm border border-border bg-background px-2.5 py-1.5 font-telemetry tabular-nums text-xs text-foreground"
            />
          </div>

          <div className="flex items-end">
            <Button
              type="submit"
              size="sm"
              disabled={busy || !addSpeciesId}
              className="w-full bg-crimson text-white hover:bg-crimson/90"
            >
              <PlusCircle className="size-3.5" aria-hidden="true" />
              Submit Blind Claim
            </Button>
          </div>
        </form>
      )}

      <div className="mt-4 flex flex-col gap-2">
        <div className="flex items-center gap-1.5 font-telemetry text-[11px] text-muted-foreground">
          <EyeOff className="size-3" aria-hidden="true" />
          <span>
            Pending claims are isolated to the submitting coach until batch
            processing executes.
          </span>
        </div>
        {claims.map((c) => (
          <div
            key={c.id}
            className="flex items-center justify-between rounded-sm border border-border bg-secondary px-3 py-2 text-xs"
          >
            <div>
              <span className="font-semibold text-foreground">
                {c.memberName}
              </span>{" "}
              <span className="text-muted-foreground">claimed</span>{" "}
              <span className="font-semibold text-gold">{c.addSpeciesName}</span>
            </div>
            <div className="flex items-center gap-2 font-telemetry text-[11px]">
              <span className="tabular-nums text-muted-foreground">
                {c.faabBid} FAB
              </span>
              <span className="rounded-sm border border-border bg-card px-2 py-0.5 font-bold text-foreground">
                {humanizeLabel(c.status, locale)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
