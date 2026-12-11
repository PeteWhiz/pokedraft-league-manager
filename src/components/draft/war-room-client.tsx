"use client";

import * as React from "react";
import { AlertTriangle, Clock, Pause, Play } from "lucide-react";
import { useLocale } from "next-intl";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import { pauseOrResumeDraftAction } from "@/app/[locale]/(desktop)/join/actions";
import {
  generateDraftSchedule,
  getUpcomingPicks,
  normalizeDraftOrderType,
} from "@/lib/engine/draft-ordering";
import {
  computeEconomyState,
  type DraftBoardSpecies,
  type DraftEconomyConfig,
} from "@/lib/engine/draft-economy";
import {
  startLeagueDraftAction,
  submitDraftPickAction,
  upsertDraftQueueAction,
} from "@/app/[locale]/(desktop)/leagues/[id]/draft/actions";
import { BroadcastTicker, type DraftFeedPick } from "./broadcast-ticker";
import { DraftBoard } from "./draft-board";
import {
  DraftQueuePanel,
  type SnipeAlertBannerData,
} from "./draft-queue-panel";
import { SynergyAnalyzer } from "./synergy-analyzer";
import { Button } from "@/components/ui/button";

export interface WarRoomMember {
  id: string;
  userId: string;
  teamName: string;
  role: string;
  isPlaying: boolean;
  draftBudgetRemaining: number;
}

export interface WarRoomSessionState {
  id: string;
  draftType: string;
  status: string;
  totalRounds: number;
  pickTimerSeconds: number;
  currentPickNumber: number;
  currentTurnMemberId: string | null;
  turnExpiresAt: string | null;
  pacingMode?: string;
  hardDeadlineAt?: string | null;
  draftOrder: string[];
}

interface WarRoomClientProps {
  leagueId: string;
  leagueName: string;
  callerMemberId: string | null;
  isCommissioner: boolean;
  session: WarRoomSessionState | null;
  boardSpecies: DraftBoardSpecies[];
  members: WarRoomMember[];
  initialPicks: DraftFeedPick[];
  initialQueueSpeciesIds: string[];
  economyConfig: DraftEconomyConfig;
  initialServerNowMs: number;
}

