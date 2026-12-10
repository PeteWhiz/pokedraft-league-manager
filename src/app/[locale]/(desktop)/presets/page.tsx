import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  PresetLibraryClient,
  type PresetLibraryBoard,
  type PresetSeedSpeciesOption,
} from "@/components/presets/preset-library-client";

export default async function PresetsLibraryPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: boardsRows }, { data: regRow }] = await Promise.all([
    supabase
      .from("preset_boards")
      .select(
        "id, creator_id, slug, title, description, version, lifecycle_state, economy_model, default_budget, content_hash, regulations ( code ), preset_board_entries ( point_cost, tier_label, species_catalog ( name_en ) )"
      )
      .order("created_at", { ascending: false })
      .limit(40),
    supabase
      .from("regulations")
      .select("id")
      .eq("code", "champions_reg_md")
      .maybeSingle(),
  ]);

  let speciesOptions: PresetSeedSpeciesOption[] = [];
  if (regRow) {
    const { data: poolRows } = await supabase
      .from("regulation_legal_pools")
      .select(
        "species_id, default_point_cost, default_tier, species_catalog ( name_en )"
      )
      .eq("regulation_id", regRow.id)
      .eq("is_legal", true)
      .order("species_id", { ascending: true })
      .limit(24);

    speciesOptions = (poolRows ?? []).map((row) => {
      const cat = Array.isArray(row.species_catalog)
        ? row.species_catalog[0]
        : row.species_catalog;
      return {
        speciesId: row.species_id,
        nameEn: cat?.name_en ?? "Unknown",
        defaultCost: row.default_point_cost ?? 10,
        defaultTier: row.default_tier ?? "B",
      };
    });
  }

  const boards: PresetLibraryBoard[] = (boardsRows ?? []).map((b) => {
    const reg = Array.isArray(b.regulations)
      ? b.regulations[0]
      : b.regulations;
    const rawEntries = Array.isArray(b.preset_board_entries)
      ? b.preset_board_entries
      : [];
    return {
      id: b.id,
      creatorId: b.creator_id,
      slug: b.slug,
      title: b.title,
      description: b.description,
      version: b.version,
      lifecycleState: b.lifecycle_state as PresetLibraryBoard["lifecycleState"],
      economyModel: b.economy_model as PresetLibraryBoard["economyModel"],
      defaultBudget: b.default_budget,
      regulationCode: reg?.code ?? "champions_reg_md",
      contentHash: b.content_hash,
      entryCount: rawEntries.length,
      sampleSpecies: rawEntries.slice(0, 6).map((e) => {
        const sp = Array.isArray(e.species_catalog)
          ? e.species_catalog[0]
          : e.species_catalog;
        return {
          nameEn: sp?.name_en ?? "Species",
          pointCost: e.point_cost ?? 10,
          tierLabel: e.tier_label ?? "B",
        };
      }),
    };
  });

  return (
    <PresetLibraryClient
      currentUserId={user?.id ?? null}
      boards={boards}
      speciesOptions={speciesOptions}
    />
  );
}
