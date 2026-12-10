/**
 * Pure Deterministic RFC 4180 CSV & Google Sheets Two-Way Roster / Draft Board Pipeline.
 * Zero I/O, zero network calls, zero `Date.now()`.
 */

import { z } from "zod";
import type { StandingsRow } from "@/lib/engine/tiebreakers";

export interface CsvBoardEntry {
  species_slug: string;
  name_en?: string;
  point_cost: number;
  tier_label: string;
  utility_tags?: string[];
  is_mega?: boolean;
}

export interface CsvRosterEntry {
  team_name: string;
  species_slug: string;
  point_cost: number;
  tier_label?: string | null;
  acquisition_source?: string;
}

export interface CsvRowError {
  rowNumber: number;
  field: string;
  message: string;
}

const VALID_TIERS = ["S", "A", "B", "C", "D"] as const;

const draftBoardCsvRowSchema = z.object({
  species_slug: z
    .string()
    .trim()
    .min(1, "species_slug is required")
    .regex(/^[a-z0-9-]+$/, "species_slug must be lowercase alphanumeric/hyphens"),
  point_cost: z
    .number()
    .int("point_cost must be an integer")
    .min(0, "point_cost must be >= 0")
    .max(500, "point_cost must be <= 500"),
  tier_label: z.enum(VALID_TIERS),
  utility_tags: z.array(z.string()).default([]),
});

const rosterCsvRowSchema = z.object({
  team_name: z.string().trim().min(1, "team_name is required").max(80),
  species_slug: z
    .string()
    .trim()
    .min(1, "species_slug is required")
    .regex(/^[a-z0-9-]+$/, "species_slug must be lowercase alphanumeric/hyphens"),
  point_cost: z
    .number()
    .int("point_cost must be an integer")
    .min(0, "point_cost must be >= 0")
    .max(500, "point_cost must be <= 500"),
  tier_label: z.string().trim().optional(),
});

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serializes a 2D matrix into strict RFC 4180 CSV (CRLF line endings).
 */
export function serializeRfc4180Csv(
  rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null | undefined>>
): string {
  return rows
    .map((row) => row.map(escapeCsvCell).join(","))
    .join("\r\n");
}

/**
 * Parses RFC 4180 CSV text handling UTF-8 BOM, quoted commas,
 * escaped quotes (`""`), and CRLF/LF newlines.
 */
