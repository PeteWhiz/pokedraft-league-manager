import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  LeagueWizard,
  type ClonedPresetPrefill,
  type WizardGimmickOption,
  type WizardRegulationOption,
} from "@/components/league/league-wizard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewLeagueWizardPage({
  searchParams,
}: {
  searchParams: Promise<{ presetId?: string }>;
}) {
  const { presetId } = await searchParams;
  const supabase = await createServerSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: regulationsRows } = await supabase
    .from("regulations")
    .select("id, code, name, battle_format, level_cap, starts_at, ends_at")
    .eq("is_public_v1", true)
    .order("starts_at", { ascending: false });

  const regulations: WizardRegulationOption[] = [];
  for (const reg of regulationsRows ?? []) {
    const { count } = await supabase
      .from("regulation_legal_pools")
      .select("id", { count: "exact", head: true })
      .eq("regulation_id", reg.id)
      .eq("is_legal", true);

    regulations.push({
      id: reg.id,
      code: reg.code,
      name: reg.name,
      battle_format: reg.battle_format,
      level_cap: reg.level_cap,
      starts_at: reg.starts_at,
      ends_at: reg.ends_at,
      legalSpeciesCount: count ?? 0,
    });
  }

  const { data: gimmickRows } = await supabase
    .from("gimmick_definitions")
    .select("id, slug, name, description, max_per_roster")
    .eq("is_public_v1", true)
    .order("name", { ascending: true });

  const publicGimmicks: WizardGimmickOption[] = gimmickRows ?? [];

  let clonedPreset: ClonedPresetPrefill | null = null;
  if (presetId && UUID_REGEX.test(presetId)) {
    const { data: preset } = await supabase
      .from("preset_boards")
      .select(
        "id, title, version, lifecycle_state, economy_model, default_budget, regulations ( code ), preset_board_entries ( id )"
      )
      .eq("id", presetId)
      .eq("lifecycle_state", "published")
      .maybeSingle();

    if (preset) {
      const reg = Array.isArray(preset.regulations)
        ? preset.regulations[0]
        : preset.regulations;
      const entries = Array.isArray(preset.preset_board_entries)
        ? preset.preset_board_entries
        : [];
      clonedPreset = {
        id: preset.id,
        title: preset.title,
        version: preset.version,
        economyModel: preset.economy_model as ClonedPresetPrefill["economyModel"],
        defaultBudget: preset.default_budget,
        regulationCode: reg?.code ?? "champions_reg_md",
        entryCount: entries.length,
      };
    }
  }

  return (
    <LeagueWizard
      regulations={regulations}
      publicGimmicks={publicGimmicks}
      isAuthenticated={Boolean(user)}
      userEmail={user?.email ?? null}
      clonedPreset={clonedPreset}
    />
  );
}
