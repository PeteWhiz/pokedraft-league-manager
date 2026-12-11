"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  computeCoachCountBounds,
  computeDynamicRosterBounds,
  computeRulesetHash,
  createDefaultLeagueConfig,
  serializeCanonicalJson,
  sha256Hex,
  validatePoolMath,
  type LeagueRulesetConfig,
} from "@/lib/governance/league-config";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const createLeagueV2Schema = z.object({
  // Step 1
  name: z.string().trim().min(3, "League name must be at least 3 characters.").max(80),
  description: z.string().trim().max(400).default(""),
  regulationId: z.string().regex(UUID_REGEX, "Invalid regulation identifier.").optional(),
  regulationCode: z.string().trim().min(1).default("champions_reg_md"),
  iconUrl: z.string().max(600).nullable().optional(),
  bannerUrl: z.string().max(600).nullable().optional(),

  // Step 2
  coachCount: z.number().int().min(2).max(32),
  minRosterSize: z.number().int().min(6).max(20),
  maxRosterSize: z.number().int().min(6).max(20),
  isPlayingCommissioner: z.boolean().default(true),
  commissionerTeamName: z.string().trim().min(2).max(60).default("Crimson Vanguard"),

  // Step 3
  draftMode: z.enum(["point_budget", "tier_slot", "auction"]),
  pointBudgetCap: z.number().int().min(0).max(1000).default(100),
  tieredUseFlatPool: z.boolean().default(false),
  pacingMode: z.enum(["live", "async"]).default("live"),
  livePickSeconds: z.number().int().min(30).max(180).default(90),
  asyncReminderHours: z.number().int().min(4).max(24).default(8),

  // Step 4
  seasonFormat: z.enum([
    "single_round_robin",
    "double_round_robin",
    "custom_weeks",
    "divisions_conferences",
  ]),
  customWeeks: z.number().int().min(1).max(31).default(7),
  playoffsEnabled: z.boolean().default(true),
  playoffCut: z.number().int().min(2).max(16).default(4),
});

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString("hex");
  return `${base || "pdlm-league"}-${suffix}`;
}

export type CreateLeagueV2Result =
  | {
      ok: true;
      leagueId: string;
      slug: string;
      rulesetHash: string;
      inviteToken: string;
    }
  | {
      ok: false;
      error: string;
    };

