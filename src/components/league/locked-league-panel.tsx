"use client";

import * as React from "react";
import {
  ArrowLeftRight,
  CheckCircle2,
  Gavel,
  Layers,
  Lock,
  ShieldCheck,
  ShieldOff,
  Swords,
  Trophy,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { attemptMutateLockedConfigAction } from "@/app/[locale]/(desktop)/leagues/new/actions";
import type { LeagueRulesetConfig } from "@/lib/governance/league-config";

interface LockedLeaguePanelProps {
  league: {
    id: string;
    slug: string;
    name: string;
    status: string;
    visibility: string;
    accentColor: string;
    rulesetHash: string;
    lockedAt: string | null;
    config: LeagueRulesetConfig;
  };
  snapshotCount: number;
  memberCount: number;
  auditLogs: Array<{
    id: string;
    action: string;
    justification: string | null;
    created_at: string;
  }>;
}

export function LockedLeaguePanel({
  league,
  snapshotCount,
  memberCount,
  auditLogs,
}: LockedLeaguePanelProps) {
  const [testingLock, setTestingLock] = React.useState(false);
  const [lockProbeResult, setLockProbeResult] = React.useState<{
    mutated: boolean;
    errorCode: string | null;
    errorMessage: string | null;
  } | null>(null);

  const handleVerifyLock = async () => {
    setTestingLock(true);
    try {
      const tampered = {
        ...league.config,
        economy: {
          ...league.config.economy,
          point_budget_cap: 999,
        },
      };
      const result = await attemptMutateLockedConfigAction(league.id, tampered);
      setLockProbeResult(result);
    } finally {
      setTestingLock(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* League Header Banner with approved --league-accent Slot #1 */}
      <section
        className="flex flex-col justify-between gap-4 rounded-md border border-border bg-card p-5 md:flex-row md:items-center"
        style={{
          borderBottomWidth: "3px",
          borderBottomColor: league.accentColor,
        }}
      >
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="league-lock-badge"
              className="inline-flex items-center gap-1 rounded-sm border border-gold/40 bg-gold/15 px-2 py-0.5 font-telemetry text-[11px] font-bold text-gold"
            >
              <Lock className="size-3" aria-hidden="true" />
              {league.lockedAt ? "LOCKED" : "UNLOCKED"}
            </span>
            <span className="rounded-sm border border-info/40 bg-info/15 px-2 py-0.5 font-telemetry text-[11px] font-semibold text-info">
              {league.config.draft.planned_coach_count} COACHES
              {league.config.draft.planned_coach_count % 2 === 1
                ? " · ODD BYE"
                : ""}
            </span>
            <span className="rounded-sm border border-border bg-secondary px-2 py-0.5 font-telemetry text-[11px] text-muted-foreground">
              {league.config.format.regulation_code}
            </span>
          </div>
          <h1 className="mt-2 font-broadcast-heading text-3xl font-bold tracking-wide text-foreground">
            {league.name}
          </h1>
          <p className="mt-1 font-telemetry text-xs text-muted-foreground">
            /{league.slug} · locked_at:{" "}
            <span data-testid="locked-at-value">
              {league.lockedAt ?? "null"}
            </span>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-md border border-border bg-secondary px-3.5 py-2">
            <div className="text-[10px] font-semibold uppercase text-muted-foreground">
              Snapshot Species
            </div>
            <div
              data-testid="snapshot-species-count"
              className="font-telemetry text-lg font-bold text-foreground"
            >
              {snapshotCount}
            </div>
          </div>
          <div className="rounded-md border border-border bg-secondary px-3.5 py-2">
            <div className="text-[10px] font-semibold uppercase text-muted-foreground">
              Registered Members
            </div>
            <div className="font-telemetry text-lg font-bold text-foreground">
              {memberCount}
            </div>
          </div>
        </div>
      </section>

      {/* Cryptographic SHA-256 Digest & QA-IMM-01 Probe */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-emerald" aria-hidden="true" />
            <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
              Cryptographic Ruleset Lock Verification
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/leagues/${league.id}/draft`}
              data-testid="enter-draft-war-room-link"
              className="inline-flex h-9 items-center gap-2 rounded-sm bg-crimson px-3 text-xs font-semibold text-white transition-colors duration-150 ease-out hover:bg-crimson/90"
            >
              <Layers className="size-4" aria-hidden="true" />
              Enter Draft War Room
            </Link>
            <Link
              href={`/leagues/${league.id}/matches`}
              data-testid="enter-matchup-hub-link"
              className="inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-secondary px-3 text-xs font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background"
            >
              <Swords className="size-4" aria-hidden="true" />
              Matchup Hub
            </Link>
            <Link
              href={`/leagues/${league.id}/standings`}
              data-testid="enter-standings-link"
              className="inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-secondary px-3 text-xs font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background"
            >
              <Trophy className="size-4" aria-hidden="true" />
              Standings
            </Link>
            <Link
              href={`/leagues/${league.id}/trades`}
              data-testid="enter-trades-link"
              className="inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-secondary px-3 text-xs font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background"
            >
              <ArrowLeftRight className="size-4" aria-hidden="true" />
              Trades &amp; Waivers
            </Link>
            <Link
              href={`/leagues/${league.id}/governance`}
              data-testid="enter-governance-link"
              className="inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-secondary px-3 text-xs font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background"
            >
              <Gavel className="size-4" aria-hidden="true" />
              Governance
            </Link>
            <Button
              type="button"
              variant="outline"
              data-testid="verify-immutability-lock-btn"
              disabled={testingLock}
              onClick={handleVerifyLock}
            >
              <ShieldOff className="size-4 text-crimson" aria-hidden="true" />
              {testingLock
                ? "Testing Lock..."
                : "Test Post-Lock Mutation Block"}
            </Button>
          </div>
        </div>

        <div className="mt-3">
          <div className="text-[11px] font-semibold uppercase text-muted-foreground">
            Stored SHA-256 ruleset_hash
          </div>
          <code
            data-testid="locked-ruleset-hash"
            className="mt-1 block break-all rounded-sm border border-border bg-secondary px-3 py-2 font-telemetry text-xs text-foreground"
          >
            {league.rulesetHash}
          </code>
        </div>

        {lockProbeResult && (
          <div
            data-testid="lock-probe-result"
            className={
              !lockProbeResult.mutated
                ? "mt-3 flex items-start gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2.5 text-xs text-emerald"
                : "mt-3 flex items-start gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2.5 text-xs text-crimson"
            }
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold">
                {!lockProbeResult.mutated
                  ? `Blocked by PostgreSQL Trigger (${lockProbeResult.errorCode ?? "55000"})`
                  : "UNEXPECTED: Mutation succeeded!"}
              </div>
              {lockProbeResult.errorMessage && (
                <div className="mt-0.5 font-telemetry text-[11px]">
                  {lockProbeResult.errorMessage}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Append-Only Audit Trail */}
      <section className="rounded-md border border-border bg-card p-5">
        <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
          Append-Only Governance Audit Trail
        </h2>
        <div className="mt-3 flex flex-col gap-2" data-testid="league-audit-list">
          {auditLogs.map((log) => (
            <div
              key={log.id}
              className="rounded-sm border border-border bg-secondary px-3 py-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-telemetry font-bold text-gold">
                  {log.action}
                </span>
                <span className="font-telemetry text-[11px] text-muted-foreground">
                  {log.created_at}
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
