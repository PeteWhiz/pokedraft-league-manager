import { z } from "zod";
import {
  DEFAULT_LEAGUE_ACCENT,
  normalizeHex,
  resolveLeagueAccentPair,
} from "@/lib/theme/league-accent";

/**
 * PDLM League Configuration Schema, Canonical JSON Serializer,
 * Pool-Size Math Validator, and Deterministic SHA-256 Ruleset Hasher.
 *
 * Strictly enforces:
 * - Pokémon Champions Regulation Set M-D as native v1 target
 * - Legacy battle gimmick quarantine (only is_public_v1 = TRUE gimmicks permitted)
 * - Deterministic key-sorted canonical JSON for cryptographic ruleset_hash parity
 */

export const PUBLIC_V1_GIMMICKS = ["mega_evolution"] as const;
export const QUARANTINED_LEGACY_GIMMICKS = [
  "terastallization",
  "dynamax",
  "z_moves",
] as const;

export const ECONOMY_MODES = [
  "point_budget",
  "tier_slot",
  "open",
  "auction",
] as const;

export const DRAFT_ORDER_TYPES = [
  "snake",
  "linear",
  "3rr",
  "custom",
] as const;

export const TIMEOUT_FALLBACK_MODES = [
  "auto_queue_then_bpa",
  "skip_pick",
] as const;

export const ODD_COACH_BYE_MODES = [
  "rotate_bye_round",
  "ghost_slot_disabled",
] as const;

export const SCHEDULE_FORMATS = [
  "round_robin",
  "swiss",
  "conferences",
] as const;

export const MATCH_FORMATS = ["bo1", "bo3", "bo5"] as const;

export const SCORING_MODELS = [
  "standard_wl",
  "play_pokemon_3_1_0",
  "weighted_bo3",
] as const;

export const TIEBREAKER_KEYS = [
  "game_diff",
  "h2h",
  "swiss_owp",
  "swiss_oowp",
  "ko_diff",
  "play_in",
] as const;

export const WAIVER_SYSTEMS = [
  "fab",
  "rolling_priority",
  "free_agency",
] as const;

export const DEFAULT_TIEBREAKER_CASCADE: readonly (typeof TIEBREAKER_KEYS)[number][] =
  ["game_diff", "h2h", "swiss_owp", "swiss_oowp", "ko_diff", "play_in"];

// Step 1: Format & Mechanics
export const formatMechanicsSchema = z.object({
  regulation_code: z.string().min(1).default("champions_reg_md"),
  enforce_active_date_window: z.boolean().default(true),
  level_50_auto_adjust: z.boolean().default(true),
  species_clause: z.boolean().default(true),
  item_clause: z.boolean().default(true),
  enabled_gimmick_slugs: z
    .array(z.string())
    .default(["mega_evolution"])
    .refine(
      (slugs) =>
        slugs.every(
          (slug) =>
            !(QUARANTINED_LEGACY_GIMMICKS as readonly string[]).includes(slug)
        ),
      {
        message:
          "Legacy battle mechanics (Terastallization, Dynamax, Z-Moves) are quarantined in v1.",
      }
    ),
});

// Step 2: Conferences & Divisions
export const conferencesDivisionsSchema = z
  .object({
    conference_count: z.number().int().min(1).max(4).default(1),
    division_count: z.number().int().min(1).max(16).default(2),
    inter_conference_weight: z.number().min(0).max(1).default(0.25),
    division_winner_seeding_priority: z.boolean().default(true),
  })
  .refine((data) => data.division_count >= data.conference_count, {
    message: "Division count must be greater than or equal to conference count.",
    path: ["division_count"],
  });

// Step 3: Draft Economy & Roster Size
export const draftEconomySchema = z
  .object({
    economy_mode: z.enum(ECONOMY_MODES).default("point_budget"),
    point_budget_cap: z.number().int().min(0).max(500).default(100),
    min_roster_size: z.number().int().min(6).max(12).default(8),
    max_roster_size: z.number().int().min(6).max(12).default(10),
    active_gameday_squad_size: z.number().int().min(4).max(6).default(6),
    captain_slot_cap: z.number().int().min(0).max(4).default(1),
  })
  .refine((data) => data.max_roster_size >= data.min_roster_size, {
    message: "Max roster size must be greater than or equal to min roster size.",
    path: ["max_roster_size"],
  })
  .refine((data) => data.active_gameday_squad_size <= data.min_roster_size, {
    message: "Active game-day squad size cannot exceed minimum roster size.",
    path: ["active_gameday_squad_size"],
  });

