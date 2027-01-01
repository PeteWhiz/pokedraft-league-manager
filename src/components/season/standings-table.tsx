"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldAlert,
  Swords,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import { isShowdownReplayUrl, validateMatchReport } from "@/lib/engine/match-report";
import type { StandingsRow } from "@/lib/engine/tiebreakers";
import {
  confirmMatchResultAction,
  disputeMatchResultAction,
  overrideMatchResultAction,
  reportMatchResultAction,
} from "@/app/[locale]/(desktop)/leagues/[id]/standings/actions";

export interface MatchReportCardItem {
  id: string;
  roundLabel: string;
  coachAMemberId: string;
  coachAName: string;
  coachBMemberId: string | null;
  coachBName: string;
  bestOf: number;
  status: string;
  coachAGamesWon: number;
  coachBGamesWon: number;
  coachAKoDiff: number;
  coachAConfirmedAt: string | null;
  coachBConfirmedAt: string | null;
  resultRevision: string;
  games: {
    gameNumber: number;
    winnerMemberId: string | null;
    coachAKos: number;
    coachBKos: number;
    coachAIndirectKos: number;
    coachBIndirectKos: number;
    replayUrl: string | null;
  }[];

}

interface StandingsTableProps {
  leagueId: string;
  standings: StandingsRow[];
  indirectKoEnabled: boolean;
  callerMemberId: string | null;
  isCommissioner?: boolean;
  matches: MatchReportCardItem[];
}

interface DraftGameRow {
  game_number: number;
  winner_side: "A" | "B";
  coach_a_kos: number;
  coach_b_kos: number;
  coach_a_indirect_kos: number;
  coach_b_indirect_kos: number;
  replay_url: string;
}