export async function createLeagueV2Action(
  rawPayload: unknown
): Promise<CreateLeagueV2Result> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      error: "Please sign in before creating a league.",
    };
  }

  const parsed = createLeagueV2Schema.safeParse(rawPayload);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please complete all required wizard fields.",
    };
  }

  const input = parsed.data;

  // 1. Resolve regulation cleanly by primary key ID first, falling back to canonical code
  const regQuery = input.regulationId
    ? supabase
        .from("regulations")
        .select("id, code, name, starts_at, ends_at, is_active, is_public_v1")
        .eq("id", input.regulationId)
        .maybeSingle()
    : supabase
        .from("regulations")
        .select("id, code, name, starts_at, ends_at, is_active, is_public_v1")
        .eq("code", input.regulationCode)
        .maybeSingle();

  const { data: regulation, error: regErr } = await regQuery;
  if (regErr || !regulation) {
    return {
      ok: false,
      error:
        "Selected competitive regulation could not be loaded from the Format Registry.",
    };
  }

  // 2. Fetch regulation legal pool and verify dynamic coach & roster bounds
  const { data: legalPoolRows, error: poolErr } = await supabase
    .from("regulation_legal_pools")
    .select(
      "species_id, default_point_cost, default_tier, species_catalog ( id, slug, name_en, dex_number, is_mega, type_primary, type_secondary, base_stats, abilities, sprite_path )"
    )
    .eq("regulation_id", regulation.id)
    .eq("is_legal", true)
    .order("species_id", { ascending: true });

  if (poolErr) {
    return {
      ok: false,
      error: `Unable to load legal Pokémon pool: ${poolErr.message}`,
    };
  }

  const poolSize = legalPoolRows?.length ?? 0;
  const coachBounds = computeCoachCountBounds(poolSize);
  if (
    input.coachCount < coachBounds.minCoaches ||
    input.coachCount > coachBounds.maxCoaches
  ) {
    return {
      ok: false,
      error: `Coach count must be between ${coachBounds.minCoaches} and ${coachBounds.maxCoaches} for this regulation pool (${poolSize} legal Pokémon).`,
    };
  }

  const rosterBounds = computeDynamicRosterBounds(poolSize, input.coachCount);
  if (
    input.minRosterSize < rosterBounds.minRoster ||
    input.maxRosterSize > rosterBounds.maxRoster ||
    input.minRosterSize > input.maxRosterSize
  ) {
    return {
      ok: false,
      error: `Roster sizes must stay within ${rosterBounds.minRoster}–${rosterBounds.maxRoster} Pokémon per coach.`,
    };
  }

  const poolCheck = validatePoolMath(input.coachCount, input.maxRosterSize, poolSize);
  if (!poolCheck.valid) {
    return { ok: false, error: poolCheck.error ?? "Insufficient legal Pokémon pool." };
  }

  // Build canonical ruleset configuration (zero special slot caps; Bo3 locked; automated order)
  const baseConfig = createDefaultLeagueConfig();
  const effectiveWeeks =
    input.seasonFormat === "double_round_robin"
      ? (input.coachCount % 2 === 1 ? input.coachCount : input.coachCount - 1) * 2
      : input.seasonFormat === "custom_weeks"
        ? input.customWeeks
        : input.coachCount % 2 === 1
          ? input.coachCount
          : input.coachCount - 1;

  const config: LeagueRulesetConfig = {
    ...baseConfig,
    format: {
      ...baseConfig.format,
      regulation_code: regulation.code,
      enabled_gimmick_slugs: ["mega_evolution"],
    },
    structure: {
      conference_count: input.seasonFormat === "divisions_conferences" ? 2 : 1,
      division_count: input.seasonFormat === "divisions_conferences" ? 2 : 1,
      inter_conference_weight: 0.25,
      division_winner_seeding_priority: true,
    },
    economy: {
      economy_mode: input.draftMode,
      point_budget_cap: input.draftMode === "tier_slot" && input.tieredUseFlatPool ? 0 : input.pointBudgetCap,
      min_roster_size: input.minRosterSize,
      max_roster_size: input.maxRosterSize,
      active_gameday_squad_size: 6,
      captain_slot_cap: 0,
    },
    draft: {
      planned_coach_count: input.coachCount,
      draft_order_type: "snake",
      pacing_mode: input.pacingMode,
      live_pick_clock_seconds: input.livePickSeconds,
      async_pick_window_hours: input.asyncReminderHours,
      async_hard_deadline_days: 7,
      chess_bank_timer_seconds: 0,
      timeout_fallback_behavior: "auto_queue_then_bpa",
      odd_coach_bye_handling: "rotate_bye_round",
    },
    schedule: {
      schedule_format: input.seasonFormat,
      regular_season_rounds: Math.max(1, Math.min(31, effectiveWeeks)),
      match_format: "bo3",
      playoffs_enabled: input.playoffsEnabled,
      playoff_qualifier_count: input.playoffsEnabled
        ? Math.min(input.playoffCut, input.coachCount)
        : 2,
      play_in_bracket_enabled: false,
    },
    scoring: {
      scoring_model: "weighted_bo3",
      tiebreaker_cascade: ["game_diff", "h2h", "swiss_owp", "ko_diff"],
      three_way_h2h_mini_league: true,
      swiss_owp_exclude_byes: true,
      indirect_ko_attribution: false,
    },
    governance: {
      waiver_system: "rolling_priority",
      fab_budget: 0,
      trade_deadline_round: Math.max(1, effectiveWeeks - 1),
      mid_season_drop_add_limit: 5,
      is_playing_commissioner: input.isPlayingCommissioner,
    },
  };

  const rulesetHash = computeRulesetHash(config);
  const slug = slugifyName(input.name);

  // Ensure caller profile exists under caller JWT
  const displayName =
    (typeof user.user_metadata?.display_name === "string" &&
      user.user_metadata.display_name) ||
    user.email?.split("@")[0] ||
    "Coach";

  await supabase.from("profiles").upsert(
    {
      id: user.id,
      display_name: displayName,
    },
    { onConflict: "id", ignoreDuplicates: true }
  );

  // 3. Insert unlocked league first so creator membership & snapshot RLS can pass cleanly
  const { data: createdLeague, error: leagueInsertErr } = await supabase
    .from("leagues")
    .insert({
      slug,
      name: input.name,
      description: input.description || null,
      regulation_id: regulation.id,
      created_by: user.id,
      status: "setup",
      visibility: "private",
      icon_url: input.iconUrl ?? null,
      banner_url: input.bannerUrl ?? null,
      season_number: 1,
      config,
      ruleset_hash: rulesetHash,
      locked_at: null,
    })
    .select("id, slug")
    .single();

  if (leagueInsertErr || !createdLeague) {
    return {
      ok: false,
      error: leagueInsertErr?.message ?? "Failed creating league.",
    };
  }

  // 4. Register creator in league_members
  const { data: commMember, error: memberErr } = await supabase
    .from("league_members")
    .insert({
      league_id: createdLeague.id,
      user_id: user.id,
      role: "commissioner",
      is_playing: input.isPlayingCommissioner,
      team_name: input.commissionerTeamName,
      seed: 1,
      draft_budget_remaining: config.economy.point_budget_cap,
      status: "active",
      is_ready: true,
    })
    .select("id")
    .single();

  if (memberErr || !commMember) {
    await supabase.from("leagues").delete().eq("id", createdLeague.id);
    return {
      ok: false,
      error: memberErr?.message ?? "Failed registering commissioner seat.",
    };
  }

  // 5. Snapshot active regulation pool into immutable league_board_snapshots
  const snapshotEntries = (legalPoolRows ?? []).map((row) => {
    const cat = Array.isArray(row.species_catalog)
      ? row.species_catalog[0]
      : row.species_catalog;
    return {
      species_id: row.species_id,
      slug: cat?.slug ?? null,
      name_en: cat?.name_en ?? null,
      dex_number: cat?.dex_number ?? null,
      point_cost: row.default_point_cost ?? 10,
      tier_label: row.default_tier ?? "B",
      is_mega: Boolean(cat?.is_mega),
      type_primary: cat?.type_primary ?? "Normal",
      type_secondary: cat?.type_secondary ?? null,
      base_stats: cat?.base_stats ?? {},
      abilities: cat?.abilities ?? [],
      sprite_path: cat?.sprite_path ?? null,
    };
  });

  const { data: snapshotRow, error: snapErr } = await supabase
    .from("league_board_snapshots")
    .insert({
      league_id: createdLeague.id,
      snapshot_hash: sha256Hex(serializeCanonicalJson(snapshotEntries)),
      economy_model: config.economy.economy_mode,
      budget_per_coach: config.economy.point_budget_cap,
      entries: snapshotEntries,
      created_by: user.id,
    })
    .select("id")
    .single();

  if (snapErr || !snapshotRow) {
    return {
      ok: false,
      error: snapErr?.message ?? "Failed creating league draft board snapshot.",
    };
  }

  // 6. Initialize Pending Draft Session (Pre-Draft Lobby waits until all seats join)
  const { error: dsErr } = await supabase.from("draft_sessions").insert({
    league_id: createdLeague.id,
    board_snapshot_id: snapshotRow.id,
    draft_type: input.draftMode === "auction" ? "auction" : "snake",
    pacing_mode: input.pacingMode,
    soft_reminder_hours: input.asyncReminderHours,
    status: "scheduled",
    total_rounds: input.maxRosterSize,
    pick_timer_seconds: input.livePickSeconds,
    current_pick_number: 1,
    draft_order: [],
  });

  if (dsErr) {
    return {
      ok: false,
      error: dsErr.message,
    };
  }

  // 7. Create Capped Invite Link matching open coach slots
  const openSeats = Math.max(
    1,
    input.coachCount - (input.isPlayingCommissioner ? 1 : 0)
  );
  const inviteToken = `PDLM-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

  await supabase.from("league_invites").insert({
    league_id: createdLeague.id,
    invite_type: "link",
    token: inviteToken,
    max_uses: openSeats,
    uses_count: 0,
    status: "active",
    created_by: user.id,
  });

  // 8. Engage Ruleset Immutability Lock (`locked_at = NOW()`) & Log Event
  await supabase
    .from("leagues")
    .update({
      locked_at: new Date().toISOString(),
      locked_by: user.id,
    })
    .eq("id", createdLeague.id);

  await supabase.from("league_audit_logs").insert({
    league_id: createdLeague.id,
    actor_user_id: user.id,
    actor_member_id: commMember.id,
    action: "league_created_and_locked",
    target_type: "league",
    target_id: createdLeague.id,
    justification:
      "League created via 5-step setup wizard with randomized Season 1 draft governance.",
    metadata: {
      regulation_code: regulation.code,
      coach_count: input.coachCount,
      draft_mode: input.draftMode,
      pacing_mode: input.pacingMode,
      ruleset_hash: rulesetHash,
    },
  });

  revalidatePath("/en");
  revalidatePath("/pt-BR");
  revalidatePath(`/en/leagues/${createdLeague.id}`);

  return {
    ok: true,
    leagueId: createdLeague.id,
    slug: createdLeague.slug,
    rulesetHash,
    inviteToken,
  };
}
