"use client";

import * as React from "react";
import { AlertTriangle, ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  inspectDisputedSheetAction,
  type InspectedSheetRecord,
} from "@/app/[locale]/(desktop)/leagues/[id]/matches/actions";

interface DisputeInspectionModalProps {
  disputeId: string;
  disputeReason: string;
  canInspect: boolean;
}

export function DisputeInspectionModal({
  disputeId,
  disputeReason,
  canInspect,
}: DisputeInspectionModalProps) {
  const [open, setOpen] = React.useState(false);
  const [justification, setJustification] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<{
    sheets: InspectedSheetRecord[];
    auditLogId: string;
  } | null>(null);

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await inspectDisputedSheetAction({
        disputeId,
        justification,
      });
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      setResult({
        sheets: res.sheets,
        auditLogId: res.auditLogId,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-md border border-crimson/50 bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-4 text-crimson" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
            Active Match Dispute
          </h2>
        </div>

        {canInspect && (
          <Button
            type="button"
            variant="destructive"
            data-testid="open-dispute-inspect-btn"
            onClick={() => setOpen(true)}
          >
            Inspect Disputed Team Sheets
          </Button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">{disputeReason}</p>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="dispute-inspection-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="flex w-full max-w-xl flex-col gap-4 rounded-md border border-border bg-card p-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="size-4 text-crimson" aria-hidden="true" />
                <h3 className="font-broadcast-heading text-lg font-bold text-foreground">
                  Audited Dispute Inspection (SECURITY DEFINER)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close inspection modal"
                className="inline-flex size-7 items-center justify-center rounded-sm border border-border bg-secondary text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-sm border border-gold/40 bg-gold/15 px-3 py-2 text-xs text-gold">
              Warning: Calling <code>inspect_disputed_sheet()</code> atomically
              writes an immutable record to <code>league_audit_logs</code>{" "}
              visible to all league coaches. Self-dispute recusal is enforced.
            </div>

            <form onSubmit={handleInspect} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium">
                <span className="text-muted-foreground">
                  Mandatory Justification (15+ characters)
                </span>
                <textarea
                  rows={3}
                  data-testid="dispute-justification-input"
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  placeholder="Enter specific governance reason for inspecting sealed sheets..."
                  className="rounded-sm border border-border bg-secondary p-2.5 text-xs text-foreground outline-none focus:border-info"
                />
              </label>

              {errorMsg && (
                <div
                  role="alert"
                  data-testid="dispute-inspect-error"
                  className="flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
                >
                  <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOpen(false)}
                >
                  Close
                </Button>
                <Button
                  type="submit"
                  data-testid="submit-dispute-inspect-btn"
                  disabled={submitting}
                  className="bg-crimson text-white hover:bg-crimson/90"
                >
                  {submitting ? "Auditing..." : "Inspect & Record Audit"}
                </Button>
              </div>
            </form>

            {result && (
              <div
                data-testid="dispute-inspect-result"
                className="flex flex-col gap-2 border-t border-border pt-3"
              >
                <div className="font-telemetry text-[11px] font-bold text-emerald">
                  AUDIT LOG ID: {result.auditLogId}
                </div>
                {result.sheets.map((s) => (
                  <pre
                    key={s.sheet_id}
                    className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-sm border border-border bg-secondary p-2.5 font-telemetry text-xs text-foreground"
                  >
                    {s.raw_pokepaste}
                  </pre>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
