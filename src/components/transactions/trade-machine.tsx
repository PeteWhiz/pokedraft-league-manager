"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { ArrowLeftRight, CheckCircle2, EyeOff, Scale, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import {
  evaluateTradeFairness,
  type TradeAssetInput,
} from "@/lib/analytics/trade-fairness";
import {
  proposeTradeAction,
  respondTradeAction,
} from "@/app/[locale]/(desktop)/leagues/[id]/trades/actions";

export interface RosterTradeOption extends TradeAssetInput {
  rosterId: string;
  memberId: string;
}

export interface LeagueCoachOption {
  memberId: string;
  teamName: string;
}

export interface VisibleTradeRecord {
  id: string;
  proposerMemberId: string;
  proposerName: string;
  recipientMemberId: string;
  recipientName: string;
  status: string;
  fairnessScore: number | null;
  proposerNotes: string | null;
  items: Array<{
    fromMemberId: string;
    toMemberId: string;
    speciesName: string;
  }>;
}

interface TradeMachineProps {
  leagueId: string;
  callerMemberId: string | null;
  callerIsCommissioner: boolean;
  coaches: LeagueCoachOption[];
  rosterOptions: RosterTradeOption[];
  trades: VisibleTradeRecord[];
}

export function TradeMachine({
  leagueId,
  callerMemberId,
  callerIsCommissioner,
  coaches,
  rosterOptions,
  trades,
}: TradeMachineProps) {
  const locale = useLocale();
  const router = useRouter();
  const partnerOptions = coaches.filter((c) => c.memberId !== callerMemberId);
  const [partnerId, setPartnerId] = React.useState<string>(
    partnerOptions[0]?.memberId ?? ""
  );
  const [selectedOutIds, setSelectedOutIds] = React.useState<string[]>([]);
  const [selectedInIds, setSelectedInIds] = React.useState<string[]>([]);
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const callerRoster = rosterOptions.filter(
    (r) => r.memberId === callerMemberId
  );
  const partnerRoster = rosterOptions.filter((r) => r.memberId === partnerId);

  const proposerGives = callerRoster.filter((r) =>
    selectedOutIds.includes(r.rosterId)
  );
  const recipientGives = partnerRoster.filter((r) =>
    selectedInIds.includes(r.rosterId)
  );

  const hasCompleteTrade = proposerGives.length > 0 && recipientGives.length > 0;
  const liveFairness = React.useMemo(
    () =>
      evaluateTradeFairness({
        proposerRoster: callerRoster,
        recipientRoster: partnerRoster,
        proposerGives,
        recipientGives,
      }),
    [callerRoster, partnerRoster, proposerGives, recipientGives]
  );

  const toggleOut = (rosterId: string) => {
    setSelectedOutIds((prev) =>
      prev.includes(rosterId)
        ? prev.filter((id) => id !== rosterId)
        : [...prev, rosterId]
    );
  };

  const toggleIn = (rosterId: string) => {
    setSelectedInIds((prev) =>
      prev.includes(rosterId)
        ? prev.filter((id) => id !== rosterId)
        : [...prev, rosterId]
    );
  };

  const handleSubmit = async (submitImmediately: boolean) => {
    if (!partnerId || selectedOutIds.length === 0 || selectedInIds.length === 0) {
      setFeedback({
        ok: false,
        message: "Select at least 1 Pokémon from each side before submitting.",
      });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await proposeTradeAction({
        leagueId,
        recipientMemberId: partnerId,
        proposerRosterIds: selectedOutIds,
        recipientRosterIds: selectedInIds,
        notes,
        submitImmediately,
      });

      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message:
            res.status === "draft"
              ? `Saved private draft trade (Advisory fairness ${res.fairness.fairnessIndex}/100). Hidden from other coaches & Playing Commissioners.`
              : `Proposed trade (Advisory fairness ${res.fairness.fairnessIndex}/100) sent to partner.`,
        });
        setSelectedOutIds([]);
        setSelectedInIds([]);
        setNotes("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (
    tradeId: string,
    decision: "submit" | "cancel" | "accept" | "reject" | "veto" | "complete"
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await respondTradeAction({ leagueId, tradeId, decision });
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: `Trade action "${decision}" executed cleanly.`,
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-md border border-border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="size-4 text-crimson" aria-hidden="true" />
            <h2 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
              Trade Machine &amp; Advisory Fairness Index
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-secondary px-2 py-0.5 font-telemetry text-[11px] text-muted-foreground">
            <EyeOff className="size-3" aria-hidden="true" />
            Draft trades strictly blind to opponents &amp; commissioners
          </span>
        </div>

        {feedback && (
          <div
            data-testid="trade-feedback"
            className={
              feedback.ok
                ? "mb-4 flex items-center gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2 text-xs text-emerald"
                : "mb-4 flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
            }
          >
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            <span>{feedback.message}</span>
          </div>
        )}

        {callerMemberId === null ? (
          <p className="text-xs text-muted-foreground">
            Switch to an active league coach via the Staging QA Harness to build
            or respond to trades.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {/* Partner Selector */}
            <div className="flex flex-wrap items-center gap-3">
              <label className="font-telemetry text-xs font-semibold uppercase text-muted-foreground">
                Trade Partner
              </label>
              <select
                data-testid="trade-partner-select"
                value={partnerId}
                onChange={(e) => {
                  setPartnerId(e.target.value);
                  setSelectedInIds([]);
                }}
                className="rounded-sm border border-border bg-background px-3 py-1.5 text-xs text-foreground"
              >
                {partnerOptions.map((c) => (
                  <option key={c.memberId} value={c.memberId}>
                    {c.teamName}
                  </option>
                ))}
              </select>
            </div>

            {/* Dual Roster Asset Grids + Live Fairness Telemetry */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Outgoing Roster */}
              <div className="rounded-sm border border-border bg-secondary p-3">
                <h3 className="mb-2 font-telemetry text-[11px] font-bold uppercase text-muted-foreground">
                  You Send ({proposerGives.length})
                </h3>
                <div className="flex flex-col gap-1.5">
                  {callerRoster.map((mon) => {
                    const checked = selectedOutIds.includes(mon.rosterId);
                    return (
                      <label
                        key={mon.rosterId}
                        data-testid={`trade-out-${mon.speciesId}`}
                        className={
                          checked
                            ? "flex cursor-pointer items-center justify-between rounded-sm border border-crimson bg-crimson/15 px-2.5 py-2 text-xs"
                            : "flex cursor-pointer items-center justify-between rounded-sm border border-border bg-card px-2.5 py-2 text-xs transition-colors duration-150 ease-out hover:bg-background"
                        }
                      >
                        <span className="flex items-center gap-2 font-semibold text-foreground">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleOut(mon.rosterId)}
                          />
                          {mon.nameEn}
                        </span>
                        <span className="font-telemetry tabular-nums text-[11px] text-gold">
                          {mon.pointCost}p · {mon.catalogDataAvailable === false ? "?" : mon.baseStats.spe}Spe
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Incoming Roster */}
              <div className="rounded-sm border border-border bg-secondary p-3">
                <h3 className="mb-2 font-telemetry text-[11px] font-bold uppercase text-muted-foreground">
                  You Receive ({recipientGives.length})
                </h3>
                <div className="flex flex-col gap-1.5">
                  {partnerRoster.map((mon) => {
                    const checked = selectedInIds.includes(mon.rosterId);
                    return (
                      <label
                        key={mon.rosterId}
                        data-testid={`trade-in-${mon.speciesId}`}
                        className={
                          checked
                            ? "flex cursor-pointer items-center justify-between rounded-sm border border-emerald bg-emerald/15 px-2.5 py-2 text-xs"
                            : "flex cursor-pointer items-center justify-between rounded-sm border border-border bg-card px-2.5 py-2 text-xs transition-colors duration-150 ease-out hover:bg-background"
                        }
                      >
                        <span className="flex items-center gap-2 font-semibold text-foreground">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleIn(mon.rosterId)}
                          />
                          {mon.nameEn}
                        </span>
                        <span className="font-telemetry tabular-nums text-[11px] text-gold">
                          {mon.pointCost}p · {mon.catalogDataAvailable === false ? "?" : mon.baseStats.spe}Spe
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Live Decoupled Trade Fairness Gauge */}
              <div
                data-testid="trade-fairness-gauge"
                className="flex flex-col justify-between rounded-sm border border-border bg-secondary p-3.5"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-telemetry text-[11px] font-bold uppercase text-muted-foreground">
                      <Scale className="size-3.5 text-gold" aria-hidden="true" />
                      Advisory Fairness Index
                    </span>
                    <span
                      data-testid="trade-fairness-score"
                      className={
                        liveFairness.verdict === "balanced"
                          ? "font-telemetry text-xl font-bold tabular-nums text-emerald"
                          : liveFairness.verdict === "skewed"
                            ? "font-telemetry text-xl font-bold tabular-nums text-amber"
                            : "font-telemetry text-xl font-bold tabular-nums text-crimson"
                      }
                    >
                      {hasCompleteTrade ? `${liveFairness.fairnessIndex}/100` : "—"}
                    </span>
                  </div>

                  <div className="mt-2 h-2 w-full overflow-hidden rounded-sm bg-background">
                    <div
                      className={
                        liveFairness.verdict === "balanced"
                          ? "h-full bg-emerald"
                          : liveFairness.verdict === "skewed"
                            ? "h-full bg-amber"
                            : "h-full bg-crimson"
                      }
                      style={{ width: `${liveFairness.fairnessIndex}%` }}
                    />
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-2 font-telemetry text-[11px]">
                    <div className="rounded-sm border border-border bg-card p-2">
                      <dt className="text-[10px] text-muted-foreground">
                        Estimated Value Delta
                      </dt>
                      <dd className="font-bold tabular-nums text-foreground">
                        {!hasCompleteTrade
                          ? "—"
                          : liveFairness.breakdown.pointValueDelta >= 0
                            ? `+${liveFairness.breakdown.pointValueDelta}`
                            : liveFairness.breakdown.pointValueDelta}
                      </dd>
                    </div>
                    <div className="rounded-sm border border-border bg-card p-2">
                      <dt className="text-[10px] text-muted-foreground">
                        Base Speed Shift
                      </dt>
                      <dd className="font-bold tabular-nums text-foreground">
                        {liveFairness.breakdown.proposerVgc === null
                          ? "N/A"
                          : liveFairness.breakdown.proposerAvgSpeedShift >= 0
                            ? `+${liveFairness.breakdown.proposerAvgSpeedShift}`
                            : liveFairness.breakdown.proposerAvgSpeedShift}
                      </dd>
                    </div>
                  </dl>

                  {([
                    ["Your roster", liveFairness.breakdown.proposerVgc],
                    ["Partner roster", liveFairness.breakdown.recipientVgc],
                  ] as const).map(([side, change]) => change && (
                    change.lostRoles.length > 0 || change.gainedRoles.length > 0 ||
                    change.lostPairModes.length > 0 || change.gainedPairModes.length > 0
                  ) && (
                    <dl key={side} className="mt-2 rounded-sm border border-border bg-card p-2 text-[11px]">
                      <dt className="font-semibold text-foreground">{side}: potential VGC options</dt>
                      {[...change.lostRoles, ...change.lostPairModes].length > 0 && (
                        <dd className="text-amber">Lost: {[...change.lostRoles, ...change.lostPairModes].join(", ")}</dd>
                      )}
                      {[...change.gainedRoles, ...change.gainedPairModes].length > 0 && (
                        <dd className="text-emerald">Gained: {[...change.gainedRoles, ...change.gainedPairModes].join(", ")}</dd>
                      )}
                    </dl>
                  ))}

                  <details className="mt-2 text-[11px] text-muted-foreground">
                    <summary className="cursor-pointer font-medium">How this advisory score works</summary>
                    <ul className="mt-1 list-disc space-y-1 pl-4">
                      {liveFairness.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}
                    </ul>
                  </details>

                  {liveFairness.warnings.length > 0 && (
                    <ul className="mt-2 flex flex-col gap-1 text-[11px] text-amber">
                      {liveFairness.warnings.map((w, idx) => (
                        <li key={idx} className="flex items-start gap-1">
                          <ShieldAlert
                            className="mt-0.5 size-3 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{w}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="mt-3 flex flex-col gap-2">
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional trade rationale..."
                    className="w-full rounded-sm border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="save-draft-trade-btn"
                      disabled={
                        busy ||
                        selectedOutIds.length === 0 ||
                        selectedInIds.length === 0
                      }
                      onClick={() => handleSubmit(false)}
                    >
                      Save Private Draft
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      data-testid="propose-trade-btn"
                      disabled={
                        busy ||
                        selectedOutIds.length === 0 ||
                        selectedInIds.length === 0
                      }
                      onClick={() => handleSubmit(true)}
                      className="bg-crimson text-white hover:bg-crimson/90"
                    >
                      Propose Trade
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Visible Trades Table */}
      <section className="rounded-md border border-border bg-card p-5">
        <h3 className="mb-3 font-broadcast-heading text-lg font-bold tracking-wide text-foreground">
          Active &amp; Completed Trades
        </h3>
        {trades.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No visible trades for your coach view yet.
          </p>
        ) : (
          <div data-testid="trades-list" className="flex flex-col gap-2.5">
            {trades.map((t) => {
              const isProposer = callerMemberId === t.proposerMemberId;
              const isRecipient = callerMemberId === t.recipientMemberId;
              return (
                <div
                  key={t.id}
                  data-testid={`trade-card-${t.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border bg-secondary px-3.5 py-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        data-testid={`trade-status-${t.id}`}
                        className={
                          t.status === "completed"
                            ? "rounded-sm border border-emerald/40 bg-emerald/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-emerald"
                            : t.status === "draft"
                              ? "rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-info"
                              : "rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-gold"
                        }
                      >
                        {humanizeLabel(t.status, locale)}
                      </span>
                      <span className="font-semibold text-foreground">
                        {t.proposerName} ↔ {t.recipientName}
                      </span>
                      {t.fairnessScore !== null && (
                        <span className="font-telemetry tabular-nums text-[11px] text-muted-foreground">
                          Advisory fairness {t.fairnessScore}/100
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-telemetry text-[11px] text-muted-foreground">
                      {t.items.map((item, idx) => (
                        <span key={idx} className="mr-3">
                          {item.speciesName} (
                          {item.fromMemberId === t.proposerMemberId
                            ? `to ${t.recipientName}`
                            : `to ${t.proposerName}`}
                          )
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isProposer && t.status === "draft" && (
                      <Button
                        type="button"
                        size="sm"
                        data-testid={`submit-draft-trade-btn-${t.id}`}
                        disabled={busy}
                        onClick={() => handleDecision(t.id, "submit")}
                        className="bg-crimson text-white hover:bg-crimson/90"
                      >
                        Submit Draft
                      </Button>
                    )}
                    {isProposer &&
                      (t.status === "draft" || t.status === "proposed") && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleDecision(t.id, "cancel")}
                        >
                          Cancel
                        </Button>
                      )}
                    {isRecipient && t.status === "proposed" && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          data-testid={`accept-trade-btn-${t.id}`}
                          disabled={busy}
                          onClick={() => handleDecision(t.id, "accept")}
                          className="bg-emerald text-white hover:bg-emerald/90"
                        >
                          Accept &amp; Execute
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleDecision(t.id, "reject")}
                        >
                          Reject
                        </Button>
                      </>
                    )}
                    {callerIsCommissioner && t.status === "accepted" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => handleDecision(t.id, "veto")}
                      >
                        Veto
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
