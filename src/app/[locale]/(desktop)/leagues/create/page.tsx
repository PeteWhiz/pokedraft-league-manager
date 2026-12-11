import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  FiveStepWizard,
  type InitialPresetClone,
  type WizardRegulationOptionV2,
} from "@/components/league/five-step-wizard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CreateLeaguePage({
  searchParams,
}: {
  searchParams?: Promise<{ preset?: string }>;
}) {
  const sp = searchParams ? await searchParams : {};
  const presetId = sp.preset && UUID_REGEX.test(sp.preset) ? sp.preset : null;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: regulationRows } = await supabase
    .from("regulations")
    .select("id, code, name, battle_format, level_cap, is_active, starts_at")
    .order("is_active", { ascending: false })
    .order("starts_at", { ascending: false });

  const regulations: WizardRegulationOptionV2[] = [];
  for (const reg of regulationRows ?? []) {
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
      is_active: reg.is_active,
      legalSpeciesCount: count ?? 0,
    });
  }

  let initialPreset: InitialPresetClone | null = null;
  if (presetId) {
    const { data: presetRow } = await supabase
      .from("preset_boards")
      .select("id, title, economy_model, default_budget")
      .eq("id", presetId)
      .maybeSingle();

    if (presetRow) {
      initialPreset = {
        id: presetRow.id,
        title: presetRow.title,
        economyModel: presetRow.economy_model,
        defaultBudget: presetRow.default_budget,
      };
    }
  }

  return (
    <FiveStepWizard
      regulations={regulations}
      isAuthenticated={Boolean(user)}
      userEmail={user?.email ?? null}
      initialPreset={initialPreset}
    />
  );
}
