"use client";

import * as React from "react";
import { CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  exportLeagueBoardCsvAction,
  exportLeagueStandingsCsvAction,
  validateLeagueCsvImportAction,
} from "@/app/[locale]/(desktop)/leagues/[id]/governance/csv-actions";
import type { CsvRowError } from "@/lib/integrations/sheets-csv";

interface CsvSheetsPanelProps {
  leagueId: string;
}

function triggerCsvDownload(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function CsvSheetsPanel({ leagueId }: CsvSheetsPanelProps) {
  const [csvText, setCsvText] = React.useState(
    "species_slug,point_cost,tier_label,utility_tags\nincineroar,16,S,Intimidate\nrillaboom,16,A,Grassy Surge"
  );
  const [busy, setBusy] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<CsvRowError[]>([]);

  const handleExportBoard = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await exportLeagueBoardCsvAction(leagueId);
      if (!res.ok) {
        setStatusMessage(res.error);
      } else {
        triggerCsvDownload(res.filename, res.csv);
        setStatusMessage(
          `Exported ${res.rowCount} species rows to ${res.filename}.`
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExportStandings = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await exportLeagueStandingsCsvAction(leagueId);
      if (!res.ok) {
        setStatusMessage(res.error);
      } else {
        triggerCsvDownload(res.filename, res.csv);
        setStatusMessage(
          `Exported ${res.rowCount} standing rows to ${res.filename}.`
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleValidateImport = async () => {
    setBusy(true);
    setStatusMessage(null);
    setErrors([]);
    try {
      const res = await validateLeagueCsvImportAction({ leagueId, csvText });
      if ("error" in res && res.error) {
        setStatusMessage(res.error);
        return;
      }
      if (res.ok) {
        setStatusMessage(
          `Validated ${res.rows.length} RFC 4180 CSV rows cleanly.${
            res.isRulesetLocked
              ? " (Board snapshot is locked post-draft; use Preset Library for new leagues.)"
              : ""
          }`
        );
      } else {
        const rowErrors = res.errors ?? [];
        setErrors(rowErrors);
        setStatusMessage(
          `CSV validation found ${rowErrors.length} row error(s).`
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      data-testid="csv-sheets-panel"
      className="rounded-md border border-border bg-card p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="size-4 text-emerald" aria-hidden="true" />
          <h2 className="font-broadcast-heading text-lg font-bold tracking-wide text-foreground">
            Google Sheets &amp; RFC 4180 CSV Sync
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="export-board-csv-btn"
            disabled={busy}
            onClick={handleExportBoard}
          >
            <Download className="size-3.5" aria-hidden="true" />
            Export Board CSV
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="export-standings-csv-btn"
            disabled={busy}
            onClick={handleExportStandings}
          >
            <Download className="size-3.5" aria-hidden="true" />
            Export Standings CSV
          </Button>
        </div>
      </div>

      <textarea
        rows={4}
        data-testid="csv-import-textarea"
        value={csvText}
        onChange={(e) => setCsvText(e.target.value)}
        className="w-full rounded-sm border border-border bg-secondary px-3 py-2 font-telemetry text-xs text-foreground"
      />

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="font-telemetry text-[11px] text-muted-foreground">
          Columns: species_slug, point_cost, tier_label (S/A/B/C/D), utility_tags
        </span>
        <Button
          type="button"
          size="sm"
          data-testid="validate-csv-import-btn"
          disabled={busy}
          onClick={handleValidateImport}
        >
          <Upload className="size-3.5" aria-hidden="true" />
          Validate Google Sheets CSV
        </Button>
      </div>

      {statusMessage && (
        <div className="mt-3 flex items-center gap-2 rounded-sm border border-border bg-secondary px-3 py-2 text-xs text-foreground">
          <CheckCircle2 className="size-4 text-emerald" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errors.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-xs text-crimson">
          {errors.map((err, idx) => (
            <li key={idx} className="font-telemetry">
              Row {err.rowNumber} ({err.field}): {err.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
