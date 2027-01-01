"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Gavel,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { isShowdownReplayUrl } from "@/lib/engine/match-report";
import {
  resolveDisputeAction,
  transferOrphanedRosterAction,
} from "@/app/[locale]/(desktop)/leagues/[id]/standings/actions";

export interface DisputeConsoleItem {
  id: string;
  matchId: string;
  matchLabel: string;
  coachAMemberId: string;
  coachAName: string;
  coachBMemberId: string | null;
  coachBName: string;
  preservedGamesCount: number;
  openedByName: string;
  reason: string;
  evidenceUrls: string[];
  status: string;
  resolutionNotes: string | null;
  rematchToken: string | null;
}

export interface OrphanTransferMemberOption {
  memberId: string;
  teamName: string;
  role: string;
}

export interface ReplacementCandidateOption {
  userId: string;
  displayName: string;
  username: string;
}

export interface AuditTrailItem {
  id: string;
  action: string;
  justification: string | null;
  createdAt: string;
}

interface DisputeConsoleProps {
  leagueId: string;
  callerMemberId: string | null;
  callerIsCommissioner: boolean;
  disputes: DisputeConsoleItem[];
  activeMembers: OrphanTransferMemberOption[];
  replacementCandidates: ReplacementCandidateOption[];
  auditLogs: AuditTrailItem[];
}

const RULING_PRESETS = [
  {
    value: "emergency_rematch_valve",
    label: "Online Emergency Rematch Valve (Preserve Completed Games)",
  },
  {
    value: "anti_skew_forfeit",
    label: "Anti-Skew Forfeit (Cap +1 Game / +2 KO Diff)",
  },
  {
    value: "double_game_loss",
    label: "Play! Pokémon Double Game Loss (0-0 Loss)",
  },
  {
    value: "game_loss_disconnect",
    label: "Play! Pokémon Game Loss (Disconnect)",
  },
  {
    value: "desync_replay",
    label: "Desync / Lag Replay Order",
  },
  {
    value: "overturn_result",
    label: "Overturn Match Result",
  },
] as const;