export function parseRfc4180Csv(rawText: string): string[][] {
  const input = rawText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r") {
      if (input[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else if (ch === "\n") {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter(
    (r) => r.length > 1 || (r.length === 1 && r[0].trim().length > 0)
  );
}

export function exportDraftBoardCsv(entries: readonly CsvBoardEntry[]): string {
  const header = [
    "species_slug",
    "name_en",
    "point_cost",
    "tier_label",
    "is_mega",
    "utility_tags",
  ];
  const body = entries.map((e) => [
    e.species_slug,
    e.name_en ?? e.species_slug,
    e.point_cost,
    e.tier_label,
    e.is_mega ? "true" : "false",
    (e.utility_tags ?? []).join("|"),
  ]);
  return serializeRfc4180Csv([header, ...body]);
}

export function exportStandingsCsv(standings: readonly StandingsRow[]): string {
  const header = [
    "rank",
    "team_name",
    "wins",
    "losses",
    "ties",
    "byes",
    "match_points",
    "game_diff",
    "owp",
    "oowp",
    "ko_diff",
    "clinch_badge",
  ];
  const body = standings.map((s) => [
    s.rank,
    s.teamName,
    s.wins,
    s.losses,
    s.ties,
    s.byes,
    s.matchPoints,
    s.gameDiff,
    s.owp.toFixed(4),
    s.oowp.toFixed(4),
    s.effectiveKoDiff,
    s.clinchBadge ?? "",
  ]);
  return serializeRfc4180Csv([header, ...body]);
}

export function exportRostersCsv(entries: readonly CsvRosterEntry[]): string {
  const header = [
    "team_name",
    "species_slug",
    "point_cost",
    "tier_label",
    "acquisition_source",
  ];
  const body = entries.map((e) => [
    e.team_name,
    e.species_slug,
    e.point_cost,
    e.tier_label ?? "",
    e.acquisition_source ?? "draft",
  ]);
  return serializeRfc4180Csv([header, ...body]);
}

export function parseDraftBoardCsvImport(
  csvText: string,
  legalSpeciesSlugs?: ReadonlySet<string>
): {
  ok: boolean;
  rows: CsvBoardEntry[];
  errors: CsvRowError[];
} {
  const matrix = parseRfc4180Csv(csvText);
  if (matrix.length < 2) {
    return {
      ok: false,
      rows: [],
      errors: [
        {
          rowNumber: 1,
          field: "header",
          message: "CSV must include header row and at least one species row.",
        },
      ],
    };
  }

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const idxSlug = headers.indexOf("species_slug");
  const idxCost = headers.indexOf("point_cost");
  const idxTier = headers.indexOf("tier_label");
  const idxTags = headers.indexOf("utility_tags");
  const idxName = headers.indexOf("name_en");
  const idxMega = headers.indexOf("is_mega");

  const errors: CsvRowError[] = [];
  if (idxSlug === -1 || idxCost === -1 || idxTier === -1) {
    return {
      ok: false,
      rows: [],
      errors: [
        {
          rowNumber: 1,
          field: "header",
          message:
            "Required headers missing: species_slug, point_cost, tier_label.",
        },
      ],
    };
  }

  const rows: CsvBoardEntry[] = [];
  const seenSlugs = new Set<string>();

  for (let r = 1; r < matrix.length; r += 1) {
    const raw = matrix[r];
    const rowNumber = r + 1;
    const rawSlug = (raw[idxSlug] ?? "").trim().toLowerCase();
    const rawCostStr = (raw[idxCost] ?? "").trim();
    const rawCost = Number(rawCostStr);
    const rawTier = (raw[idxTier] ?? "").trim().toUpperCase();
    const rawTags =
      idxTags >= 0 && raw[idxTags]
        ? raw[idxTags]
            .split(/[|,]/)
            .map((t) => t.trim())
            .filter(Boolean)
        : [];

    if (!rawCostStr || Number.isNaN(rawCost)) {
      errors.push({
        rowNumber,
        field: "point_cost",
        message: `Invalid numeric point_cost "${rawCostStr}".`,
      });
      continue;
    }

    const parsed = draftBoardCsvRowSchema.safeParse({
      species_slug: rawSlug,
      point_cost: rawCost,
      tier_label: rawTier,
      utility_tags: rawTags,
    });

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({
          rowNumber,
          field: String(issue.path[0] ?? "row"),
          message: issue.message,
        });
      }
      continue;
    }

    if (seenSlugs.has(parsed.data.species_slug)) {
      errors.push({
        rowNumber,
        field: "species_slug",
        message: `Duplicate species_slug "${parsed.data.species_slug}".`,
      });
      continue;
    }

    if (legalSpeciesSlugs && !legalSpeciesSlugs.has(parsed.data.species_slug)) {
      errors.push({
        rowNumber,
        field: "species_slug",
        message: `Species "${parsed.data.species_slug}" is not legal in target regulation.`,
      });
      continue;
    }

    seenSlugs.add(parsed.data.species_slug);
    rows.push({
      species_slug: parsed.data.species_slug,
      name_en: idxName >= 0 ? raw[idxName]?.trim() || undefined : undefined,
      point_cost: parsed.data.point_cost,
      tier_label: parsed.data.tier_label,
      is_mega:
        idxMega >= 0
          ? raw[idxMega]?.trim().toLowerCase() === "true"
          : undefined,
      utility_tags: parsed.data.utility_tags,
    });
  }

  return {
    ok: errors.length === 0 && rows.length > 0,
    rows,
    errors,
  };
}

export function parseRosterCsvImport(csvText: string): {
  ok: boolean;
  rows: CsvRosterEntry[];
  errors: CsvRowError[];
} {
  const matrix = parseRfc4180Csv(csvText);
  if (matrix.length < 2) {
    return {
      ok: false,
      rows: [],
      errors: [
        {
          rowNumber: 1,
          field: "header",
          message: "CSV must contain a header row and at least one roster row.",
        },
      ],
    };
  }

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const idxTeam = headers.indexOf("team_name");
  const idxSlug = headers.indexOf("species_slug");
  const idxCost = headers.indexOf("point_cost");
  const idxTier = headers.indexOf("tier_label");

  if (idxTeam === -1 || idxSlug === -1 || idxCost === -1) {
    return {
      ok: false,
      rows: [],
      errors: [
        {
          rowNumber: 1,
          field: "header",
          message:
            "Required headers missing: team_name, species_slug, point_cost.",
        },
      ],
    };
  }

  const errors: CsvRowError[] = [];
  const rows: CsvRosterEntry[] = [];

  for (let r = 1; r < matrix.length; r += 1) {
    const raw = matrix[r];
    const rowNumber = r + 1;
    const rawCost = Number((raw[idxCost] ?? "").trim());
    if (Number.isNaN(rawCost)) {
      errors.push({
        rowNumber,
        field: "point_cost",
        message: "point_cost must be numeric.",
      });
      continue;
    }

    const parsed = rosterCsvRowSchema.safeParse({
      team_name: raw[idxTeam] ?? "",
      species_slug: (raw[idxSlug] ?? "").trim().toLowerCase(),
      point_cost: rawCost,
      tier_label: idxTier >= 0 ? raw[idxTier]?.trim() : undefined,
    });

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({
          rowNumber,
          field: String(issue.path[0] ?? "row"),
          message: issue.message,
        });
      }
      continue;
    }

    rows.push(parsed.data);
  }

  return {
    ok: errors.length === 0 && rows.length > 0,
    rows,
    errors,
  };
}
