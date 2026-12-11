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
import type { StandingsRow } from "@/lib/engine/tiebreakers";
import {
  confirmMatchResultAction,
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

const DEFAULT_BO3_GAMES: DraftGameRow[] = [
  {
    game_number: 1,
    winner_side: "A",
    coach_a_kos: 4,
    coach_b_kos: 2,
    coach_a_indirect_kos: 1,
    coach_b_indirect_kos: 0,
    replay_url: "",
  },
  {
    game_number: 2,
    winner_side: "B",
    coach_a_kos: 2,
    coach_b_kos: 4,
    coach_a_indirect_kos: 0,
    coach_b_indirect_kos: 0,
    replay_url: "",
  },
  {
    game_number: 3,
    winner_side: "A",
    coach_a_kos: 4,
    coach_b_kos: 1,
    coach_a_indirect_kos: 1,
    coach_b_indirect_kos: 0,
    replay_url: "",
  },
];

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
  const [draftGames, setDraftGames] =
    React.useState<DraftGameRow[]>(DEFAULT_BO3_GAMES);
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

  const handleConfirm = async (matchId: string) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await confirmMatchResultAction({ leagueId, matchId });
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

  const applyScorePreset = (preset: "2-0" | "2-1" | "0-2" | "1-2") => {
    const makeGame = (num: number, winner: "A" | "B"): DraftGameRow => ({
      game_number: num,
      winner_side: winner,
      coach_a_kos: winner === "A" ? 4 : 2,
      coach_b_kos: winner === "B" ? 4 : 2,
      coach_a_indirect_kos: 0,
      coach_b_indirect_kos: 0,
      replay_url: "",
    });
    if (preset === "2-0") {
      setDraftGames([makeGame(1, "A"), makeGame(2, "A")]);
    } else if (preset === "2-1") {
      setDraftGames([makeGame(1, "A"), makeGame(2, "B"), makeGame(3, "A")]);
    } else if (preset === "0-2") {
      setDraftGames([makeGame(1, "B"), makeGame(2, "B")]);
    } else {
      setDraftGames([makeGame(1, "B"), makeGame(2, "A"), makeGame(3, "B")]);
    }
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
              const canOverride =
                isCommissioner &&
                !isParticipant &&
                m.coachBMemberId !== null &&
                m.status !== "completed" &&
                m.status !== "bye";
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
                          onClick={() => handleConfirm(m.id)}
                          className="bg-emerald text-white hover:bg-emerald/90"
                        >
                          Confirm Match Result
                        </Button>
                      )}
                      {isParticipant &&
                        m.status !== "completed" &&
                        m.status !== "forfeit" &&
                        m.status !== "disputed" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid={`toggle-report-btn-${m.id}`}
                            onClick={() =>
                              setReportingMatchId(isOpen ? null : m.id)
                            }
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

                  {isOpen && (
                    <div
                      data-testid={`report-form-${m.id}`}
                      className="mt-3 flex flex-col gap-2.5 border-t border-border pt-3"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold text-muted-foreground">
                          Quick Bo3 Presets:
                        </span>
                        {(["2-0", "2-1", "0-2", "1-2"] as const).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => applyScorePreset(preset)}
                            className="rounded-sm border border-border bg-card px-2 py-0.5 font-telemetry font-semibold text-foreground hover:bg-background"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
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
                              Pokémon Showdown Replay URL (Optional)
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
                          disabled={submitting}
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
