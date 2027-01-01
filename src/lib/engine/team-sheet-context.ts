import type { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  RosterSpeciesRef,
  TeamSheetValidationOptions,
} from "./team-sheet-validator";

type Supabase = Awaited<ReturnType<typeof createServerSupabaseClient>>;

interface TeamSheetLeague {
  id: string;
  regulation_id: string;
  config: unknown;
}

/**
 * Fetch the same rule snapshot for preview and server-action revalidation.
 * Uses the caller's normal Supabase session and RLS, never service credentials.
 * Query the regulation pool only for this roster to avoid the default row cap.
 * The general item/move catalog is supplemental and not a species learnset.
 */
export async function loadTeamSheetContext(
  supabase: Supabase,
  league: TeamSheetLeague,
  memberId: string,
): Promise<TeamSheetValidationOptions | null> {
  const [roster, regulation, items, moves] = await Promise.all([
    supabase
      .from("rosters")
      .select(
        "species_id, species_catalog ( id, slug, name_en, dex_number, base_species_slug, is_mega, is_restricted, base_stats, abilities, type_primary, type_secondary )"
      )
      .eq("league_id", league.id)
      .eq("member_id", memberId)
      .eq("is_active", true),
    supabase
      .from("regulations")
      .select("name, level_cap, species_clause, item_clause, max_restricted_per_team, rules_metadata")
      .eq("id", league.regulation_id)
      .single(),
    supabase
      .from("items_catalog")
      .select("slug, name_en, is_mega_stone, linked_species_slug")
      .eq("is_public_v1", true)
      .order("slug"),
    supabase
      .from("moves_catalog")
      .select("slug, name_en")
      .eq("is_public_v1", true)
      .order("slug"),
  ]);
  if (roster.error || !roster.data || regulation.error || !regulation.data) {
    return null;
  }

  const rosterRefs: RosterSpeciesRef[] = [];
  const restricted = new Set<string>();
  for (const row of roster.data) {
    const cat = Array.isArray(row.species_catalog)
      ? row.species_catalog[0]
      : row.species_catalog;
    if (!cat) return null; // Do not treat unreadable registry data as legal.
    const stats = (cat.base_stats ?? {}) as Record<string, number>;
    if (cat.is_restricted) restricted.add(cat.id);
    rosterRefs.push({
      speciesId: cat.id,
      slug: cat.slug,
      nameEn: cat.name_en,
      dexNumber: cat.dex_number,
      baseSpeciesSlug: cat.base_species_slug,
      isMega: cat.is_mega,
      baseStats: {
        hp: Number(stats.hp ?? 80),
        atk: Number(stats.atk ?? 80),
        def: Number(stats.def ?? 80),
        spa: Number(stats.spa ?? 80),
        spd: Number(stats.spd ?? 80),
        spe: Number(stats.spe ?? 80),
      },
      abilities: cat.abilities ?? [],
      typePrimary: cat.type_primary,
      typeSecondary: cat.type_secondary,
    });
  }

  const pool = rosterRefs.length
    ? await supabase
        .from("regulation_legal_pools")
        .select("species_id, is_legal, is_restricted_override")
        .eq("regulation_id", league.regulation_id)
        .in("species_id", rosterRefs.map((row) => row.speciesId))
    : { data: [], error: null };
  if (pool.error || !pool.data) return null;
  const legalSpeciesIds: string[] = [];
  for (const row of pool.data) {
    if (row.is_legal) legalSpeciesIds.push(row.species_id);
    if (row.is_restricted_override === true) restricted.add(row.species_id);
    else if (row.is_restricted_override === false) restricted.delete(row.species_id);
  }

  const cfg = (league.config ?? {}) as {
    format?: {
      level_50_auto_adjust?: boolean;
      species_clause?: boolean;
      item_clause?: boolean;
      enabled_gimmick_slugs?: string[];
    };
    economy?: {
      active_gameday_squad_size?: number;
      captain_slot_cap?: number;
    };
  };
  const reg = regulation.data;
  const metadata = (reg.rules_metadata ?? {}) as Record<string, unknown>;
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

  return {
    activeRoster: rosterRefs,
    regulationName: reg.name,
    legalSpeciesIds,
    restrictedSpeciesIds: [...restricted],
    maxRestrictedPerTeam: reg.max_restricted_per_team,
    expectedSquadSize: cfg.economy?.active_gameday_squad_size ?? 6,
    levelCap: reg.level_cap,
    level50AutoAdjust: cfg.format?.level_50_auto_adjust ?? true,
    // Preserve the league's explicit customization, and use regulation
    // defaults when the setting is not present in its locked configuration.
    speciesClause: cfg.format?.species_clause ?? reg.species_clause,
    itemClause: cfg.format?.item_clause ?? reg.item_clause,
    captainSlotCap: cfg.economy?.captain_slot_cap ?? 1,
    enabledGimmickSlugs: cfg.format?.enabled_gimmick_slugs ?? ["mega_evolution"],
    quarantinedItemNames: strings(metadata.quarantined_item_names),
    quarantinedMoveNames: strings(metadata.quarantined_move_names),
    // Unknown entries must not be misrepresented as illegal: these registries
    // are partial and optional. Unavailable evidence is surfaced as notices.
    knownItems: items.error ? [] : (items.data ?? []).map((item) => ({
      slug: item.slug,
      nameEn: item.name_en,
      isMegaStone: item.is_mega_stone,
      linkedSpeciesSlug: item.linked_species_slug,
    })),
    knownMoves: moves.error ? [] : (moves.data ?? []).flatMap((move) => [move.name_en, move.slug]),
  };
}
