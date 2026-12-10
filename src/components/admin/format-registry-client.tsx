"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Database,
  ShieldAlert,
  Sparkles,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SAMPLE_FUTURE_REGULATION_JSON } from "@/lib/governance/format-registry";

export interface AdminRegulationRow {
  id: string;
  code: string;
  name: string;
  battle_format: string;
  level_cap: number;
  max_restricted_per_team: number;
  starts_at: string;
  ends_at: string | null;
  is_active: boolean;
  is_public_v1: boolean;
  legalSpeciesCount: number;
}

export interface AdminGimmickRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  is_public_v1: boolean;
  max_per_roster: number;
}

interface FormatRegistryClientProps {
  regulations: AdminRegulationRow[];
  gimmicks: AdminGimmickRow[];
}

export function FormatRegistryClient({
  regulations,
  gimmicks,
}: FormatRegistryClientProps) {
  const router = useRouter();
  const [jsonText, setJsonText] = React.useState(() =>
    JSON.stringify(SAMPLE_FUTURE_REGULATION_JSON, null, 2)
  );
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handleUploadRegulation = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonText);
      } catch {
        setFeedback({ ok: false, message: "Invalid JSON syntax in editor." });
        return;
      }

      const res = await fetch("/api/admin/format-registry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        code?: string;
        legalSpeciesCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({
          ok: false,
          message: json.error ?? `Upload failed (${res.status}).`,
        });
      } else {
        setFeedback({
          ok: true,
          message: `Published regulation "${json.code}" with ${json.legalSpeciesCount} legal species.`,
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleGimmick = async (gimmick: AdminGimmickRow) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/format-registry", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "gimmick",
          gimmickSlug: gimmick.slug,
          is_public_v1: !gimmick.is_public_v1,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, message: json.error ?? "Toggle failed." });
      } else {
        setFeedback({
          ok: true,
          message: `Updated gimmick "${gimmick.slug}" is_public_v1 = ${!gimmick.is_public_v1}.`,
        });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-5">
        <div>
          <div className="flex items-center gap-2">
            <Database className="size-4 text-gold" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-info">
              PLATFORM ADMIN FORMAT REGISTRY · ZERO-DEPLOY UPDATES
            </span>
          </div>
          <h1 className="mt-1 font-broadcast-heading text-2xl font-bold tracking-wide text-foreground">
            Regulation Pools &amp; Mechanic Quarantine Console
          </h1>
        </div>
        <span className="font-telemetry text-xs text-muted-foreground">
          {regulations.length} REGULATIONS · {gimmicks.length} GIMMICKS
        </span>
      </section>

      {feedback && (
        <div
          data-testid="admin-registry-feedback"
          className={
            feedback.ok
              ? "flex items-center gap-2 rounded-sm border border-emerald/40 bg-emerald/15 px-3 py-2 text-xs text-emerald"
              : "flex items-center gap-2 rounded-sm border border-crimson/40 bg-crimson/15 px-3 py-2 text-xs text-crimson"
          }
        >
          {feedback.ok ? (
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* JSON Regulation Uploader */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
            Upload or Update Official Regulation JSON
          </h2>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              setJsonText(JSON.stringify(SAMPLE_FUTURE_REGULATION_JSON, null, 2))
            }
          >
            Reset Sample Reg M-E JSON
          </Button>
        </div>

        <textarea
          rows={12}
          data-testid="admin-regulation-json-input"
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          className="w-full rounded-sm border border-border bg-secondary px-3 py-2 font-telemetry text-xs text-foreground"
        />

        <div className="mt-3 flex justify-end">
          <Button
            type="button"
            size="sm"
            data-testid="upload-regulation-json-btn"
            disabled={busy}
            onClick={handleUploadRegulation}
            className="bg-crimson text-white hover:bg-crimson/90"
          >
            <Upload className="size-3.5" aria-hidden="true" />
            Publish Regulation Pool
          </Button>
        </div>
      </section>

      {/* Active & Uploaded Regulations Table */}
      <section className="rounded-md border border-border bg-card p-5">
        <h2 className="mb-3 font-broadcast-heading text-lg font-bold text-foreground">
          Registered Competitive Regulations
        </h2>
        <div
          data-testid="admin-regulations-list"
          className="flex flex-col gap-2"
        >
          {regulations.map((reg) => (
            <div
              key={reg.id}
              data-testid={`admin-reg-row-${reg.code}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-secondary px-3.5 py-2.5 text-xs"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-telemetry font-bold text-gold">
                    {reg.code}
                  </span>
                  <span className="font-semibold text-foreground">
                    {reg.name}
                  </span>
                </div>
                <div className="mt-0.5 font-telemetry text-[11px] text-muted-foreground">
                  {reg.battle_format} · LVL {reg.level_cap} · Restricted Cap:{" "}
                  {reg.max_restricted_per_team} · Legal Pool:{" "}
                  {reg.legalSpeciesCount}
                </div>
              </div>
              <span
                className={
                  reg.is_public_v1
                    ? "rounded-sm border border-emerald/40 bg-emerald/15 px-2 py-0.5 font-telemetry text-[10px] font-bold uppercase text-emerald"
                    : "rounded-sm border border-border bg-card px-2 py-0.5 font-telemetry text-[10px] font-bold uppercase text-muted-foreground"
                }
              >
                {reg.is_public_v1 ? "PUBLIC V1" : "HIDDEN"}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Gimmick Quarantine Flags (is_public_v1) */}
      <section className="rounded-md border border-border bg-card p-5">
        <div className="mb-3 flex items-center gap-2">
          <Sparkles className="size-4 text-gold" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-lg font-bold text-foreground">
            Battle Gimmick Quarantine Flags (`is_public_v1`)
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {gimmicks.map((g) => (
            <div
              key={g.id}
              data-testid={`gimmick-row-${g.slug}`}
              className="flex items-center justify-between gap-3 rounded-sm border border-border bg-secondary px-3.5 py-2.5 text-xs"
            >
              <div>
                <div className="font-semibold text-foreground">{g.name}</div>
                <div className="font-telemetry text-[11px] text-muted-foreground">
                  {g.slug} · is_public_v1:{" "}
                  <strong
                    data-testid={`gimmick-flag-${g.slug}`}
                    className={g.is_public_v1 ? "text-emerald" : "text-crimson"}
                  >
                    {String(g.is_public_v1)}
                  </strong>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid={`toggle-gimmick-${g.slug}`}
                disabled={busy}
                onClick={() => handleToggleGimmick(g)}
              >
                {g.is_public_v1 ? "Quarantine (Hide)" : "Expose in v1"}
              </Button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