export function StandingsTable({
  leagueId,
  standings,
  indirectKoEnabled,
  callerMemberId,
  isCommissioner = false,
  matches,
}: StandingsTableProps) {
  const locale = useLocale();
  const router = useRouter();
  const [expandedMemberId, setExpandedMemberId] = React.useState<string | null>(
    null
  );
  const [reportingMatchId, setReportingMatchId] = React.useState<string | null>(
    null
  );
  const [overridingMatchId, setOverridingMatchId] = React.useState<string | null>(
    null
  );
  const [overrideScorePreset, setOverrideScorePreset] = React.useState<
    "2-0" | "2-1" | "0-2" | "1-2"
  >("2-0");
  const [overrideJustification, setOverrideJustification] = React.useState("");
  const [disputingMatchId, setDisputingMatchId] = React.useState<string | null>(null);
  const [disputeReason, setDisputeReason] = React.useState("");
  const [disputeReplayUrl, setDisputeReplayUrl] = React.useState("");
  const [draftGames, setDraftGames] =
    React.useState<DraftGameRow[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const visibleMatches = isCommissioner
    ? matches
    : matches.filter(
        (m) =>
          callerMemberId !== null &&
          (m.coachAMemberId === callerMemberId ||
            m.coachBMemberId === callerMemberId)
      );

  const handleReportSubmit = async (match: MatchReportCardItem) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const payloadGames = draftGames.map((g) => ({
        game_number: g.game_number,
        winner_member_id:
          g.winner_side === "A" ? match.coachAMemberId : match.coachBMemberId,
        coach_a_kos: g.coach_a_kos,
        coach_b_kos: g.coach_b_kos,
        coach_a_indirect_kos: g.coach_a_indirect_kos,
        coach_b_indirect_kos: g.coach_b_indirect_kos,
        replay_url: g.replay_url.trim() || undefined,
      }));
      const validationError = validateMatchReport(payloadGames, match.bestOf, match.coachAMemberId, match.coachBMemberId);
      if (validationError) {
        setFeedback({ ok: false, message: validationError });
        return;
      }
      const res = await reportMatchResultAction({
        leagueId,
        matchId: match.id,
        games: payloadGames,
      });
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: `Reported ${res.result.coach_a_games_won}-${res.result.coach_b_games_won} (KO Diff ${
            res.result.coach_a_ko_diff >= 0
              ? `+${res.result.coach_a_ko_diff}`
              : res.result.coach_a_ko_diff
          }). Awaiting opponent confirmation.`,
        });
        setReportingMatchId(null);
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async (match: MatchReportCardItem) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await confirmMatchResultAction({ leagueId, matchId: match.id, resultRevision: match.resultRevision });
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: `Match confirmed (${res.result.coach_a_games_won}-${res.result.coach_b_games_won}) and standings updated.`,
        });
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispute = async (match: MatchReportCardItem) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await disputeMatchResultAction({
        leagueId, matchId: match.id, resultRevision: match.resultRevision,
        reason: disputeReason, replayUrl: disputeReplayUrl.trim() || undefined,
      });
      if (!res.ok) setFeedback({ ok: false, message: res.error });
      else {
        setFeedback({ ok: true, message: "Dispute opened. The report is frozen for commissioner review." });
        setDisputingMatchId(null);
        setDisputeReason("");
        setDisputeReplayUrl("");
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOverrideSubmit = async (match: MatchReportCardItem) => {
    const [gamesAStr, gamesBStr] = overrideScorePreset.split("-");
    const gamesA = Number(gamesAStr);
    const gamesB = Number(gamesBStr);
    const winnerMemberId =
      gamesA > gamesB ? match.coachAMemberId : match.coachBMemberId;
    if (!winnerMemberId) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await overrideMatchResultAction({
        leagueId,
        matchId: match.id,
        winnerMemberId,
        gamesA,
        gamesB,
        justification: overrideJustification,
      });
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error });
      } else {
        setFeedback({
          ok: true,
          message: `Commissioner override applied (${gamesA}-${gamesB}) and logged to audit trail.`,
        });
        setOverridingMatchId(null);
        setOverrideJustification("");
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const applyScorePreset = (bestOf: number, gamesA: number, gamesB: number) => {
    const clinch = Math.floor(bestOf / 2) + 1;
    const winner = gamesA === clinch ? "A" : "B";
    const loser = winner === "A" ? "B" : "A";
    const winners: ("A" | "B")[] = [
      ...Array<"A" | "B">(Math.min(gamesA, gamesB)).fill(loser),
      ...Array<"A" | "B">(clinch).fill(winner),
    ];
    setDraftGames(winners.map((side, index) => ({
      game_number: index + 1,
      winner_side: side,
      coach_a_kos: 0, coach_b_kos: 0,
      coach_a_indirect_kos: 0, coach_b_indirect_kos: 0, replay_url: "",
    })));
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Live Standings Broadcast Table */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="size-4 text-gold" aria-hidden="true" />
            <h2 className="font-broadcast-heading text-xl font-bold tracking-wide text-foreground">
              Cascading Standings &amp; Tiebreaker Telemetry
            </h2>
          </div>
          <div className="flex items-center gap-2 font-telemetry text-[11px] text-muted-foreground">
            <span className="rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-bold text-gold">
              z = Bye · y = Div · x = Clinched
            </span>
            <span className="rounded-sm border border-border bg-secondary px-2 py-0.5">
              Indirect KOs: {indirectKoEnabled ? "ON" : "OFF"}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto rounded-sm border border-border">
          <table
            data-testid="standings-table"
            className="w-full border-collapse text-left text-xs"
          >
            <thead>
              <tr className="border-b border-border bg-secondary font-telemetry text-[11px] uppercase text-muted-foreground">
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Coach / Team</th>
                <th className="px-3 py-2 text-right">W-L-T</th>
                <th className="px-3 py-2 text-right">Pts</th>
                <th className="px-3 py-2 text-right">G-Diff</th>
                <th className="px-3 py-2 text-right">OWP</th>
                <th className="px-3 py-2 text-right">OOWP</th>
                <th className="px-3 py-2 text-right">KO Diff</th>
                <th className="px-3 py-2 text-right">Tiebreak</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((row) => {
                const isExpanded = expandedMemberId === row.memberId;
                return (
                  <React.Fragment key={row.memberId}>
                    <tr
                      data-testid={`standings-row-${row.memberId}`}
                      className="border-b border-border bg-card transition-colors duration-150 ease-out hover:bg-secondary/60"
                    >
                      <td className="px-3 py-2.5 font-telemetry font-bold tabular-nums text-foreground">
                        {row.rank}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">
                            {row.teamName}
                          </span>
                          {row.clinchBadge && (
                            <span
                              data-testid={`clinch-badge-${row.memberId}`}
                              className={
                                row.clinchBadge === "e"
                                  ? "rounded-sm border border-border bg-secondary px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-muted-foreground"
                                  : "rounded-sm border border-gold/40 bg-gold/15 px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-gold"
                              }
                            >
                              {row.clinchBadge}
                            </span>
                          )}
                          {row.needsPlayIn && (
                            <span className="rounded-sm border border-crimson/40 bg-crimson/15 px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-crimson">
                              PI
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-telemetry tabular-nums text-foreground">
                        {row.wins}-{row.losses}-{row.ties}
                        {row.byes > 0 ? ` (${row.byes}B)` : ""}
                      </td>
                      <td
                        data-testid={`standings-pts-${row.memberId}`}
                        className="px-3 py-2.5 text-right font-telemetry font-bold tabular-nums text-gold"
                      >
                        {row.matchPoints}
                      </td>
                      <td className="px-3 py-2.5 text-right font-telemetry tabular-nums text-foreground">
                        {row.gameDiff >= 0
                          ? `+${row.gameDiff}`
                          : row.gameDiff}
                      </td>
                      <td className="px-3 py-2.5 text-right font-telemetry tabular-nums text-muted-foreground">
                        {(row.owp * 100).toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-telemetry tabular-nums text-muted-foreground">
                        {(row.oowp * 100).toFixed(1)}%
                      </td>
                      <td
                        data-testid={`standings-kodiff-${row.memberId}`}
                        className="px-3 py-2.5 text-right font-telemetry font-semibold tabular-nums text-foreground"
                      >
                        {row.effectiveKoDiff >= 0
                          ? `+${row.effectiveKoDiff}`
                          : row.effectiveKoDiff}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMemberId(
                              isExpanded ? null : row.memberId
                            )
                          }
                          aria-label={`Tiebreaker details for ${row.teamName}`}
                          className="inline-flex items-center gap-1 rounded-sm border border-border bg-secondary px-2 py-1 font-telemetry text-[10px] text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground"
                        >
                          <Info className="size-3" aria-hidden="true" />
                          {isExpanded ? (
                            <ChevronUp className="size-3" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="size-3" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="border-b border-border bg-secondary/40">
                        <td
                          colSpan={9}
                          className="px-4 py-2.5 font-telemetry text-[11px] text-muted-foreground"
                        >
                          <div className="flex flex-wrap items-center gap-4">
                            <span>
                              Direct KOs: {row.directKosFor}-
                              {row.directKosAgainst}
                            </span>
                            <span>
                              Indirect KOs (Burn/Poison/Hazards/Weather):{" "}
                              {row.indirectKosFor}-{row.indirectKosAgainst}
                            </span>
                            <span>
                              Non-Bye Win%:{" "}
                              {(row.winPctExcludingByes * 100).toFixed(1)}% (
                              {row.nonByeMatchesPlayed} played)
                            </span>
                          </div>
                          {row.tiebreakerLog.length > 0 && (
                            <ul className="mt-1 list-inside list-disc text-foreground">
                              {row.tiebreakerLog.map((entry, idx) => (
                                <li key={idx}>{entry}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Coach Match Score Reporting & Opponent Confirmation */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Swords className="size-4 text-crimson" aria-hidden="true" />
            <h2 className="font-broadcast-heading text-lg font-bold tracking-wide text-foreground">
              Match Result Reporting &amp; Indirect KO Entry
            </h2>
          </div>
          <span className="font-telemetry text-[11px] text-muted-foreground">
            {visibleMatches.length} MATCHES
          </span>
        </div>

        <p className="mb-3 text-[11px] text-muted-foreground">
          Standings Tiebreakers: Match Record → Game Differential → Head-to-Head → Strength of Schedule (OWP)
        </p>

        {feedback && (
          <div
            data-testid="match-report-feedback"
            className={
              feedback.ok
                ? "mb-3 flex items-center gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2 text-xs text-emerald"
                : "mb-3 flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
            }
          >
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            <span>{feedback.message}</span>
          </div>
        )}

        {visibleMatches.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Sign in as a match participant (or commissioner) to report, confirm, or override Best-of-3 match results.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {visibleMatches.map((m) => {
              const isParticipant =
                callerMemberId !== null &&
                (callerMemberId === m.coachAMemberId ||
                  callerMemberId === m.coachBMemberId);
              const callerIsA = callerMemberId === m.coachAMemberId;
              const callerConfirmed = callerIsA
                ? m.coachAConfirmedAt !== null
                : m.coachBConfirmedAt !== null;
              const canConfirm =
                isParticipant &&
                m.status === "awaiting_confirmation" &&
                !callerConfirmed;
              const canDispute = isParticipant && m.status === "awaiting_confirmation";
              const canReport = isParticipant && ["scheduled", "ready", "in_progress"].includes(m.status);
              const canOverride =
                isCommissioner &&
                !isParticipant &&
                m.coachBMemberId !== null &&
                !["completed", "bye", "disputed", "forfeit"].includes(m.status);
              const isOpen = reportingMatchId === m.id;
              const isOverrideOpen = overridingMatchId === m.id;

              return (
                <div
                  key={m.id}
                  data-testid={`match-report-card-${m.id}`}
                  className="rounded-sm border border-border bg-secondary p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-telemetry text-[11px] font-bold uppercase text-info">
                          {m.roundLabel} · BO{m.bestOf}
                        </span>
                        <span
                          data-testid={`match-status-pill-${m.id}`}
                          className={
                            m.status === "completed"
                              ? "rounded-sm border border-emerald/40 bg-emerald/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-emerald"
                              : m.status === "awaiting_confirmation"
                                ? "rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-gold"
                                : m.status === "disputed"
                                  ? "rounded-sm border border-crimson/40 bg-crimson/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-crimson"
                                  : "rounded-sm border border-border bg-background px-2 py-0.5 font-telemetry text-[10px] font-bold text-muted-foreground"
                          }
                        >
                          {humanizeLabel(m.status, locale)}
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-semibold text-foreground">
                        {m.coachAName}{" "}
                        <span className="font-telemetry tabular-nums text-gold">
                          {m.coachAGamesWon} - {m.coachBGamesWon}
                        </span>{" "}
                        {m.coachBName}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canConfirm && (
                        <Button
                          type="button"
                          size="sm"
                          data-testid={`confirm-match-btn-${m.id}`}
                          disabled={submitting}
                          onClick={() => handleConfirm(m)}
                          className="bg-emerald text-white hover:bg-emerald/90"
                        >
                          Confirm Match Result
                        </Button>
                      )}
                      {canDispute && (
                        <Button type="button" size="sm" variant="outline"
                          data-testid={`toggle-dispute-btn-${m.id}`}
                          disabled={submitting}
                          onClick={() => {
                            setDisputingMatchId(disputingMatchId === m.id ? null : m.id);
                            setDisputeReason("");
                            setDisputeReplayUrl("");
                          }}>
                          Dispute Result
                        </Button>
                      )}
                      {canReport && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid={`toggle-report-btn-${m.id}`}
                            onClick={() => {
                              setReportingMatchId(isOpen ? null : m.id);
                              if (!isOpen) setDraftGames([]);
                            }}
                          >
                            {isOpen ? "Close Entry" : "Report Games"}
                          </Button>
                        )}
                      {canOverride && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid={`toggle-override-btn-${m.id}`}
                          onClick={() =>
                            setOverridingMatchId(isOverrideOpen ? null : m.id)
                          }
                        >
                          <ShieldAlert className="size-3.5 text-amber" aria-hidden="true" />
                          {isOverrideOpen ? "Close Override" : "Commissioner Override"}
                        </Button>
                      )}
                    </div>
                  </div>

                  {m.games.length > 0 && (
                    <div className="mt-3 flex flex-col gap-1.5" data-testid={`reported-games-${m.id}`}>
                      <p className="text-xs font-semibold">Reported game details (review before confirming)</p>
                      {m.games.map((game) => (
                        <div key={game.gameNumber} className="flex flex-wrap items-center gap-2 text-xs">
                          <span>Game {game.gameNumber}: {game.winnerMemberId === m.coachAMemberId ? m.coachAName : game.winnerMemberId === m.coachBMemberId ? m.coachBName : "No winner"} · KOs {game.coachAKos}-{game.coachBKos}{indirectKoEnabled ? ` (+${game.coachAIndirectKos}/+${game.coachBIndirectKos} indirect)` : ""}</span>
                          {game.replayUrl && isShowdownReplayUrl(game.replayUrl) ? (
                            <a href={game.replayUrl} target="_blank" rel="noopener noreferrer" className="text-info underline" data-testid={`reported-replay-${m.id}-${game.gameNumber}`}>Open replay</a>
                          ) : <span className="text-muted-foreground">No valid replay link</span>}
                        </div>
                      ))}
                      {m.status === "awaiting_confirmation" && (
                        <p className="text-[11px] text-muted-foreground">
                          Replay links are submitted evidence, not independently verified. The series is not finalized until both coaches agree.
                        </p>
                      )}
                    </div>
                  )}

                  {disputingMatchId === m.id && canDispute && (
                    <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
                      <label className="text-xs">Describe the disagreement
                        <textarea value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)} maxLength={1000}
                          data-testid={`dispute-reason-${m.id}`} className="block w-full rounded-sm border border-border bg-background p-2" />
                      </label>
                      <label className="text-xs">Additional Showdown replay (optional)
                        <input type="url" value={disputeReplayUrl} onChange={(e) => setDisputeReplayUrl(e.target.value)}
                          maxLength={400} className="block w-full rounded-sm border border-border bg-background p-2" />
                      </label>
                      <p className="text-[11px] text-muted-foreground">The reported games and replay links will be preserved for league governance. Evidence is visible to league members.</p>
                      <Button type="button" size="sm" disabled={submitting || disputeReason.trim().length < 10 || (disputeReplayUrl.trim() !== "" && !isShowdownReplayUrl(disputeReplayUrl.trim()))}
                        data-testid={`submit-dispute-btn-${m.id}`} onClick={() => handleDispute(m)}>
                        Submit dispute
                      </Button>
                    </div>
                  )}

                  {isOverrideOpen && canOverride && (
                    <div
                      data-testid={`override-form-${m.id}`}
                      className="mt-3 flex flex-col gap-2.5 border-t border-border pt-3"
                    >
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-muted-foreground">
                            Best-of-3 Final Score
                          </label>
                          <select
                            value={overrideScorePreset}
                            onChange={(e) =>
                              setOverrideScorePreset(
                                e.target.value as "2-0" | "2-1" | "0-2" | "1-2"
                              )
                            }
                            data-testid={`override-score-select-${m.id}`}
                            className="mt-1 w-full rounded-sm border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                          >
                            <option value="2-0">2-0 ({m.coachAName})</option>
                            <option value="2-1">2-1 ({m.coachAName})</option>
                            <option value="0-2">0-2 ({m.coachBName})</option>
                            <option value="1-2">1-2 ({m.coachBName})</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-muted-foreground">
                            Audit Justification (Min 15 chars)
                          </label>
                          <input
                            type="text"
                            value={overrideJustification}
                            onChange={(e) => setOverrideJustification(e.target.value)}
                            data-testid={`override-justification-${m.id}`}
                            placeholder="Explain official ruling or confirmation resolution..."
                            className="mt-1 w-full rounded-sm border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          size="sm"
                          data-testid={`submit-override-btn-${m.id}`}
                          disabled={
                            submitting || overrideJustification.trim().length < 15
                          }
                          onClick={() => handleOverrideSubmit(m)}
                          className="bg-crimson text-white hover:bg-crimson/90"
                        >
                          Apply Override
                        </Button>
                      </div>
                    </div>
                  )}

                  {isOpen && canReport && (
                    <div
                      data-testid={`report-form-${m.id}`}
                      className="mt-3 flex flex-col gap-2.5 border-t border-border pt-3"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold text-muted-foreground">
                          Quick BO{m.bestOf} Presets:
                        </span>
                        {Array.from({ length: Math.floor(m.bestOf / 2) + 1 }, (_, i) => i).flatMap((loserWins) => {
                          const wins = Math.floor(m.bestOf / 2) + 1;
                          return [{ a: wins, b: loserWins }, { a: loserWins, b: wins }];
                        }).map(({ a, b }) => { const preset = `${a}-${b}`; return (
                          <button
                            key={preset}
                            type="button"
                            data-testid={`score-preset-${m.id}-${preset}`}
                            onClick={() => applyScorePreset(m.bestOf, a, b)}
                            className="rounded-sm border border-border bg-card px-2 py-0.5 font-telemetry font-semibold text-foreground hover:bg-background"
                          >
                            {preset}
                          </button>
                        ); })}
                      </div>
                      {draftGames.length === 0 && <p className="text-xs text-muted-foreground">Choose the actual final score first, then enter the game order, KOs and optional replay links.</p>}
                      {draftGames.map((game, idx) => (
                        <div
                          key={game.game_number}
                          className="grid grid-cols-2 gap-2 rounded-sm border border-border bg-card p-2.5 text-xs md:grid-cols-6"
                        >
                          <div className="font-telemetry font-bold text-foreground">
                            Game {game.game_number}
                          </div>
                          <div>
                            <label className="block text-[10px] text-muted-foreground">
                              Winner
                            </label>
                            <select
                              value={game.winner_side}
                              data-testid={`game-${game.game_number}-winner`}
                              onChange={(e) => {
                                const next = [...draftGames];
                                next[idx] = {
                                  ...next[idx],
                                  winner_side: e.target.value as "A" | "B",
                                };
                                setDraftGames(next);
                              }}
                              className="w-full rounded-sm border border-border bg-background px-2 py-1 text-xs text-foreground"
                            >
                              <option value="A">{m.coachAName}</option>
                              <option value="B">{m.coachBName}</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-muted-foreground">
                              Direct KOs (A)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={6}
                              value={game.coach_a_kos}
                              onChange={(e) => {
                                const next = [...draftGames];
                                next[idx] = {
                                  ...next[idx],
                                  coach_a_kos: Number(e.target.value) || 0,
                                };
                                setDraftGames(next);
                              }}
                              className="w-full rounded-sm border border-border bg-background px-2 py-1 font-telemetry tabular-nums text-xs text-foreground"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-muted-foreground">
                              Direct KOs (B)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={6}
                              value={game.coach_b_kos}
                              onChange={(e) => {
                                const next = [...draftGames];
                                next[idx] = {
                                  ...next[idx],
                                  coach_b_kos: Number(e.target.value) || 0,
                                };
                                setDraftGames(next);
                              }}
                              className="w-full rounded-sm border border-border bg-background px-2 py-1 font-telemetry tabular-nums text-xs text-foreground"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-muted-foreground">
                              Indirect KOs (A)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={6}
                              data-testid={`game-${game.game_number}-ind-a`}
                              value={game.coach_a_indirect_kos}
                              onChange={(e) => {
                                const next = [...draftGames];
                                next[idx] = {
                                  ...next[idx],
                                  coach_a_indirect_kos:
                                    Number(e.target.value) || 0,
                                };
                                setDraftGames(next);
                              }}
                              className="w-full rounded-sm border border-border bg-background px-2 py-1 font-telemetry tabular-nums text-xs text-foreground"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-muted-foreground">
                              Indirect KOs (B)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={6}
                              data-testid={`game-${game.game_number}-ind-b`}
                              value={game.coach_b_indirect_kos}
                              onChange={(e) => {
                                const next = [...draftGames];
                                next[idx] = {
                                  ...next[idx],
                                  coach_b_indirect_kos:
                                    Number(e.target.value) || 0,
                                };
                                setDraftGames(next);
                              }}
                              className="w-full rounded-sm border border-border bg-background px-2 py-1 font-telemetry tabular-nums text-xs text-foreground"
                            />
                          </div>
                          <div className="col-span-2 md:col-span-6">
                            <label className="block text-[10px] text-muted-foreground">
                              Pokémon Showdown Replay URL (Optional; visible in the league)
                            </label>
                            <input
                              type="url"
                              value={game.replay_url}
                              onChange={(e) => {
                                const next = [...draftGames];
                                next[idx] = {
                                  ...next[idx],
                                  replay_url: e.target.value,
                                };
                                setDraftGames(next);
                              }}
                              data-testid={`game-${game.game_number}-replay-url`}
                              placeholder="https://replay.pokemonshowdown.com/gen9vgc..."
                              className="mt-0.5 w-full rounded-sm border border-border bg-background px-2 py-1 text-xs text-foreground"
                            />
                          </div>
                        </div>
                      ))}

                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          data-testid={`submit-match-report-btn-${m.id}`}
                          disabled={submitting || draftGames.length === 0}
                          onClick={() => handleReportSubmit(m)}
                          className="bg-crimson text-white hover:bg-crimson/90"
                        >
                          {submitting
                            ? "Submitting..."
                            : "Submit Match Score"}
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
    </div>
  );
}
