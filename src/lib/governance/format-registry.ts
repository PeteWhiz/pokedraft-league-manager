import { z } from "zod";

export const adminRegulationSpeciesSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-z0-9-]+$/, "Species slug must be lowercase alphanumeric/hyphens"),
  dex_number: z.number().int().min(1).max(2000).optional(),
  name_en: z.string().trim().min(1).max(80).optional(),
  type_primary: z.string().trim().min(1).default("Normal"),
  type_secondary: z.string().trim().nullable().optional(),
  is_mega: z.boolean().default(false),
  is_restricted: z.boolean().default(false),
  default_point_cost: z.number().int().min(0).max(500).default(10),
  default_tier: z.enum(["S", "A", "B", "C", "D"]).default("B"),
});

export const adminRegulationItemSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-z0-9-]+$/),
  name_en: z.string().trim().min(1).max(80),
  category: z.string().trim().default("held_item"),
  is_mega_stone: z.boolean().default(false),
  linked_species_slug: z.string().trim().nullable().optional(),
  is_public_v1: z.boolean().default(true),
});

export const adminRegulationMoveSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-z0-9-]+$/),
  name_en: z.string().trim().min(1).max(80),
  move_type: z.string().trim().min(1),
  category: z.enum(["physical", "special", "status"]),
  base_power: z.number().int().min(0).max(300).nullable().optional(),
  accuracy: z.number().int().min(1).max(100).nullable().optional(),
  pp: z.number().int().min(1).max(64).nullable().optional(),
  is_public_v1: z.boolean().default(true),
});

export const adminRegulationUploadSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3)
      .max(64)
      .regex(/^[a-z0-9_]+$/, "Regulation code must use lowercase snake_case"),
    name: z.string().trim().min(3).max(120),
    game_platform: z.string().trim().min(2).default("pokemon_champions"),
    battle_format: z
      .enum(["vgc_doubles", "singles_6v6", "singles_3v3", "doubles_6v6"])
      .default("vgc_doubles"),
    level_cap: z.number().int().min(1).max(100).default(50),
    species_clause: z.boolean().default(true),
    item_clause: z.boolean().default(true),
    max_restricted_per_team: z.number().int().min(0).max(6).default(0),
    starts_at: z.string().datetime(),
    ends_at: z.string().datetime().nullable().optional(),
    is_active: z.boolean().default(true),
    is_public_v1: z.boolean().default(true),
    active_gimmick_slug: z.string().trim().nullable().optional(),
    legal_species: z.array(adminRegulationSpeciesSchema).min(1).max(1500),
    items: z.array(adminRegulationItemSchema).optional().default([]),
    moves: z.array(adminRegulationMoveSchema).optional().default([]),
  })
  .refine(
    (data) => {
      if (!data.ends_at) return true;
      return new Date(data.ends_at).getTime() > new Date(data.starts_at).getTime();
    },
    {
      message: "ends_at must be strictly later than starts_at.",
      path: ["ends_at"],
    }
  );

export type AdminRegulationUploadInput = z.infer<
  typeof adminRegulationUploadSchema
>;

export const SAMPLE_FUTURE_REGULATION_JSON: AdminRegulationUploadInput = {
  code: "champions_reg_me",
  name: "Pokémon Champions Regulation Set M-E (Spring Invitational)",
  game_platform: "pokemon_champions",
  battle_format: "vgc_doubles",
  level_cap: 50,
  species_clause: true,
  item_clause: true,
  max_restricted_per_team: 1,
  starts_at: "2027-03-04T00:00:00Z",
  ends_at: "2027-06-03T23:59:59Z",
  is_active: true,
  is_public_v1: true,
  active_gimmick_slug: "mega_evolution",
  legal_species: [
    {
      slug: "incineroar",
      default_point_cost: 16,
      default_tier: "S",
      type_primary: "Fire",
      type_secondary: "Dark",
      is_mega: false,
      is_restricted: false,
    },
    {
      slug: "rillaboom",
      default_point_cost: 16,
      default_tier: "A",
      type_primary: "Grass",
      is_mega: false,
      is_restricted: false,
    },
    {
      slug: "amoonguss",
      default_point_cost: 14,
      default_tier: "A",
      type_primary: "Grass",
      type_secondary: "Poison",
      is_mega: false,
      is_restricted: false,
    },
    {
      slug: "charizard-mega-y",
      default_point_cost: 20,
      default_tier: "S",
      type_primary: "Fire",
      type_secondary: "Flying",
      is_mega: true,
      is_restricted: false,
    },
  ],
  items: [],
  moves: [],
};
