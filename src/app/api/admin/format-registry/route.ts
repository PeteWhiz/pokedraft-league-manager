import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { adminRegulationUploadSchema } from "@/lib/governance/format-registry";

const patchSchema = z.union([
  z.object({
    kind: z.literal("gimmick"),
    gimmickSlug: z.string().min(1),
    is_public_v1: z.boolean(),
  }),
  z.object({
    kind: z.literal("regulation"),
    code: z.string().min(1),
    is_active: z.boolean().optional(),
    is_public_v1: z.boolean().optional(),
  }),
]);

async function requirePlatformAdmin() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      ),
    };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, is_platform_admin")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile?.is_platform_admin) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: "Forbidden: Platform Admin clearance required." },
        { status: 403 }
      ),
    };
  }

  return { ok: true as const, supabase, user };
}

export async function GET() {
  const auth = await requirePlatformAdmin();
  if (!auth.ok) return auth.response;

  const { supabase } = auth;
  const [{ data: regulations }, { data: gimmicks }, { data: poolCounts }] =
    await Promise.all([
      supabase
        .from("regulations")
        .select(
          "id, code, name, battle_format, level_cap, max_restricted_per_team, starts_at, ends_at, is_active, is_public_v1, active_gimmick_id"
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
  for (const row of poolCounts ?? []) {
    counts.set(row.regulation_id, (counts.get(row.regulation_id) ?? 0) + 1);
  }

  return NextResponse.json({
    regulations: (regulations ?? []).map((r) => ({
      ...r,
      legalSpeciesCount: counts.get(r.id) ?? 0,
    })),
    gimmicks: gimmicks ?? [],
  });
}

export async function POST(request: NextRequest) {
  const auth = await requirePlatformAdmin();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = adminRegulationUploadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid regulation JSON schema.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  const { supabase } = auth;

  let activeGimmickId: string | null = null;
  if (payload.active_gimmick_slug) {
    const { data: gimmick } = await supabase
      .from("gimmick_definitions")
      .select("id")
      .eq("slug", payload.active_gimmick_slug)
      .maybeSingle();
    activeGimmickId = gimmick?.id ?? null;
  }

  const { data: regulation, error: regErr } = await supabase
    .from("regulations")
    .upsert(
      {
        code: payload.code,
        name: payload.name,
        game_platform: payload.game_platform,
        battle_format: payload.battle_format,
        level_cap: payload.level_cap,
        species_clause: payload.species_clause,
        item_clause: payload.item_clause,
        max_restricted_per_team: payload.max_restricted_per_team,
        active_gimmick_id: activeGimmickId,
        starts_at: payload.starts_at,
        ends_at: payload.ends_at ?? null,
        is_active: payload.is_active,
        is_public_v1: payload.is_public_v1,
      },
      { onConflict: "code" }
    )
    .select("id, code, name")
    .single();

  if (regErr || !regulation) {
    return NextResponse.json(
      { error: regErr?.message ?? "Failed upserting regulation." },
      { status: 500 }
    );
  }

  // Upsert optional items & moves catalogs
  if (payload.items.length > 0) {
    await supabase.from("items_catalog").upsert(
      payload.items.map((item) => ({
        slug: item.slug,
        name_en: item.name_en,
        category: item.category,
        is_mega_stone: item.is_mega_stone,
        linked_species_slug: item.linked_species_slug ?? null,
        is_public_v1: item.is_public_v1,
      })),
      { onConflict: "slug" }
    );
  }

  if (payload.moves.length > 0) {
    await supabase.from("moves_catalog").upsert(
      payload.moves.map((move) => ({
        slug: move.slug,
        name_en: move.name_en,
        move_type: move.move_type,
        category: move.category,
        base_power: move.base_power ?? null,
        accuracy: move.accuracy ?? null,
        pp: move.pp ?? null,
        is_public_v1: move.is_public_v1,
      })),
      { onConflict: "slug" }
    );
  }

  // Resolve or upsert species_catalog entries & populate regulation_legal_pools
  const slugs = payload.legal_species.map((s) => s.slug);
  const { data: existingSpecies } = await supabase
    .from("species_catalog")
    .select("id, slug")
    .in("slug", slugs);

  const speciesIdBySlug = new Map(
    (existingSpecies ?? []).map((s) => [s.slug, s.id])
  );

  const missingSpecies = payload.legal_species.filter(
    (s) => !speciesIdBySlug.has(s.slug)
  );
  if (missingSpecies.length > 0) {
    const { data: insertedSpecies, error: spErr } = await supabase
      .from("species_catalog")
      .upsert(
        missingSpecies.map((s, idx) => ({
          dex_number: s.dex_number ?? 9000 + idx,
          slug: s.slug,
          name_en: s.name_en ?? s.slug,
          type_primary: s.type_primary,
          type_secondary: s.type_secondary ?? null,
          base_stats: { hp: 85, atk: 90, def: 85, spa: 90, spd: 85, spe: 85 },
          abilities: [],
          is_restricted: s.is_restricted,
          is_mega: s.is_mega,
        })),
        { onConflict: "slug" }
      )
      .select("id, slug");

    if (spErr) {
      return NextResponse.json({ error: spErr.message }, { status: 500 });
    }
    for (const row of insertedSpecies ?? []) {
      speciesIdBySlug.set(row.slug, row.id);
    }
  }

  const poolRows = payload.legal_species
    .map((s) => {
      const spId = speciesIdBySlug.get(s.slug);
      if (!spId) return null;
      return {
        regulation_id: regulation.id,
        species_id: spId,
        is_legal: true,
        is_restricted_override: s.is_restricted,
        default_point_cost: s.default_point_cost,
        default_tier: s.default_tier,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (poolRows.length > 0) {
    const { error: poolErr } = await supabase
      .from("regulation_legal_pools")
      .upsert(poolRows, { onConflict: "regulation_id,species_id" });

    if (poolErr) {
      return NextResponse.json({ error: poolErr.message }, { status: 500 });
    }
  }

  return NextResponse.json(
    {
      ok: true,
      regulationId: regulation.id,
      code: regulation.code,
      legalSpeciesCount: poolRows.length,
    },
    { status: 201 }
  );
}

export async function PATCH(request: NextRequest) {
  const auth = await requirePlatformAdmin();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid patch payload." },
      { status: 400 }
    );
  }

  const { supabase } = auth;
  const payload = parsed.data;

  if (payload.kind === "gimmick") {
    const { data, error } = await supabase
      .from("gimmick_definitions")
      .update({ is_public_v1: payload.is_public_v1 })
      .eq("slug", payload.gimmickSlug)
      .select("id, slug, name, is_public_v1")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? "Gimmick not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, gimmick: data });
  }

  const updates: Record<string, boolean> = {};
  if (typeof payload.is_active === "boolean") {
    updates.is_active = payload.is_active;
  }
  if (typeof payload.is_public_v1 === "boolean") {
    updates.is_public_v1 = payload.is_public_v1;
  }

  const { data, error } = await supabase
    .from("regulations")
    .update(updates)
    .eq("code", payload.code)
    .select("id, code, name, is_active, is_public_v1")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Regulation not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, regulation: data });
}
