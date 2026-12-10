import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  LeagueWizard,
  type WizardGimmickOption,
  type WizardRegulationOption,
} from "@/components/league/league-wizard";

export default async function NewLeagueWizardPage() {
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

  return (
    <LeagueWizard
      regulations={regulations}
      publicGimmicks={publicGimmicks}
      isAuthenticated={Boolean(user)}
      userEmail={user?.email ?? null}
    />
  );
}