// Step 4: Draft Order & Clocks
export const draftOrderClocksSchema = z.object({
  planned_coach_count: z.number().int().min(4).max(32).default(16),
  draft_order_type: z.enum(DRAFT_ORDER_TYPES).default("snake"),
  live_pick_clock_seconds: z.number().int().min(15).max(600).default(120),
  async_pick_window_hours: z.number().int().min(1).max(48).default(8),
  chess_bank_timer_seconds: z.number().int().min(0).max(3600).default(600),
  timeout_fallback_behavior: z
    .enum(TIMEOUT_FALLBACK_MODES)
    .default("auto_queue_then_bpa"),
  odd_coach_bye_handling: z
    .enum(ODD_COACH_BYE_MODES)
    .default("rotate_bye_round"),
});

// Step 5: Season Schedule Topology
export const scheduleTopologySchema = z.object({
  schedule_format: z.enum(SCHEDULE_FORMATS).default("round_robin"),
  regular_season_rounds: z.number().int().min(1).max(31).default(7),
  match_format: z.enum(MATCH_FORMATS).default("bo3"),
  playoff_qualifier_count: z.number().int().min(2).max(16).default(4),
  play_in_bracket_enabled: z.boolean().default(false),
});

// Step 6: Scoring & Tiebreaker Cascade
export const scoringTiebreakersSchema = z.object({
  scoring_model: z.enum(SCORING_MODELS).default("weighted_bo3"),
  tiebreaker_cascade: z
    .array(z.enum(TIEBREAKER_KEYS))
    .min(1)
    .max(6)
    .default([...DEFAULT_TIEBREAKER_CASCADE])
    .refine((arr) => new Set(arr).size === arr.length, {
      message: "Tiebreaker cascade cannot contain duplicate criteria.",
    }),
  three_way_h2h_mini_league: z.boolean().default(true),
  swiss_owp_exclude_byes: z.boolean().default(true),
  indirect_ko_attribution: z.boolean().default(false),
});

// Step 7: Roster Governance & Waivers
export const rosterGovernanceSchema = z.object({
  waiver_system: z.enum(WAIVER_SYSTEMS).default("fab"),
  fab_budget: z.number().int().min(0).max(500).default(100),
  trade_deadline_round: z.number().int().min(0).max(31).default(5),
  mid_season_drop_add_limit: z.number().int().min(0).max(20).default(3),
  is_playing_commissioner: z.boolean().default(true),
});

// Step 8: White-Label Branding & Identity
export const leagueBrandingSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "League name must be at least 3 characters.")
    .max(80, "League name must be 80 characters or fewer."),
  slug: z
    .string()
    .trim()
    .min(3, "League slug must be at least 3 characters.")
    .max(64, "League slug must be 64 characters or fewer.")
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug must contain only lowercase letters, numbers, and hyphens."
    ),
  description: z.string().max(400).default(""),
  visibility: z.enum(["private", "unlisted", "public"]).default("private"),
  accent_color: z
    .string()
    .regex(
      /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/,
      "Accent color must be a valid hex code."
    )
    .default(DEFAULT_LEAGUE_ACCENT),
  commissioner_team_name: z
    .string()
    .trim()
    .min(2, "Team name must be at least 2 characters.")
    .max(60)
    .default("Commissioner Desk"),
});

/**
 * Complete 28+ toggle ruleset configuration stored in `leagues.config`
 * and cryptographically hashed into `leagues.ruleset_hash`.
 */
export const leagueRulesetConfigSchema = z
  .object({
    schema_version: z.literal("pdlm.ruleset.v1").default("pdlm.ruleset.v1"),
    format: formatMechanicsSchema,
    structure: conferencesDivisionsSchema,
    economy: draftEconomySchema,
    draft: draftOrderClocksSchema,
    schedule: scheduleTopologySchema,
    scoring: scoringTiebreakersSchema,
    governance: rosterGovernanceSchema,
  })
  .refine(
    (cfg) =>
      cfg.schedule.playoff_qualifier_count <= cfg.draft.planned_coach_count,
    {
      message:
        "Playoff qualifier count cannot exceed the planned number of coaches.",
      path: ["schedule", "playoff_qualifier_count"],
    }
  )
  .refine(
    (cfg) =>
      cfg.governance.trade_deadline_round <= cfg.schedule.regular_season_rounds,
    {
      message: "Trade deadline round cannot exceed regular season round count.",
      path: ["governance", "trade_deadline_round"],
    }
  );

export const createLeaguePayloadSchema = z.object({
  branding: leagueBrandingSchema,
  config: leagueRulesetConfigSchema,
});

export type LeagueRulesetConfig = z.infer<typeof leagueRulesetConfigSchema>;
export type LeagueBranding = z.infer<typeof leagueBrandingSchema>;
export type CreateLeaguePayload = z.infer<typeof createLeaguePayloadSchema>;

export function createDefaultLeagueConfig(): LeagueRulesetConfig {
  return leagueRulesetConfigSchema.parse({
    schema_version: "pdlm.ruleset.v1",
    format: {},
    structure: {},
    economy: {},
    draft: {},
    schedule: {},
    scoring: {},
    governance: {},
  });
}