export function DisputeConsole({
  leagueId,
  callerMemberId,
  callerIsCommissioner,
  disputes,
  activeMembers,
  replacementCandidates,
  auditLogs,
}: DisputeConsoleProps) {
  const router = useRouter();
  const [selectedRuling, setSelectedRuling] = React.useState<
    Record<string, (typeof RULING_PRESETS)[number]["value"]>
  >({});
  const [justifications, setJustifications] = React.useState<
    Record<string, string>
  >({});
  const [winnerOverride, setWinnerOverride] = React.useState<
    Record<string, string>
  >({});
  const [mintedTokens, setMintedTokens] = React.useState<
    Record<string, { token: string; preserved: number }>
  >({});

  // Orphaned Roster Transfer state
  const [outgoingMemberId, setOutgoingMemberId] = React.useState<string>(
    activeMembers[activeMembers.length - 1]?.memberId ?? ""
  );
  const [replacementUserId, setReplacementUserId] = React.useState<string>(
    replacementCandidates[0]?.userId ?? ""
  );
  const [newTeamName, setNewTeamName] = React.useState("Replacement Squad");
  const [transferReason, setTransferReason] = React.useState("");

  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handleResolve = async (dispute: DisputeConsoleItem) => {
    const rulingType =
      selectedRuling[dispute.id] ?? "emergency_rematch_valve";
    const justification = justifications[dispute.id] ?? "";
    const overrideWinnerMemberId =
      rulingType === "anti_skew_forfeit" ||
      rulingType === "game_loss_disconnect" ||
      rulingType === "overturn_result"
        ? winnerOverride[dispute.id] || dispute.coachAMemberId
        : null;

    setBusy(true);
    setFeedback(null);
    try {
      const res = await resolveDisputeAction({
        leagueId,
        disputeId: dispute.id,
        rulingType,
        justification,
        overrideWinnerMemberId,
      });

      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        if (res.result.rematch_token) {
          setMintedTokens((prev) => ({
            ...prev,
            [dispute.id]: {
              token: res.result.rematch_token!,
              preserved: res.result.preserved_games_count,
            },
          }));
        }
        setFeedback({
          ok: true,
          message: `Dispute resolved via ${res.result.ruling_type}. Match status: ${res.result.match_status}.`,
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outgoingMemberId || !replacementUserId) {
      setFeedback({
        ok: false,
        message: "Select both an outgoing member and a replacement user.",
      });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await transferOrphanedRosterAction({
        leagueId,
        outgoingMemberId,
        replacementUserId,
        newTeamName,
        justification: transferReason,
      });

      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: `Transferred roster to "${res.result.team_name}". Preserved ${res.result.preserved_roster_count} Pokemon and ${res.result.preserved_matches_count} match records.`,
        });
        setTransferReason("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {feedback && (
        <div
          data-testid="governance-feedback"
          className={
            feedback.ok
              ? "flex items-center gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2.5 text-xs text-emerald"
              : "flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2.5 text-xs text-crimson"
          }
        >
          {feedback.ok ? (
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Disputes & Emergency Rematch Valve Console */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gavel className="size-4 text-crimson" aria-hidden="true" />
            <h2 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
              Commissioner Dispute Console &amp; Emergency Rematch Valve
            </h2>
          </div>
          <span className="font-telemetry text-[11px] text-muted-foreground">
            {disputes.length} DISPUTES
          </span>
        </div>

        {disputes.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No disputes logged in this league.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {disputes.map((d) => {
              const isSelfParticipant =
                callerMemberId !== null &&
                (callerMemberId === d.coachAMemberId ||
                  callerMemberId === d.coachBMemberId);
              const ruling =
                selectedRuling[d.id] ?? "emergency_rematch_valve";
              const justif = justifications[d.id] ?? "";
              const tokenInfo =
                mintedTokens[d.id] ??
                (d.rematchToken
                  ? {
                      token: d.rematchToken,
                      preserved: d.preservedGamesCount,
                    }
                  : null);

              return (
                <div
                  key={d.id}
                  data-testid={`dispute-card-${d.id}`}
                  className="rounded-sm border border-border bg-secondary p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-telemetry text-[11px] font-bold uppercase text-gold">
                          {d.matchLabel}
                        </span>
                        <span
                          data-testid={`dispute-status-${d.id}`}
                          className={
                            d.status === "resolved"
                              ? "rounded-sm border border-emerald/40 bg-emerald/15 px-2 py-0.5 font-telemetry text-[10px] font-bold uppercase text-emerald"
                              : "rounded-sm border border-crimson/40 bg-crimson/15 px-2 py-0.5 font-telemetry text-[10px] font-bold uppercase text-crimson"
                          }
                        >
                          {d.status}
                        </span>
                        <span className="rounded-sm border border-border bg-background px-2 py-0.5 font-telemetry text-[10px] text-muted-foreground">
                          {d.preservedGamesCount} COMPLETED GAME(S)
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-foreground">
                        {d.coachAName} vs {d.coachBName}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Opened by {d.openedByName}: {d.reason}
                      </p>
                    </div>
                  </div>

                  {d.evidenceUrls.filter(isShowdownReplayUrl).length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2 text-xs" data-testid={`dispute-evidence-${d.id}`}>
                      <span className="text-muted-foreground">Submitted replay evidence:</span>
                      {d.evidenceUrls.filter(isShowdownReplayUrl).map((url, index) => (
                        <a key={`${url}-${index}`} href={url} target="_blank" rel="noopener noreferrer" className="text-info underline">
                          Replay {index + 1}
                        </a>
                      ))}
                    </div>
                  )}

                  {tokenInfo && (
                    <div
                      data-testid={`rematch-token-${d.id}`}
                      className="mt-3 flex flex-wrap items-center gap-2 rounded-sm border border-gold/40 bg-gold/15 px-3 py-2 font-telemetry text-xs text-gold"
                    >
                      <KeyRound className="size-4 shrink-0" aria-hidden="true" />
                      <span>
                        Emergency Rematch Token:{" "}
                        <strong className="select-all">{tokenInfo.token}</strong>{" "}
                        · Preserved {tokenInfo.preserved} completed game(s)
                      </span>
                    </div>
                  )}

                  {d.resolutionNotes && (
                    <div className="mt-2 rounded-sm border border-border bg-card px-3 py-2 font-telemetry text-[11px] text-muted-foreground">
                      Ruling: {d.resolutionNotes}
                    </div>
                  )}

                  {d.status !== "resolved" && isSelfParticipant && (
                    <div
                      data-testid={`self-recusal-banner-${d.id}`}
                      className="mt-3 flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
                    >
                      <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                      <span>
                        Self-Dispute Recusal Active: you are a participant in
                        this match and cannot issue commissioner rulings. Sign
                        in as an uninvolved Co-Commissioner to adjudicate.
                      </span>
                    </div>
                  )}

                  {d.status !== "resolved" &&
                    callerIsCommissioner &&
                    !isSelfParticipant && (
                      <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          <div>
                            <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
                              Play! Pokémon Ruling / Valve
                            </label>
                            <select
                              data-testid={`dispute-ruling-select-${d.id}`}
                              value={ruling}
                              onChange={(e) =>
                                setSelectedRuling((prev) => ({
                                  ...prev,
                                  [d.id]: e.target
                                    .value as (typeof RULING_PRESETS)[number]["value"],
                                }))
                              }
                              className="mt-1 w-full rounded-sm border border-border bg-background px-2.5 py-2 text-xs text-foreground"
                            >
                              {RULING_PRESETS.map((preset) => (
                                <option key={preset.value} value={preset.value}>
                                  {preset.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          {(ruling === "anti_skew_forfeit" ||
                            ruling === "game_loss_disconnect" ||
                            ruling === "overturn_result") && (
                            <div>
                              <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
                                Awarded Winner
                              </label>
                              <select
                                value={
                                  winnerOverride[d.id] || d.coachAMemberId
                                }
                                onChange={(e) =>
                                  setWinnerOverride((prev) => ({
                                    ...prev,
                                    [d.id]: e.target.value,
                                  }))
                                }
                                className="mt-1 w-full rounded-sm border border-border bg-background px-2.5 py-2 text-xs text-foreground"
                              >
                                <option value={d.coachAMemberId}>
                                  {d.coachAName}
                                </option>
                                {d.coachBMemberId && (
                                  <option value={d.coachBMemberId}>
                                    {d.coachBName}
                                  </option>
                                )}
                              </select>
                            </div>
                          )}
                        </div>

                        <div>
                          <div className="flex items-center justify-between">
                            <label className="font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
                              Immutable Justification (15+ characters required)
                            </label>
                            <span className="font-telemetry text-[11px] tabular-nums text-muted-foreground">
                              {justif.trim().length}/15
                            </span>
                          </div>
                          <textarea
                            rows={2}
                            data-testid={`dispute-justification-${d.id}`}
                            value={justif}
                            onChange={(e) =>
                              setJustifications((prev) => ({
                                ...prev,
                                [d.id]: e.target.value,
                              }))
                            }
                            placeholder="Document exact ruling evidence and Play! Pokémon clause..."
                            className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2 text-xs text-foreground"
                          />
                        </div>

                        <div className="flex justify-end">
                          <Button
                            type="button"
                            size="sm"
                            data-testid={`resolve-dispute-btn-${d.id}`}
                            disabled={busy || justif.trim().length < 15}
                            onClick={() => handleResolve(d)}
                            className="bg-crimson text-white hover:bg-crimson/90"
                          >
                            <RefreshCw className="size-3.5" aria-hidden="true" />
                            Execute Binding Ruling
                          </Button>
                        </div>
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Orphaned Roster Transfer */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="mb-3 flex items-center gap-2">
          <UserCheck className="size-4 text-info" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-lg font-bold tracking-wide text-foreground">
            Orphaned Roster Transfer
          </h2>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Reassign an inactive coach&apos;s league slot to a replacement coach
          without resetting prior legitimate match results or drafted species.
        </p>

        {!callerIsCommissioner ? (
          <p className="text-xs text-muted-foreground">
            Only commissioners may execute orphaned roster transfers.
          </p>
        ) : (
          <form
            onSubmit={handleTransfer}
            data-testid="orphaned-transfer-form"
            className="grid grid-cols-1 gap-3 md:grid-cols-2"
          >
            <div>
              <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
                Outgoing Coach Slot
              </label>
              <select
                value={outgoingMemberId}
                onChange={(e) => setOutgoingMemberId(e.target.value)}
                className="mt-1 w-full rounded-sm border border-border bg-background px-2.5 py-2 text-xs text-foreground"
              >
                {activeMembers.map((m) => (
                  <option key={m.memberId} value={m.memberId}>
                    {m.teamName} ({m.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
                Replacement User Profile
              </label>
              <select
                value={replacementUserId}
                onChange={(e) => setReplacementUserId(e.target.value)}
                className="mt-1 w-full rounded-sm border border-border bg-background px-2.5 py-2 text-xs text-foreground"
              >
                {replacementCandidates.length === 0 ? (
                  <option value="">No unattached profiles available</option>
                ) : (
                  replacementCandidates.map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {c.displayName} (@{c.username})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
                Replacement Team Name
              </label>
              <input
                type="text"
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
                className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2 text-xs text-foreground"
              />
            </div>

            <div>
              <label className="block font-telemetry text-[11px] font-semibold uppercase text-muted-foreground">
                Transfer Audit Justification (15+ chars)
              </label>
              <input
                type="text"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="Coach inactive for 2 rounds; assigning replacement."
                className="mt-1 w-full rounded-sm border border-border bg-background px-3 py-2 text-xs text-foreground"
              />
            </div>

            <div className="flex justify-end md:col-span-2">
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={
                  busy ||
                  !replacementUserId ||
                  transferReason.trim().length < 15
                }
              >
                Transfer Roster Preserving Match History
              </Button>
            </div>
          </form>
        )}
      </section>

      {/* Append-Only Audit Log Trail */}
      <section className="rounded-md border border-border bg-card p-5">
        <h2 className="mb-3 font-broadcast-heading text-lg font-bold tracking-wide text-foreground">
          Append-Only Governance &amp; Ruling Audit Trail
        </h2>
        <div
          data-testid="governance-audit-list"
          className="flex flex-col gap-2"
        >
          {auditLogs.map((log) => (
            <div
              key={log.id}
              className="rounded-sm border border-border bg-secondary px-3 py-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-telemetry font-bold text-gold">
                  {log.action}
                </span>
                <span className="font-telemetry text-[11px] tabular-nums text-muted-foreground">
                  {log.createdAt}
                </span>
              </div>
              {log.justification && (
                <p className="mt-1 text-muted-foreground">
                  {log.justification}
                </p>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
