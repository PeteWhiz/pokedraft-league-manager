"use client";

import * as React from "react";
import {
  CalendarCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Save,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  lockMatchScheduleAction,
  logMatchActivityAction,
  requestMatchExtensionAction,
  upsertMatchAvailabilityAction,
} from "@/app/[locale]/(desktop)/leagues/[id]/matches/actions";
import {
  findMutualOverlaps,
  type AvailabilitySlot,
} from "@/lib/integrations/calendar-ics";

interface When2MeetGridProps {
  leagueId: string;
  matchId: string;
  callerMemberId: string | null;
  isParticipant: boolean;
  scheduledTime: string | null;
  initialServerNowIso: string;
  callerSlots: AvailabilitySlot[];
  opponentSlots: AvailabilitySlot[];
  activityLogs: Array<{
    id: string;
    event_type: string;
    payload: Record<string, unknown>;
    created_at: string;
  }>;
}

function generateCandidateUtcSlots(baseIso: string): AvailabilitySlot[] {
  const base = new Date(baseIso);
  // Start at next clean UTC hour + 1 day so future reveal gates stay deterministic
  const startDay = new Date(
    Date.UTC(
      base.getUTCFullYear(),
      base.getUTCMonth(),
      base.getUTCDate() + 1,
      18,
      0,
      0
    )
  );

  const slots: AvailabilitySlot[] = [];
  for (let day = 0; day < 2; day += 1) {
    for (let halfHour = 0; halfHour < 6; halfHour += 1) {
      const sMs =
        startDay.getTime() + day * 86_400_000 + halfHour * 1_800_000;
      slots.push({
        slotStart: new Date(sMs).toISOString(),
        slotEnd: new Date(sMs + 1_800_000).toISOString(),
      });
    }
  }
  return slots;
}