export function createDefaultLeagueBranding(): LeagueBranding {
  return {
    name: "",
    slug: "",
    description: "",
    visibility: "private",
    accent_color: DEFAULT_LEAGUE_ACCENT,
    commissioner_team_name: "Crimson Vanguard",
  };
}

export interface PoolMathValidationResult {
  valid: boolean;
  coachCount: number;
  maxRosterSize: number;
  requiredSpecies: number;
  legalSpeciesCount: number;
  margin: number;
  error?: string;
}

/**
 * Validates that the regulation's legal species pool can support the league's
 * maximum roster demand (`coaches * max_roster_size <= legal_species_count`).
 */
export function validatePoolMath(
  coachCount: number,
  maxRosterSize: number,
  legalSpeciesCount: number
): PoolMathValidationResult {
  const requiredSpecies = coachCount * maxRosterSize;
  const margin = legalSpeciesCount - requiredSpecies;

  if (coachCount < 4 || maxRosterSize < 6) {
    return {
      valid: false,
      coachCount,
      maxRosterSize,
      requiredSpecies,
      legalSpeciesCount,
      margin,
      error: "League requires at least 4 coaches and max roster size >= 6.",
    };
  }

  if (requiredSpecies > legalSpeciesCount) {
    return {
      valid: false,
      coachCount,
      maxRosterSize,
      requiredSpecies,
      legalSpeciesCount,
      margin,
      error: `Pool underflow: ${coachCount} coaches × ${maxRosterSize} max roster slots requires ${requiredSpecies} unique species, but only ${legalSpeciesCount} legal species exist in this regulation.`,
    };
  }

  return {
    valid: true,
    coachCount,
    maxRosterSize,
    requiredSpecies,
    legalSpeciesCount,
    margin,
  };
}

/**
 * Clamps a league's custom branding accent color for WCAG AA (>= 4.5:1)
 * compliance against both Broadcast Dark (#0B0D12) and Broadcast Light (#FFFFFF).
 */
export function normalizeAndClampLeagueAccent(hexInput: string) {
  const normalized = normalizeHex(hexInput);
  return resolveLeagueAccentPair(normalized);
}

/**
 * Deterministic canonical JSON serializer:
 * - Recursively sorts all object keys lexicographically (UTF-16 code units)
 * - Preserves array ordering (e.g. tiebreaker_cascade priority)
 * - Strips undefined values
 * - Produces zero extraneous whitespace
 */
function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const entry = record[key];
    if (entry !== undefined) {
      sorted[key] = canonicalizeValue(entry);
    }
  }
  return sorted;
}

