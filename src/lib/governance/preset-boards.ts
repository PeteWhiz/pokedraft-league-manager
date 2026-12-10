import { z } from "zod";
import {
  ECONOMY_MODES,
  serializeCanonicalJson,
  sha256Hex,
} from "@/lib/governance/league-config";

export const PRESET_LIFECYCLE_STATES = [
  "draft",
  "published",
  "archived",
] as const;

export type PresetLifecycleState = (typeof PRESET_LIFECYCLE_STATES)[number];

const uuidRegex =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const presetEntryInputSchema = z.object({
  species_id: z.string().regex(uuidRegex, "Invalid species UUID"),
  point_cost: z.number().int().min(0).max(500),
  tier_label: z.string().trim().min(1).max(8).default("B"),
  is_banned: z.boolean().default(false),
  notes: z.string().max(200).optional(),
});

export const createPresetBoardSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(80),
  slug: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug must contain lowercase letters, numbers, and hyphens"
    ),
  description: z.string().max(400).default(""),
  regulation_code: z.string().min(1).default("champions_reg_md"),
  economy_model: z.enum(ECONOMY_MODES).default("point_budget"),
  default_budget: z.number().int().min(0).max(500).default(100),
  entries: z.array(presetEntryInputSchema).min(1).max(400),
});

export type PresetEntryInput = z.infer<typeof presetEntryInputSchema>;
export type CreatePresetBoardInput = z.infer<typeof createPresetBoardSchema>;

/**
 * Validates allowed 3-stage preset lifecycle transitions:
 * draft -> published | archived
 * published -> archived (never reverts to draft!)
 * archived -> (immutable)
 */
export function isValidPresetLifecycleTransition(
  fromState: PresetLifecycleState,
  toState: PresetLifecycleState
): boolean {
  if (fromState === "draft") {
    return toState === "draft" || toState === "published" || toState === "archived";
  }
  if (fromState === "published") {
    return toState === "archived";
  }
  return false;
}

/**
 * Deterministic SHA-256 content digest over sorted preset board entries + metadata.
 */
export function computePresetContentHash(params: {
  regulationCode: string;
  economyModel: string;
  defaultBudget: number;
  entries: readonly PresetEntryInput[];
}): string {
  const sortedEntries = [...params.entries]
    .map((e) => ({
      species_id: e.species_id,
      point_cost: e.point_cost,
      tier_label: e.tier_label,
      is_banned: e.is_banned,
    }))
    .sort((a, b) => a.species_id.localeCompare(b.species_id));

  return sha256Hex(
    serializeCanonicalJson({
      regulation_code: params.regulationCode,
      economy_model: params.economyModel,
      default_budget: params.defaultBudget,
      entries: sortedEntries,
    })
  );
}