export function WarRoomClient({
  leagueId,
  leagueName,
  callerMemberId,
  isCommissioner,
  session: initialSession,
  boardSpecies,
  members,
  initialPicks,
  initialQueueSpeciesIds,
  economyConfig,
  initialServerNowMs,
}: WarRoomClientProps) {
  const locale = useLocale();
  const [session, setSession] = React.useState<WarRoomSessionState | null>(
    initialSession
  );
  const [picks, setPicks] = React.useState<DraftFeedPick[]>(initialPicks);
  const [queueIds, setQueueIds] = React.useState<string[]>(
    initialQueueSpeciesIds
  );
  const [snipeAlert, setSnipeAlert] =
    React.useState<SnipeAlertBannerData | null>(null);
  const [submittingPick, setSubmittingPick] = React.useState(false);
  const [savingQueue, setSavingQueue] = React.useState(false);
  const [startingDraft, setStartingDraft] = React.useState(false);
  const [togglingPause, setTogglingPause] = React.useState(false);
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);

  const speciesById = React.useMemo(
    () => new Map(boardSpecies.map((sp) => [sp.speciesId, sp])),
    [boardSpecies]
  );

  const memberNameById = React.useMemo(
    () => new Map(members.map((m) => [m.id, m.teamName])),
    [members]
  );

  const queueIdsRef = React.useRef<string[]>(queueIds);
  React.useEffect(() => {
    queueIdsRef.current = queueIds;
  }, [queueIds]);

  const channelRef = React.useRef<ReturnType<
    ReturnType<typeof createBrowserSupabaseClient>["channel"]
  > | null>(null);

  // Subscribe to Supabase Realtime Broadcast & Postgres Changes for live sync
  React.useEffect(() => {
    if (!session?.id) return;
    const supabase = createBrowserSupabaseClient();
    const channel = supabase.channel(`draft:${session.id}`, {
      config: { broadcast: { self: false } },
    });

    channel.on("broadcast", { event: "draft:pick" }, ({ payload }) => {
      const p = payload as {
        pickId: string;
        pickNumber: number;
        roundNumber: number;
        speciesId: string;
        speciesName: string;
        memberId: string;
        teamName: string;
        costPaid: number;
        isAutoPick: boolean;
        nextPickNumber: number;
        nextTurnMemberId: string | null;
        nextTurnExpiresAt: string | null;
        sessionStatus: string;
      };

      setPicks((prev) => {
        if (prev.some((x) => x.pickId === p.pickId)) return prev;
        return [
          {
            pickId: p.pickId,
            pickNumber: p.pickNumber,
            roundNumber: p.roundNumber,
            speciesId: p.speciesId,
            speciesName: p.speciesName,
            memberId: p.memberId,
            teamName: p.teamName,
            costPaid: p.costPaid,
            isAutoPick: Boolean(p.isAutoPick),
          },
          ...prev,
        ];
      });

      setSession((prev) =>
        prev
          ? {
              ...prev,
              currentPickNumber: p.nextPickNumber,
              currentTurnMemberId: p.nextTurnMemberId,
              turnExpiresAt: p.nextTurnExpiresAt,
              status: p.sessionStatus,
            }
          : prev
      );

      // Check local private queue for top-3 snipe alert without exposing queue to server/opponents
      const currentQueue = queueIdsRef.current;
      const queuedIdx = currentQueue.indexOf(p.speciesId);
      if (queuedIdx !== -1) {
        if (queuedIdx < 3 && p.memberId !== callerMemberId) {
          setSnipeAlert({
            id: p.pickId,
            speciesName: p.speciesName,
            pickedByTeam: p.teamName,
            pickNumber: p.pickNumber,
          });
        }
        setQueueIds((prev) => prev.filter((id) => id !== p.speciesId));
      }
    });

    channel.on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "draft_picks",
        filter: `draft_session_id=eq.${session.id}`,
      },
      ({ new: row }) => {
        const rec = row as {
          id: string;
          pick_number: number;
          round_number: number;
          species_id: string;
          member_id: string;
          cost_paid: number;
          is_auto_pick: boolean;
        };
        const spName =
          speciesById.get(rec.species_id)?.nameEn ?? "Unknown Species";
        const teamName = memberNameById.get(rec.member_id) ?? "Coach";

        setPicks((prev) => {
          if (prev.some((x) => x.pickId === rec.id)) return prev;
          return [
            {
              pickId: rec.id,
              pickNumber: rec.pick_number,
              roundNumber: rec.round_number,
              speciesId: rec.species_id,
              speciesName: spName,
              memberId: rec.member_id,
              teamName,
              costPaid: rec.cost_paid,
              isAutoPick: Boolean(rec.is_auto_pick),
            },
            ...prev,
          ];
        });

        const currentQueue = queueIdsRef.current;
        const queuedIdx = currentQueue.indexOf(rec.species_id);
        if (queuedIdx !== -1) {
          if (queuedIdx < 3 && rec.member_id !== callerMemberId) {
            setSnipeAlert({
              id: rec.id,
              speciesName: spName,
              pickedByTeam: teamName,
              pickNumber: rec.pick_number,
            });
          }
          setQueueIds((prev) => prev.filter((id) => id !== rec.species_id));
        }
      }
    );

    channel.on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "draft_sessions",
        filter: `id=eq.${session.id}`,
      },
      ({ new: row }) => {
        const rec = row as {
          status: string;
          current_pick_number: number;
          current_turn_member_id: string | null;
          turn_expires_at: string | null;
        };
        setSession((prev) =>
          prev
            ? {
                ...prev,
                status: rec.status,
                currentPickNumber: rec.current_pick_number,
                currentTurnMemberId: rec.current_turn_member_id,
                turnExpiresAt: rec.turn_expires_at,
              }
            : prev
        );
      }
    );

    channel.subscribe();
    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [session?.id, callerMemberId, speciesById, memberNameById]);

  const schedule = React.useMemo(() => {
    if (!session || session.draftOrder.length === 0) return null;
    return generateDraftSchedule({
      memberIds: session.draftOrder,
      totalRounds: session.totalRounds,
      orderType: normalizeDraftOrderType(session.draftType),
    });
  }, [session]);

  const takenSpeciesIds = React.useMemo(
    () => new Set(picks.map((p) => p.speciesId)),
    [picks]
  );

  const callerPicks = React.useMemo(
    () =>
      picks
        .filter((p) => p.memberId === callerMemberId)
        .map((p) => ({
          speciesId: p.speciesId,
          costPaid: p.costPaid,
          tierSlot: speciesById.get(p.speciesId)?.tierLabel ?? null,
          isMega: speciesById.get(p.speciesId)?.isMega ?? false,
        })),
    [picks, callerMemberId, speciesById]
  );

  const callerRosterSpecies = React.useMemo(
    () =>
      callerPicks
        .map((p) => speciesById.get(p.speciesId))
        .filter((sp): sp is DraftBoardSpecies => Boolean(sp)),
    [callerPicks, speciesById]
  );

  const economyState = React.useMemo(
    () => computeEconomyState(economyConfig, callerPicks),
    [economyConfig, callerPicks]
  );

  const queuedSpecies = React.useMemo(
    () =>
      queueIds
        .map((id) => speciesById.get(id))
        .filter(
          (sp): sp is DraftBoardSpecies =>
            Boolean(sp) && !takenSpeciesIds.has(sp!.speciesId)
        ),
    [queueIds, speciesById, takenSpeciesIds]
  );

  const queuedIdSet = React.useMemo(() => new Set(queueIds), [queueIds]);

  const persistQueue = async (nextIds: string[]) => {
    if (!session) return;
    setQueueIds(nextIds);
    setSavingQueue(true);
    setErrorBanner(null);
    try {
      const res = await upsertDraftQueueAction({
        leagueId,
        draftSessionId: session.id,
        speciesIds: nextIds,
      });
      if (!res.ok) {
        setErrorBanner(res.error);
      }
    } finally {
      setSavingQueue(false);
    }
  };

  const handleAddToQueue = (speciesId: string) => {
    if (queueIds.includes(speciesId) || takenSpeciesIds.has(speciesId)) return;
    void persistQueue([...queueIds, speciesId]);
  };

  const handleMoveQueueItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= queueIds.length) return;
    const next = [...queueIds];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    void persistQueue(next);
  };

  const handleReorderDrag = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= queueIds.length ||
      toIndex >= queueIds.length
    ) {
      return;
    }
    const next = [...queueIds];
    const [item] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, item);
    void persistQueue(next);
  };

  const handleRemoveQueueItem = (speciesId: string) => {
    void persistQueue(queueIds.filter((id) => id !== speciesId));
  };

  const handleDraftPick = async (speciesId: string) => {
    if (!session) return;
    setSubmittingPick(true);
    setErrorBanner(null);

    try {
      const res = await submitDraftPickAction({
        leagueId,
        draftSessionId: session.id,
        speciesId,
      });

      if (!res.ok) {
        setErrorBanner(res.error);
        return;
      }

      const teamName =
        (callerMemberId && memberNameById.get(callerMemberId)) || "Coach";

      setPicks((prev) => {
        if (prev.some((x) => x.pickId === res.pickId)) return prev;
        return [
          {
            pickId: res.pickId,
            pickNumber: res.pickNumber,
            roundNumber: res.roundNumber,
            speciesId: res.speciesId,
            speciesName: res.speciesName,
            memberId: res.memberId,
            teamName,
            costPaid: res.costPaid,
            isAutoPick: false,
          },
          ...prev,
        ];
      });

      setSession((prev) =>
        prev
          ? {
              ...prev,
              currentPickNumber: res.nextPickNumber,
              currentTurnMemberId: res.nextTurnMemberId,
              turnExpiresAt: res.nextTurnExpiresAt,
              status: res.sessionStatus,
            }
          : prev
      );

      setQueueIds((prev) => prev.filter((id) => id !== res.speciesId));

      // Emit client broadcast across connected War Room tabs immediately
      if (channelRef.current) {
        await channelRef.current.send({
          type: "broadcast",
          event: "draft:pick",
          payload: {
            pickId: res.pickId,
            pickNumber: res.pickNumber,
            roundNumber: res.roundNumber,
            speciesId: res.speciesId,
            speciesName: res.speciesName,
            memberId: res.memberId,
            teamName,
            costPaid: res.costPaid,
            isAutoPick: false,
            nextPickNumber: res.nextPickNumber,
            nextTurnMemberId: res.nextTurnMemberId,
            nextTurnExpiresAt: res.nextTurnExpiresAt,
            sessionStatus: res.sessionStatus,
          },
        });
      }
    } finally {
      setSubmittingPick(false);
    }
  };

  const handleStartDraft = async () => {
    setStartingDraft(true);
    setErrorBanner(null);
    try {
      const res = await startLeagueDraftAction(leagueId);
      if (!res.ok) {
        setErrorBanner(res.error ?? "Failed starting draft session.");
        return;
      }
      window.location.reload();
    } finally {
      setStartingDraft(false);
    }
  };

  const handleTogglePause = async () => {
    if (!session) return;
    const nextAction = session.status === "paused" ? "resume" : "pause";
    setTogglingPause(true);
    setErrorBanner(null);
    try {
      const res = await pauseOrResumeDraftAction({
        leagueId,
        draftSessionId: session.id,
        action: nextAction,
      });
      if (!res.ok) {
        setErrorBanner(res.error ?? "Failed updating draft status.");
        return;
      }
      setSession((prev) =>
        prev
          ? {
              ...prev,
              status: res.result.status ?? prev.status,
              turnExpiresAt:
                res.result.status === "live"
                  ? (res.result.turn_expires_at ??
                    (prev.pickTimerSeconds > 0
                      ? new Date(
                          Date.now() + prev.pickTimerSeconds * 1000
                        ).toISOString()
                      : prev.turnExpiresAt))
                  : prev.turnExpiresAt,
            }
          : prev
      );
    } finally {
      setTogglingPause(false);
    }
  };

  if (!session || !schedule) {
    return (
      <section className="rounded-md border border-border bg-card p-6">
        <h1 className="font-broadcast-heading text-2xl font-bold text-foreground">
          {leagueName} · Draft War Room
        </h1>
        <p className="mt-2 text-xs text-muted-foreground">
          No live draft session has been initialized for this league yet.
        </p>
        {isCommissioner && (
          <Button
            type="button"
            disabled={startingDraft}
            onClick={handleStartDraft}
            className="mt-4 bg-crimson text-white hover:bg-crimson/90"
          >
            <Play className="size-4" aria-hidden="true" />
            {startingDraft ? "Starting Draft..." : "Initialize Live Draft"}
          </Button>
        )}
      </section>
    );
  }

  const isCallerTurn =
    session.status === "live" &&
    callerMemberId !== null &&
    session.currentTurnMemberId === callerMemberId;

  const onClockTeamName =
    (session.currentTurnMemberId &&
      memberNameById.get(session.currentTurnMemberId)) ||
    "TBD";

  const upcomingSlots = getUpcomingPicks(schedule, session.currentPickNumber, 6);
  const isPaused = session.status === "paused";
  const isAsyncPacing = session.pacingMode === "async";

  return (
    <div className="flex flex-col gap-4">
      <div
        data-testid="draft-room-controls-bar"
        className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-2.5"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-sm border border-border bg-secondary px-2 py-0.5 font-semibold text-foreground">
            {humanizeLabel(session.status, locale)}
          </span>
          <span className="rounded-sm border border-border bg-secondary px-2 py-0.5 text-muted-foreground">
            {isAsyncPacing
              ? locale === "pt-BR"
                ? "Draft Assíncrono"
                : "Async / Untimed Draft"
              : locale === "pt-BR"
                ? "Draft ao Vivo Cronometrado"
                : "Live Timed Draft"}
          </span>
          {isAsyncPacing && session.hardDeadlineAt && (
            <span
              data-testid="async-hard-deadline-badge"
              className="inline-flex items-center gap-1 rounded-sm border border-amber/40 bg-amber/15 px-2 py-0.5 font-telemetry text-[11px] font-semibold text-amber"
            >
              <Clock className="size-3" aria-hidden="true" />
              {locale === "pt-BR"
                ? "Prazo Final de 7 Dias:"
                : "7-Day Hard Deadline:"}{" "}
              {new Date(session.hardDeadlineAt).toLocaleDateString(
                locale === "pt-BR" ? "pt-BR" : "en-US"
              )}
            </span>
          )}
        </div>

        {isCommissioner && (session.status === "live" || isPaused) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={togglingPause}
            onClick={handleTogglePause}
            data-testid="draft-pause-resume-btn"
          >
            {isPaused ? (
              <>
                <Play className="size-3.5 text-emerald" aria-hidden="true" />
                {togglingPause
                  ? locale === "pt-BR"
                    ? "Retomando..."
                    : "Resuming..."
                  : locale === "pt-BR"
                    ? "Retomar Draft"
                    : "Resume Draft"}
              </>
            ) : (
              <>
                <Pause className="size-3.5 text-amber" aria-hidden="true" />
                {togglingPause
                  ? locale === "pt-BR"
                    ? "Pausando..."
                    : "Pausing..."
                  : locale === "pt-BR"
                    ? "Pausar Draft"
                    : "Pause Draft"}
              </>
            )}
          </Button>
        )}
      </div>

      <BroadcastTicker
        leagueName={leagueName}
        status={session.status}
        currentPickNumber={session.currentPickNumber}
        totalPicks={schedule.totalPicks}
        onClockMemberId={session.currentTurnMemberId}
        onClockTeamName={onClockTeamName}
        isCallerTurn={isCallerTurn}
        turnExpiresAtIso={session.turnExpiresAt}
        upcomingSlots={upcomingSlots}
        memberNameById={memberNameById}
        recentPicks={picks}
        isOddCoachCount={schedule.isOddCoachCount}
        coachCount={schedule.coachCount}
        initialServerNowMs={initialServerNowMs}
      />

      {errorBanner && (
        <div
          role="alert"
          data-testid="war-room-error"
          className="flex items-center gap-2 rounded-sm border border-crimson/50 bg-crimson/15 px-3 py-2 text-xs text-crimson"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>{errorBanner}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <DraftBoard
            speciesPool={boardSpecies}
            takenSpeciesIds={takenSpeciesIds}
            queuedSpeciesIds={queuedIdSet}
            economyState={economyState}
            economyConfig={economyConfig}
            isCallerTurn={isCallerTurn}
            isSubmitting={submittingPick}
            onDraftPick={handleDraftPick}
            onAddToQueue={handleAddToQueue}
          />
        </div>

        <div className="flex flex-col gap-4 xl:col-span-4">
          <DraftQueuePanel
            queuedSpecies={queuedSpecies}
            snipeAlert={snipeAlert}
            savingQueue={savingQueue}
            onMoveItem={handleMoveQueueItem}
            onReorderDrag={handleReorderDrag}
            onRemoveItem={handleRemoveQueueItem}
            onDismissSnipe={() => setSnipeAlert(null)}
          />

          <SynergyAnalyzer rosterSpecies={callerRosterSpecies} />
        </div>
      </div>
    </div>
  );
}
