"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  computeRulesetHash,
  createLeaguePayloadSchema,
  normalizeAndClampLeagueAccent,
  serializeCanonicalJson,
  sha256Hex,
  validatePoolMath,
} from "@/lib/governance/league-config";

export type CreateAndLockLeagueResult =
  | {
      ok: true;
      leagueId: string;
      slug: string;
      rulesetHash: string;
      lockedAt: string;
      legalSpeciesCount: number;
      clampedAccent: {
        dark: string;
        light: string;
        darkContrast: number;
        lightContrast: number;
      };
    }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string[]>;
    };

export interface MutateLockedConfigResult {
  mutated: boolean;
  errorCode: string | null;
  errorMessage: string | null;
}

/**
 * User-JWT Server Action that creates a new PDLM league, snapshots the
 * active regulation's legal species pool, registers the commissioner,
 * engages the PostgreSQL `leagues.locked_at` immutability lock with a
 * canonical SHA-256 `ruleset_hash`, and records the event in `league_audit_logs`.
 *
 * Strictly uses the calling coach's Supabase Auth JWT (zero RLS bypass).
 */
export async function createAndLockLeagueAction(
  rawPayload: unknown
): Promise<CreateAndLockLeagueResult> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      error: "Authentication required. Sign in to create and lock a league.",
    };
  }

  const parsed = createLeaguePayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "_root";
      fieldErrors[key] = [...(fieldErrors[key] ?? []), issue.message];
    }
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid league configuration.",
      fieldErrors,
    };
  }

  const { branding, config } = parsed.data;

  // 1. Verify target regulation exists and is public v1
  const { data: regulation, error: regError } = await supabase
    .from("regulations")
    .select("id, code, name, starts_at, ends_at, is_active, is_public_v1")
    .eq("code", config.format.regulation_code)
    .single();

  if (regError || !regulation) {
    return {
      ok: false,
      error: `Regulation "${config.format.regulation_code}" was not found or is not accessible.`,
    };
  }

  // 2. Enforce gimmick_definitions.is_public_v1 = TRUE via live DB check
  const { data: publicGimmicks, error: gimmickError } = await supabase
    .from("gimmick_definitions")
    .select("slug, is_public_v1")
    .eq("is_public_v1", true);

  if (gimmickError) {
    return {
      ok: false,
      error: `Unable to verify v1 gimmick registry: ${gimmickError.message}`,
    };
  }

  const allowedGimmickSlugs = new Set(
    (publicGimmicks ?? []).map((g) => g.slug)
  );
  for (const slug of config.format.enabled_gimmick_slugs) {
    if (!allowedGimmickSlugs.has(slug)) {
      return {
        ok: false,
        error: `Gimmick "${slug}" is not enabled for public v1 leagues.`,
      };
    }
  }

  // 3. Fetch regulation legal species pool & validate coaches * max_roster_size <= legal_species_count
  const { data: legalPoolRows, error: poolError } = await supabase
    .from("regulation_legal_pools")
    .select(
      "species_id, default_point_cost, default_tier, species_catalog ( id, slug, name_en, dex_number )"
    )
    .eq("regulation_id", regulation.id)
    .eq("is_legal", true)
    .order("species_id", { ascending: true });

  if (poolError) {
    return {
      ok: false,
      error: `Failed loading regulation legal pool: ${poolError.message}`,
    };
  }

  const legalSpeciesCount = legalPoolRows?.length ?? 0;
  const poolCheck = validatePoolMath(
    config.draft.planned_coach_count,
    config.economy.max_roster_size,
    legalSpeciesCount
  );

  if (!poolCheck.valid) {
    return {
      ok: false,
      error: poolCheck.error ?? "Pool-size validation failed.",
    };
  }

  // 4. Clamp custom --league-accent to >= 4.5:1 WCAG AA contrast
  const clampedAccent = normalizeAndClampLeagueAccent(branding.accent_color);

  // 5. Compute deterministic canonical SHA-256 ruleset_hash
  const rulesetHash = computeRulesetHash(config);

  // 6. Ensure caller profile exists under their own JWT
  const fallbackDisplayName =
    (typeof user.user_metadata?.display_name === "string" &&
      user.user_metadata.display_name) ||
    (typeof user.user_metadata?.full_name === "string" &&
      user.user_metadata.full_name) ||
    user.email?.split("@")[0] ||
    "Coach";

  const { error: profileError } = await supabase.from("profiles").upsert(
    {
      id: user.id,
      display_name: fallbackDisplayName,
    },
    { onConflict: "id", ignoreDuplicates: true }
  );

  if (profileError) {
    return {
      ok: false,
      error: `Failed preparing coach profile: ${profileError.message}`,
    };
  }

  // 7. Insert unlocked league record first so creator can register as commissioner
  const { data: createdLeague, error: leagueInsertError } = await supabase
    .from("leagues")
    .insert({
      slug: branding.slug,
      name: branding.name,
      description: branding.description || null,
      regulation_id: regulation.id,
      created_by: user.id,
      status: "setup",
      visibility: branding.visibility,
      accent_color: clampedAccent.dark,
      config,
      ruleset_hash: rulesetHash,
      locked_at: null,
    })
    .select("id, slug")
    .single();

  if (leagueInsertError || !createdLeague) {
    const friendlyMessage =
      leagueInsertError?.code === "23505"
        ? `League slug "${branding.slug}" is already taken. Choose another slug.`
        : leagueInsertError?.message ?? "Failed creating league.";
    return { ok: false, error: friendlyMessage };
  }

  // 8. Register creator in league_members as commissioner BEFORE snapshot & audit inserts
  const { data: memberRow, error: memberInsertError } = await supabase
    .from("league_members")
    .insert({
      league_id: createdLeague.id,
      user_id: user.id,
      role: "commissioner",
      is_playing: config.governance.is_playing_commissioner,
      team_name: branding.commissioner_team_name,
      draft_budget_remaining: config.economy.point_budget_cap,
      status: "active",
    })
    .select("id")
    .single();

  if (memberInsertError || !memberRow) {
    await supabase.from("leagues").delete().eq("id", createdLeague.id);
    return {
      ok: false,
      error: `Failed registering commissioner membership: ${
        memberInsertError?.message ?? "unknown error"
      }`,
    };
  }

  // 9. Snapshot active regulation legal pool into league_board_snapshots
  const snapshotEntries = (legalPoolRows ?? []).map((row) => {
    const catalog = Array.isArray(row.species_catalog)
      ? row.species_catalog[0]
      : row.species_catalog;
    return {
      species_id: row.species_id,
      slug: catalog?.slug ?? null,
      name_en: catalog?.name_en ?? null,
      dex_number: catalog?.dex_number ?? null,
      point_cost: row.default_point_cost,
      tier_label: row.default_tier,
    };
  });

  const snapshotHash = sha256Hex(serializeCanonicalJson(snapshotEntries));

  const { error: snapshotError } = await supabase
    .from("league_board_snapshots")
    .insert({
      league_id: createdLeague.id,
      source_board_id: null,
      source_board_version: null,
      snapshot_hash: snapshotHash,
      economy_model: config.economy.economy_mode,
      budget_per_coach: config.economy.point_budget_cap,
      entries: snapshotEntries,
      created_by: user.id,
    });

  if (snapshotError) {
    await supabase.from("leagues").delete().eq("id", createdLeague.id);
    return {
      ok: false,
      error: `Failed creating immutable pool snapshot: ${snapshotError.message}`,
    };
  }

  // 10. Engage cryptographic ruleset immutability lock (leagues.locked_at = NOW())
  const lockTimestamp = new Date().toISOString();
  const { data: lockedLeague, error: lockError } = await supabase
    .from("leagues")
    .update({
      locked_at: lockTimestamp,
      locked_by: user.id,
    })
    .eq("id", createdLeague.id)
    .select("locked_at, ruleset_hash")
    .single();

  if (lockError || !lockedLeague?.locked_at) {
    return {
      ok: false,
      error: `Failed engaging ruleset immutability lock: ${
        lockError?.message ?? "locked_at was not persisted"
      }`,
    };
  }

  // 11. Record creation + cryptographic lock event in append-only league_audit_logs
  const { error: auditError } = await supabase
    .from("league_audit_logs")
    .insert({
      league_id: createdLeague.id,
      actor_user_id: user.id,
      actor_member_id: memberRow.id,
      action: "league_created_and_locked",
      target_type: "league",
      target_id: createdLeague.id,
      justification:
        "Initial league creation, regulation pool snapshot, and cryptographic ruleset lock engaged.",
      metadata: {
        ruleset_hash: lockedLeague.ruleset_hash,
        snapshot_hash: snapshotHash,
        legal_species_count: legalSpeciesCount,
        planned_coach_count: config.draft.planned_coach_count,
        max_roster_size: config.economy.max_roster_size,
        is_playing_commissioner: config.governance.is_playing_commissioner,
        accent_dark: clampedAccent.dark,
        accent_light: clampedAccent.light,
      },
    });

  if (auditError) {
    return {
      ok: false,
      error: `League locked, but audit log insert failed: ${auditError.message}`,
    };
  }

  revalidatePath("/");
  return {
    ok: true,
    leagueId: createdLeague.id,
    slug: createdLeague.slug,
    rulesetHash: lockedLeague.ruleset_hash,
    lockedAt: lockedLeague.locked_at,
    legalSpeciesCount,
    clampedAccent,
  };
}

/**
 * Attempts a direct config mutation on a league using the calling coach's JWT.
 * Used to verify that PostgreSQL `trg_leagues_immutability_lock` rejects
 * post-lock config edits with SQLSTATE 55000 (`QA-IMM-01`).
 */
export async function attemptMutateLockedConfigAction(
  leagueId: string,
  tamperedPatch: Record<string, unknown>
): Promise<MutateLockedConfigResult> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      mutated: false,
      errorCode: "42501",
      errorMessage: "Authentication required.",
    };
  }

  const { error } = await supabase
    .from("leagues")
    .update({ config: tamperedPatch })
    .eq("id", leagueId);

  if (error) {
    return {
      mutated: false,
      errorCode: error.code ?? "55000",
      errorMessage: error.message,
    };
  }

  return {
    mutated: true,
    errorCode: null,
    errorMessage: null,
  };
}