export function When2MeetGrid({
  leagueId,
  matchId,
  isParticipant,
  scheduledTime,
  initialServerNowIso,
  callerSlots,
  opponentSlots,
  activityLogs,
}: When2MeetGridProps) {
  const candidateSlots = React.useMemo(
    () => generateCandidateUtcSlots(initialServerNowIso),
    [initialServerNowIso]
  );

  const [selectedSet, setSelectedSet] = React.useState<Set<string>>(
    () => new Set(callerSlots.map((s) => new Date(s.slotStart).toISOString()))
  );
  const [savingAvail, setSavingAvail] = React.useState(false);
  const [lockingTime, setLockingTime] = React.useState<string | null>(null);
  const [lockedSchedule, setLockedSchedule] = React.useState<{
    scheduledTime: string;
    icsContent: string | null;
    googleCalendarUrl: string | null;
  } | null>(
    scheduledTime
      ? { scheduledTime, icsContent: null, googleCalendarUrl: null }
      : null
  );

  // Extension modal state
  const [extOpen, setExtOpen] = React.useState(false);
  const [extReason, setExtReason] = React.useState("");
  const [extSubmitting, setExtSubmitting] = React.useState(false);

  // Activity proof state
  const [proofMessage, setProofMessage] = React.useState("");
  const [proofSubmitting, setProofSubmitting] = React.useState(false);
  const [statusError, setStatusError] = React.useState<string | null>(null);

  const opponentSet = React.useMemo(
    () => new Set(opponentSlots.map((s) => new Date(s.slotStart).toISOString())),
    [opponentSlots]
  );

  const currentCallerArray: AvailabilitySlot[] = React.useMemo(
    () =>
      candidateSlots.filter((s) =>
        selectedSet.has(new Date(s.slotStart).toISOString())
      ),
    [candidateSlots, selectedSet]
  );

  const mutualOverlaps = React.useMemo(
    () => findMutualOverlaps(currentCallerArray, opponentSlots),
    [currentCallerArray, opponentSlots]
  );
  const mutualSet = React.useMemo(
    () => new Set(mutualOverlaps.map((m) => m.slotStart)),
    [mutualOverlaps]
  );

  const toggleSlot = (slotStartIso: string) => {
    if (!isParticipant) return;
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(slotStartIso)) next.delete(slotStartIso);
      else next.add(slotStartIso);
      return next;
    });
  };

  const handleSaveAvailability = async () => {
    setStatusError(null);
    setSavingAvail(true);
    try {
      const res = await upsertMatchAvailabilityAction({
        leagueId,
        matchId,
        slots: currentCallerArray,
      });
      if (!res.ok) {
        setStatusError(res.error ?? "Failed saving availability.");
      }
    } finally {
      setSavingAvail(false);
    }
  };

  const handleLockMatchTime = async (slotStartIso: string) => {
    setStatusError(null);
    setLockingTime(slotStartIso);
    try {
      const res = await lockMatchScheduleAction({
        leagueId,
        matchId,
        slotStartIso,
      });
      if (!res.ok) {
        setStatusError(res.error ?? "Failed locking match schedule.");
        return;
      }
      setLockedSchedule({
        scheduledTime: res.scheduledTime ?? slotStartIso,
        icsContent: res.icsContent ?? null,
        googleCalendarUrl: res.googleCalendarUrl ?? null,
      });
    } finally {
      setLockingTime(null);
    }
  };

  const handleDownloadIcs = () => {
    const a = document.createElement("a");
    if (lockedSchedule?.icsContent) {
      const blob = new Blob([lockedSchedule.icsContent], {
        type: "text/calendar;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = `pdlm-match-${matchId.slice(0, 8)}.ics`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    a.href = `/api/matches/${matchId}/ics`;
    a.download = `pdlm-match-${matchId.slice(0, 8)}.ics`;
    a.click();
  };

  const handleSubmitExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusError(null);
    setExtSubmitting(true);
    try {
      const untilIso = new Date(
        Date.parse(initialServerNowIso) + 48 * 3600_000
      ).toISOString();
      const res = await requestMatchExtensionAction({
        leagueId,
        matchId,
        requestedUntilIso: untilIso,
        reason: extReason,
      });
      if (!res.ok) {
        setStatusError(res.error ?? "Failed submitting extension.");
        return;
      }
      setExtReason("");
      setExtOpen(false);
    } finally {
      setExtSubmitting(false);
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusError(null);
    setProofSubmitting(true);
    try {
      const res = await logMatchActivityAction({
        leagueId,
        matchId,
        eventType: "scheduling_outreach",
        message: proofMessage,
      });
      if (!res.ok) {
        setStatusError(res.error ?? "Failed logging activity proof.");
        return;
      }
      setProofMessage("");
    } finally {
      setProofSubmitting(false);
    }
  };

  return (
    <section
      data-testid="when2meet-scheduler"
      className="flex flex-col gap-4 rounded-md border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="size-4 text-info" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-lg font-bold tracking-wide text-foreground">
            When2Meet Match Scheduler &amp; Calendar Sync
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lockedSchedule && (
            <>
              <span
                data-testid="locked-schedule-badge"
                className="inline-flex items-center gap-1 rounded-sm border border-emerald/40 bg-emerald/15 px-2 py-1 font-telemetry text-[11px] font-bold text-emerald"
              >
                <CalendarCheck className="size-3.5" aria-hidden="true" />
                {lockedSchedule.scheduledTime.slice(0, 16).replace("T", " ")} UTC
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="download-ics-btn"
                onClick={handleDownloadIcs}
              >
                <Download className="size-3.5" aria-hidden="true" />
                .ICS Download
              </Button>
              {lockedSchedule.googleCalendarUrl && (
                <a
                  href={lockedSchedule.googleCalendarUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-sm border border-info/40 bg-info/15 px-2.5 text-xs font-semibold text-info transition-colors duration-150 ease-out hover:bg-info/25"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  Google Calendar
                </a>
              )}
            </>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setExtOpen((v) => !v)}
          >
            Request Extension
          </Button>
        </div>
      </div>

      {/* 30-minute UTC Availability Heatmap */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {candidateSlots.map((slot, idx) => {
          const iso = new Date(slot.slotStart).toISOString();
          const mine = selectedSet.has(iso);
          const opp = opponentSet.has(iso);
          const mutual = mutualSet.has(iso);

          return (
            <div
              key={iso}
              className={cn(
                "flex flex-col gap-1.5 rounded-sm border p-2 text-xs",
                mutual
                  ? "border-emerald bg-emerald/15"
                  : mine
                    ? "border-info bg-info/15"
                    : opp
                      ? "border-amber/50 bg-amber/10"
                      : "border-border bg-secondary"
              )}
              data-testid={mutual ? "mutual-overlap-slot" : `avail-slot-${idx}`}
            >
              <button
                type="button"
                disabled={!isParticipant}
                data-testid={`toggle-slot-${idx}`}
                onClick={() => toggleSlot(iso)}
                className="flex flex-col items-start text-left"
              >
                <span className="font-telemetry text-[11px] font-bold text-foreground">
                  {iso.slice(5, 10)} · {iso.slice(11, 16)}Z
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {mutual
                    ? "Mutual Overlap"
                    : mine
                      ? "You Available"
                      : opp
                        ? "Opponent Avail"
                        : "Open"}
                </span>
              </button>

              {mutual && (
                <button
                  type="button"
                  data-testid="lock-match-time-btn"
                  disabled={lockingTime !== null}
                  onClick={() => handleLockMatchTime(iso)}
                  className="inline-flex h-6 items-center justify-center gap-1 rounded-sm bg-emerald px-2 text-[10px] font-bold text-white transition-colors duration-150 ease-out hover:bg-emerald/90"
                >
                  <Lock className="size-2.5" aria-hidden="true" />
                  Lock Match Time
                </button>
              )}
            </div>
          );
        })}
      </div>

      {isParticipant && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            Mutual Overlaps:{" "}
            <strong
              data-testid="mutual-overlap-count"
              className="font-telemetry text-emerald"
            >
              {mutualOverlaps.length}
            </strong>
          </span>
          <Button
            type="button"
            data-testid="save-availability-btn"
            disabled={savingAvail}
            onClick={handleSaveAvailability}
          >
            <Save className="size-4" aria-hidden="true" />
            {savingAvail ? "Saving Slots..." : "Save Availability"}
          </Button>
        </div>
      )}

      {extOpen && (
        <form
          onSubmit={handleSubmitExtension}
          className="flex flex-col gap-2 rounded-sm border border-amber/40 bg-amber/10 p-3 text-xs"
        >
          <span className="font-semibold text-foreground">
            Request 48h Match Extension
          </span>
          <textarea
            rows={2}
            required
            minLength={10}
            value={extReason}
            onChange={(e) => setExtReason(e.target.value)}
            placeholder="Explain scheduling conflict (10+ characters)..."
            className="rounded-sm border border-border bg-card p-2 text-xs text-foreground outline-none focus:border-info"
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExtOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={extSubmitting}>
              Submit Extension Request
            </Button>
          </div>
        </form>
      )}

      {statusError && (
        <div className="rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson">
          {statusError}
        </div>
      )}

      {/* Anti-Skew Scheduling Activity Proof Log */}
      <div className="border-t border-border pt-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <FileText className="size-3.5 text-muted-foreground" aria-hidden="true" />
          Scheduling Activity Proof Log ({activityLogs.length})
        </div>

        {isParticipant && (
          <form onSubmit={handleSubmitProof} className="mt-2 flex gap-2">
            <input
              type="text"
              required
              minLength={3}
              value={proofMessage}
              onChange={(e) => setProofMessage(e.target.value)}
              placeholder="Log outreach note for Anti-Skew adjudication..."
              className="h-8 flex-1 rounded-sm border border-border bg-secondary px-2.5 text-xs text-foreground outline-none focus:border-info"
            />
            <Button type="submit" variant="outline" size="sm" disabled={proofSubmitting}>
              Log Proof
            </Button>
          </form>
        )}

        <div className="mt-2 flex flex-col gap-1.5" data-testid="match-activity-log-list">
          {activityLogs.slice(0, 6).map((log) => (
            <div
              key={log.id}
              className="flex items-center justify-between gap-2 rounded-sm border border-border bg-secondary px-2.5 py-1.5 text-[11px]"
            >
              <span className="font-telemetry font-bold text-info">
                {log.event_type}
              </span>
              <span className="font-telemetry text-muted-foreground">
                {log.created_at.slice(0, 19).replace("T", " ")}Z
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
