"use client";

import * as React from "react";
import {
  Clock,
  FlaskConical,
  RotateCcw,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { isQaHarnessEnabled } from "@/lib/qa/guard";
import { QA_PERSONAS, type QaPersonaRole } from "@/lib/qa/roles";

export function StagingHarnessDrawer() {
  const t = useTranslations("qa");
  const router = useRouter();

  const [open, setOpen] = React.useState(false);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  // Enforce triple production kill-switch in UI component
  if (!isQaHarnessEnabled()) {
    return null;
  }

  const runQaAction = async (
    actionKey: string,
    endpoint: string,
    payload?: Record<string, unknown>,
    refreshAfter = false
  ) => {
    setBusyAction(actionKey);
    setStatusMessage(null);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        setStatusMessage(`Error (${res.status}): ${String(json.error ?? "Request failed")}`);
        return;
      }
      setStatusMessage(JSON.stringify(json));
      if (refreshAfter) {
        router.refresh();
      }
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "QA action failed"
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <>
      <button
        type="button"
        data-testid="qa-harness-trigger"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-sm border border-amber/50 bg-amber/15 px-2 text-xs font-semibold text-amber transition-colors duration-150 ease-out hover:bg-amber/25 md:min-h-[32px] md:min-w-0"
      >
        <FlaskConical className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden lg:inline">QA</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("drawerTitle")}
          data-testid="qa-harness-drawer"
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-sm flex-col border-l border-border bg-card text-foreground"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <FlaskConical className="size-4 text-amber" aria-hidden="true" />
              <h2 className="font-broadcast-heading text-base font-bold">
                {t("drawerTitle")}
              </h2>
              <span className="rounded-sm border border-amber/40 bg-amber/15 px-1.5 py-0.5 font-telemetry text-[10px] font-semibold text-amber">
                {t("badge")}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close QA Harness"
              className="inline-flex size-8 items-center justify-center rounded-sm border border-border bg-secondary text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-4 text-xs">
            {/* Spawn 4 / 8 / 15 / 32 Coaches */}
            <section className="flex flex-col gap-2">
              <h3 className="flex items-center gap-1.5 font-broadcast-heading text-xs font-bold tracking-wider text-muted-foreground">
                <Users className="size-3.5" aria-hidden="true" />
                {t("spawnHeading")}
              </h3>
              <div className="grid grid-cols-4 gap-2">
                {([4, 8, 15, 32] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      runQaAction(`spawn-${count}`, "/api/qa/spawn-coaches", {
                        count,
                      })
                    }
                    className="h-8 rounded-sm border border-border bg-secondary font-telemetry font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background disabled:opacity-50"
                  >
                    {count}
                  </button>
                ))}
              </div>
            </section>

            {/* Real-JWT Role Impersonation */}
            <section className="flex flex-col gap-2">
              <h3 className="flex items-center gap-1.5 font-broadcast-heading text-xs font-bold tracking-wider text-muted-foreground">
                <UserCheck className="size-3.5" aria-hidden="true" />
                {t("impersonateHeading")}
              </h3>
              <div className="flex flex-col gap-1.5">
                {QA_PERSONAS.map((persona) => (
                  <button
                    key={persona.role}
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      runQaAction(
                        `switch-${persona.role}`,
                        "/api/qa/auth-switch",
                        { role: persona.role as QaPersonaRole },
                        true
                      )
                    }
                    className="flex h-8 items-center justify-between rounded-sm border border-border bg-secondary px-2.5 text-left transition-colors duration-150 ease-out hover:bg-background disabled:opacity-50"
                  >
                    <span className="font-medium text-foreground">
                      {persona.label}
                    </span>
                    <span className="font-telemetry text-[11px] text-muted-foreground">
                      {persona.email}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {/* Time-Travel Clock Shifts */}
            <section className="flex flex-col gap-2">
              <h3 className="flex items-center gap-1.5 font-broadcast-heading text-xs font-bold tracking-wider text-muted-foreground">
                <Clock className="size-3.5" aria-hidden="true" />
                {t("timeTravelHeading")}
              </h3>
              <div className="grid grid-cols-4 gap-2">
                {([-60, -15, 15, 60] as const).map((shiftMinutes) => (
                  <button
                    key={shiftMinutes}
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      runQaAction(`tt-${shiftMinutes}`, "/api/qa/time-travel", {
                        shiftMinutes,
                      })
                    }
                    className="h-8 rounded-sm border border-border bg-secondary font-telemetry font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-background disabled:opacity-50"
                  >
                    {shiftMinutes > 0 ? `+${shiftMinutes}m` : `${shiftMinutes}m`}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="qa-process-timeouts-btn"
                disabled={busyAction !== null}
                onClick={() =>
                  runQaAction(
                    "process-timeouts",
                    "/api/qa/process-draft-timeouts",
                    undefined,
                    true
                  )
                }
                className="h-8 rounded-sm border border-info/50 bg-info/15 px-3 font-semibold text-info transition-colors duration-150 ease-out hover:bg-info/25 disabled:opacity-50"
              >
                Process Draft Timeouts
              </button>
            </section>

            {/* Environment Reset */}
            <section className="flex flex-col gap-2 border-t border-border pt-4">
              <h3 className="flex items-center gap-1.5 font-broadcast-heading text-xs font-bold tracking-wider text-muted-foreground">
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {t("resetHeading")}
              </h3>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  runQaAction("reset", "/api/qa/reset", undefined, true)
                }
                className="h-9 rounded-sm border border-crimson/50 bg-crimson/15 px-3 font-semibold text-crimson transition-colors duration-150 ease-out hover:bg-crimson/25 disabled:opacity-50"
              >
                {t("resetCta")}
              </button>
            </section>

            {statusMessage && (
              <div className="rounded-md border border-border bg-secondary p-2.5 font-telemetry text-[11px] break-all text-muted-foreground">
                {statusMessage}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
