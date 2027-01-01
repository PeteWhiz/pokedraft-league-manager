"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { submitAndLockTeamSheetAction } from "@/app/[locale]/(desktop)/leagues/[id]/matches/actions";
import {
  formatOpenTeamSheet,
  validateTeamSheet,
  type ParsedPokemonSet,
  type TeamSheetValidationOptions,
} from "@/lib/engine/team-sheet-validator";

export interface TeamSheetViewRecord {
  id: string;
  memberId: string;
  rawPokepaste: string;
  parsedTeam: ParsedPokemonSet[];
  isValid: boolean;
  lockedAt: string | null;
  isRevealed: boolean;
}

interface OtsRevealGateProps {
  leagueId: string;
  matchId: string;
  callerMemberId: string | null;
  isParticipant: boolean;
  coachAName: string;
  coachBName: string;
  validationOptions: TeamSheetValidationOptions | null;
  callerSheet: TeamSheetViewRecord | null;
  opponentSheet: TeamSheetViewRecord | null;
  isRevealedGateActive: boolean;
}

export function OtsRevealGate({
  leagueId,
  matchId,
  isParticipant,
  coachAName,
  coachBName,
  validationOptions,
  callerSheet,
  opponentSheet,
  isRevealedGateActive,
}: OtsRevealGateProps) {
  const [pokepaste, setPokepaste] = React.useState<string>(
    callerSheet?.rawPokepaste ?? ""
  );
  const [submitting, setSubmitting] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [lockSuccess, setLockSuccess] = React.useState<{
    lockedAt: string;
    isRevealed: boolean;
  } | null>(null);

  const isCallerLocked = Boolean(callerSheet?.lockedAt || lockSuccess);

  const liveCheck = React.useMemo(() => {
    if (!pokepaste.trim() || !validationOptions) {
      return null;
    }
    return validateTeamSheet(pokepaste, validationOptions);
  }, [pokepaste, validationOptions]);

  const handleLockSheet = async () => {
    if (!liveCheck?.valid || !validationOptions || !isParticipant) return;
    setServerError(null);
    setSubmitting(true);
    try {
      const result = await submitAndLockTeamSheetAction({
        leagueId,
        matchId,
        rawPokepaste: pokepaste,
      });

      if (!result.ok) {
        setServerError(result.errors?.map((error) => error.message).join(" · ") || result.error);
        return;
      }

      setLockSuccess({
        lockedAt: result.lockedAt,
        isRevealed: result.isRevealed,
      });
      window.location.reload();
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Failed locking Open Team Sheet."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      data-testid="ots-reveal-gate"
      className="flex flex-col gap-4 rounded-md border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-info" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-lg font-bold tracking-wide text-foreground">
            Mandatory Open Team Sheet (OTS) Gate
          </h2>
        </div>

        {isRevealedGateActive ? (
          <span
            data-testid="ots-revealed-banner"
            className="inline-flex items-center gap-1.5 rounded-sm border border-emerald/40 bg-emerald/15 px-2.5 py-0.5 font-telemetry text-[11px] font-bold text-emerald"
          >
            <Eye className="size-3.5" aria-hidden="true" />
            SIMULTANEOUS OTS REVEALED
          </span>
        ) : (
          <span
            data-testid="ots-sealed-banner"
            className="inline-flex items-center gap-1.5 rounded-sm border border-amber/40 bg-amber/15 px-2.5 py-0.5 font-telemetry text-[11px] font-bold text-amber"
          >
            <EyeOff className="size-3.5" aria-hidden="true" />
            SEALED UNTIL DUAL LOCK OR MATCH START
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left Pane: Caller OTS Submission / Locked Sheet */}
        <div className="flex flex-col gap-3 rounded-md border border-border bg-secondary p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">
              {isParticipant ? "Your Open Team Sheet" : `${coachAName} Sheet`}
            </span>
            {isCallerLocked ? (
              <span
                data-testid="caller-ots-locked-badge"
                className="inline-flex items-center gap-1 rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-gold"
              >
                <Lock className="size-3" aria-hidden="true" />
                LOCKED
              </span>
            ) : (
              <span className="rounded-sm border border-border bg-card px-2 py-0.5 font-telemetry text-[10px] text-muted-foreground">
                DRAFT / UNLOCKED
              </span>
            )}
          </div>

          {isParticipant && !isCallerLocked ? (
            <>
              <textarea
                data-testid="ots-pokepaste-input"
                rows={12}
                value={pokepaste}
                onChange={(e) => setPokepaste(e.target.value)}
                placeholder={`Paste your ${validationOptions?.expectedSquadSize ?? 6}-Pokémon Showdown / Pokepaste export here...`}
                maxLength={20_000}
                className="w-full rounded-sm border border-border bg-card p-3 font-telemetry text-xs leading-relaxed text-foreground outline-none focus:border-info"
              />

              {!validationOptions && (
                <div role="alert" className="rounded-sm border border-crimson/40 bg-crimson/15 p-3 text-xs text-crimson">
                  Unable to load your roster and regulation. Reload to retry before locking.
                </div>
              )}

              {liveCheck && !liveCheck.valid && (
                <div
                  data-testid="ots-validation-errors"
                  className="flex flex-col gap-1 rounded-sm border border-crimson/40 bg-crimson/15 p-2.5 text-xs text-crimson"
                >
                  {liveCheck.errors.map((err, idx) => (
                    <div key={`${err.code}-${idx}`} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>{err.message}</span>
                    </div>
                  ))}
                </div>
              )}

              {liveCheck?.valid && (
                <div
                  data-testid="ots-validation-pass"
                  className="flex items-center gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2 text-xs text-emerald"
                >
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    {liveCheck.parsedSets.length}-Pokémon team passes the available checks
                    for {validationOptions?.regulationName ?? "this league"}.
                    Final validation runs when you lock.
                  </span>
                </div>
              )}

              {liveCheck && liveCheck.notices.length > 0 && (
                <div
                  data-testid="ots-verification-notices"
                  className="flex flex-col gap-1 rounded-sm border border-amber/40 bg-amber/15 p-2.5 text-xs text-amber"
                >
                  <strong>Catalog checks not available:</strong>
                  {liveCheck.notices.map((notice, idx) => (
                    <span key={`${notice.code}-${idx}`}>{notice.message}</span>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                The catalog is not a complete learnset database; verify move,
                item and game-specific legality in the game or Showdown as
                well. Locking a team in this league still reveals the full
                pasted set (including stat spreads and natures) when the
                existing reveal gate opens.
              </p>

              {liveCheck?.valid && (
                <OpenSheetExport sets={liveCheck.parsedSets} label="Your stat-free OTS preview" />
              )}

              {serverError && (
                <div
                  role="alert"
                  data-testid="ots-server-error"
                  className="rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
                >
                  {serverError}
                </div>
              )}

              <Button
                type="button"
                data-testid="lock-ots-button"
                disabled={submitting || !validationOptions || !liveCheck?.valid}
                onClick={handleLockSheet}
                className="bg-crimson text-white hover:bg-crimson/90"
              >
                <Lock className="size-4" aria-hidden="true" />
                {submitting ? "Sealing OTS..." : "Lock Open Team Sheet"}
              </Button>
            </>
          ) : (
            <>
              <pre
                data-testid="caller-ots-display"
                className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-sm border border-border bg-card p-3 font-telemetry text-xs text-foreground"
              >
                {callerSheet?.rawPokepaste ?? "No sheet submitted yet."}
              </pre>
              {callerSheet?.isValid && (
                <OpenSheetExport sets={callerSheet.parsedTeam} label="Stat-free OTS" />
              )}
            </>
          )}
        </div>

        {/* Right Pane: Opponent OTS (Strictly Blind Until Simultaneous Reveal) */}
        <div className="flex flex-col gap-3 rounded-md border border-border bg-secondary p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">
              {isParticipant ? "Opponent Open Team Sheet" : `${coachBName} Sheet`}
            </span>
            {isRevealedGateActive ? (
              <span className="rounded-sm border border-emerald/40 bg-emerald/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-emerald">
                REVEALED
              </span>
            ) : (
              <span className="rounded-sm border border-amber/40 bg-amber/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-amber">
                BLINDED
              </span>
            )}
          </div>

          {isRevealedGateActive && opponentSheet ? (
            <>
              <pre
                data-testid="ots-opponent-revealed"
                className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-sm border border-border bg-card p-3 font-telemetry text-xs text-foreground"
              >
                {opponentSheet.rawPokepaste}
              </pre>
              {opponentSheet.isValid && (
                <OpenSheetExport sets={opponentSheet.parsedTeam} label="Opponent stat-free OTS" />
              )}
            </>
          ) : (
            <div
              data-testid="ots-opponent-sealed"
              className="flex flex-1 flex-col items-center justify-center gap-2 rounded-sm border border-border bg-card p-6 text-center"
            >
              <EyeOff className="size-6 text-amber" aria-hidden="true" />
              <div className="text-xs font-semibold text-foreground">
                Opponent Sheet Cryptographically Sealed
              </div>
              <p className="max-w-xs text-[11px] text-muted-foreground">
                PostgreSQL RLS withholds all opponent Pokepaste data (including
                from Playing Commissioners) until both coaches lock or match
                start arrives.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}


function OpenSheetExport({ sets, label }: { sets: ParsedPokemonSet[]; label: string }) {
  const [status, setStatus] = React.useState("");
  const text = formatOpenTeamSheet(sets);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("OTS copied.");
    } catch {
      setStatus("Clipboard unavailable. Download the OTS instead.");
    }
  };
  const download = () => {
    const href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = href;
    link.download = "open-team-sheet.txt";
    link.click();
    // Defer revocation so the browser can consume the download URL.
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  return (
    <details className="rounded-sm border border-border bg-card p-3">
      <summary className="cursor-pointer text-xs font-semibold">{label}</summary>
      <p className="mt-2 text-xs text-muted-foreground">
        Export species, items, abilities and moves only, plus enabled battle mechanics.
        Private stats, natures and nicknames are not included in this export.
      </p>
      <pre data-testid="ots-stat-free-preview" className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-xs">{text}</pre>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={copy}>
          <Copy className="size-3.5" aria-hidden="true" /> Copy OTS
        </Button>
        <Button type="button" variant="outline" onClick={download}>
          <Download className="size-3.5" aria-hidden="true" /> Download OTS
        </Button>
      </div>
      <span role="status" className="text-xs text-muted-foreground">{status}</span>
    </details>
  );
}
