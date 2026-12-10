import { ShieldAlert } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  FormatRegistryClient,
  type AdminGimmickRow,
  type AdminRegulationRow,
} from "@/components/admin/format-registry-client";

export default async function AdminFormatRegistryPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let isAdmin = false;
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("is_platform_admin")
      .eq("id", user.id)
      .maybeSingle();
    isAdmin = Boolean(profile?.is_platform_admin);
  }

  if (!isAdmin) {
    return (
      <section
        data-testid="admin-forbidden-banner"
        className="rounded-md border border-crimson/40 bg-crimson/15 p-6 text-crimson"
      >
        <div className="flex items-center gap-2 font-broadcast-heading text-xl font-bold">
          <ShieldAlert className="size-5 shrink-0" aria-hidden="true" />
          <span>403 · Platform Admin Clearance Required</span>
        </div>
        <p className="mt-2 text-xs">
          Only authenticated Platform Administrators (`profiles.is_platform_admin
          = TRUE`) can access the Format Registry or toggle quarantined mechanics.
        </p>
      </section>
    );
  }

  const [{ data: regs }, { data: gimmicks }, { data: pools }] =
    await Promise.all([
      supabase
        .from("regulations")
        .select(
          "id, code, name, battle_format, level_cap, max_restricted_per_team, starts_at, ends_at, is_active, is_public_v1"
        )
        .order("starts_at", { ascending: false }),
      supabase
        .from("gimmick_definitions")
        .select("id, slug, name, description, is_public_v1, max_per_roster")
        .order("slug", { ascending: true }),
      supabase
        .from("regulation_legal_pools")
        .select("regulation_id")
        .eq("is_legal", true),
    ]);

  const counts = new Map<string, number>();
  for (const row of pools ?? []) {
    counts.set(row.regulation_id, (counts.get(row.regulation_id) ?? 0) + 1);
  }

  const regulationRows: AdminRegulationRow[] = (regs ?? []).map((r) => ({
    ...r,
    legalSpeciesCount: counts.get(r.id) ?? 0,
  }));

  const gimmickRows: AdminGimmickRow[] = gimmicks ?? [];

  return (
    <FormatRegistryClient
      regulations={regulationRows}
      gimmicks={gimmickRows}
    />
  );
}