export function serializeCanonicalJson(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

// Pure FIPS 180-4 SHA-256 implementation (isomorphic across Browser, Edge, and Node)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Generates the deterministic SHA-256 ruleset hash from a validated LeagueRulesetConfig.
 */
export function computeRulesetHash(config: LeagueRulesetConfig): string {
  const canonical = serializeCanonicalJson(config);
  return sha256Hex(canonical);
}

export interface ToggleSummaryItem {
  index: number;
  step: number;
  key: string;
  label: string;
  value: string;
}

/**
 * Produces a deterministic ordered audit summary of all configured league toggles
 * for Step 8 review prior to engaging the cryptographic lock.
 */
export function summarizeLeagueToggles(
  config: LeagueRulesetConfig
): ToggleSummaryItem[] {
  const items: Omit<ToggleSummaryItem, "index">[] = [
    // Step 1
    {
      step: 1,
      key: "regulation_code",
      label: "Regulation",
      value: config.format.regulation_code,
    },
    {
      step: 1,
      key: "enforce_active_date_window",
      label: "Active Date Window",
      value: String(config.format.enforce_active_date_window),
    },
    {
      step: 1,
      key: "level_50_auto_adjust",
      label: "Level 50 Auto-Adjust",
      value: String(config.format.level_50_auto_adjust),
    },
    {
      step: 1,
      key: "species_clause",
      label: "Species Clause",
      value: String(config.format.species_clause),
    },
    {
      step: 1,
      key: "item_clause",
      label: "Item Clause",
      value: String(config.format.item_clause),
    },
    {
      step: 1,
      key: "enabled_gimmick_slugs",
      label: "Enabled Gimmicks",
      value: config.format.enabled_gimmick_slugs.join(", ") || "none",
    },
    // Step 2
    {
      step: 2,
      key: "conference_count",
      label: "Conferences",
      value: String(config.structure.conference_count),
    },
    {
      step: 2,
      key: "division_count",
      label: "Divisions",
      value: String(config.structure.division_count),
    },
    {
      step: 2,
      key: "inter_conference_weight",
      label: "Inter-Conference Weight",
      value: config.structure.inter_conference_weight.toFixed(2),
    },
    {
      step: 2,
      key: "division_winner_seeding_priority",
      label: "Division Winner Priority",
      value: String(config.structure.division_winner_seeding_priority),
    },
    // Step 3
    {
      step: 3,
      key: "economy_mode",
      label: "Draft Economy",
      value: config.economy.economy_mode,
    },
    {
      step: 3,
      key: "point_budget_cap",
      label: "Point Budget Cap",
      value: `${config.economy.point_budget_cap} PTS`,
    },
    {
      step: 3,
      key: "roster_size_range",
      label: "Min / Max Roster Size",
      value: `${config.economy.min_roster_size}–${config.economy.max_roster_size}`,
    },
    {
      step: 3,
      key: "active_gameday_squad_size",
      label: "Active Game-Day Squad",
      value: String(config.economy.active_gameday_squad_size),
    },
    {
      step: 3,
      key: "captain_slot_cap",
      label: "Mega/Captain Slot Cap",
      value: String(config.economy.captain_slot_cap),
    },
    // Step 4
    {
      step: 4,
      key: "planned_coach_count",
      label: "Coach Capacity",
      value: `${config.draft.planned_coach_count}${
        config.draft.planned_coach_count % 2 === 1 ? " (Odd / Bye)" : ""
      }`,
    },
    {
      step: 4,
      key: "draft_order_type",
      label: "Draft Order",
      value: config.draft.draft_order_type,
    },
    {
      step: 4,
      key: "live_pick_clock_seconds",
      label: "Live Pick Clock",
      value: `${config.draft.live_pick_clock_seconds}s`,
    },
    {
      step: 4,
      key: "async_pick_window_hours",
      label: "Async Pick Window",
      value: `${config.draft.async_pick_window_hours}h`,
    },
    {
      step: 4,
      key: "chess_bank_timer_seconds",
      label: "Chess Bank Timer",
      value: `${config.draft.chess_bank_timer_seconds}s`,
    },
    {
      step: 4,
      key: "timeout_fallback_behavior",
      label: "Timeout Fallback",
      value: config.draft.timeout_fallback_behavior,
    },
    {
      step: 4,
      key: "odd_coach_bye_handling",
      label: "Odd-Coach Bye Policy",
      value: config.draft.odd_coach_bye_handling,
    },
    // Step 5
    {
      step: 5,
      key: "schedule_format",
      label: "Schedule Topology",
      value: config.schedule.schedule_format,
    },
    {
      step: 5,
      key: "regular_season_rounds",
      label: "Regular Season Rounds",
      value: String(config.schedule.regular_season_rounds),
    },
    {
      step: 5,
      key: "match_format",
      label: "Match Format",
      value: config.schedule.match_format.toUpperCase(),
    },
    {
      step: 5,
      key: "playoff_qualifier_count",
      label: "Playoff Qualifiers",
      value: String(config.schedule.playoff_qualifier_count),
    },
    {
      step: 5,
      key: "play_in_bracket_enabled",
      label: "Play-In Bracket",
      value: String(config.schedule.play_in_bracket_enabled),
    },
    // Step 6
    {
      step: 6,
      key: "scoring_model",
      label: "Scoring Model",
      value: config.scoring.scoring_model,
    },
    {
      step: 6,
      key: "tiebreaker_cascade",
      label: "Tiebreaker Cascade",
      value: config.scoring.tiebreaker_cascade.join(" → "),
    },
    {
      step: 6,
      key: "three_way_h2h_mini_league",
      label: "3-Way H2H Mini-League",
      value: String(config.scoring.three_way_h2h_mini_league),
    },
    {
      step: 6,
      key: "swiss_owp_exclude_byes",
      label: "Swiss OWP Exclude Byes",
      value: String(config.scoring.swiss_owp_exclude_byes),
    },
    {
      step: 6,
      key: "indirect_ko_attribution",
      label: "Indirect KO Attribution",
      value: String(config.scoring.indirect_ko_attribution),
    },
    // Step 7
    {
      step: 7,
      key: "waiver_system",
      label: "Waiver System",
      value: config.governance.waiver_system,
    },
    {
      step: 7,
      key: "fab_budget",
      label: "FAB Budget",
      value: String(config.governance.fab_budget),
    },
    {
      step: 7,
      key: "trade_deadline_round",
      label: "Trade Deadline Round",
      value: `Round ${config.governance.trade_deadline_round}`,
    },
    {
      step: 7,
      key: "mid_season_drop_add_limit",
      label: "Mid-Season Drop/Add Cap",
      value: String(config.governance.mid_season_drop_add_limit),
    },
    {
      step: 7,
      key: "is_playing_commissioner",
      label: "Playing Commissioner",
      value: String(config.governance.is_playing_commissioner),
    },
  ];

  return items.map((item, idx) => ({ index: idx + 1, ...item }));
}
