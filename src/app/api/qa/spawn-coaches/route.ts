import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isQaHarnessEnabled } from "@/lib/qa/guard";
import { createQaAdminClient } from "@/lib/qa/admin-client";
import {
  CHAMPIONS_REG_MD_CODE,
  formatBotEmail,
  QA_BOT_PASSWORD,
  QA_PERSONAS,
  QA_STAGING_LEAGUE_SLUG,
} from "@/lib/qa/roles";
import {
  serializeCanonicalJson,
  sha256Hex,
} from "@/lib/governance/league-config";

const spawnSchema = z.object({
  count: z.union([z.literal(4), z.literal(8), z.literal(15), z.literal(32)]),
  leagueSlug: z.string().min(3).max(64).optional(),
  initDraftSession: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  if (!isQaHarnessEnabled()) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const parsed = spawnSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "count must be one of 4, 8, 15, or 32" },
      { status: 400 }
    );
  }

  const { count, initDraftSession } = parsed.data;
  const leagueSlug = parsed.data.leagueSlug ?? QA_STAGING_LEAGUE_SLUG;
  const admin = createQaAdminClient();

  const { data: regulation, error: regError } = await admin
    .from("regulations")
    .select("id")
    .eq("code", CHAMPIONS_REG_MD_CODE)
    .single();

  if (regError || !regulation) {
    return NextResponse.json(
      { error: "Baseline Regulation Set M-D not seeded." },
      { status: 500 }
    );
  }

  // Fetch existing auth users once so spawning is idempotent
  const { data: listData, error: listError } = await admin.auth.admin.listUsers(
    { page: 1, perPage: 200 }
  );
  if (listError) {
    return NextResponse.json({ error: listError.message }, { status: 500 });
  }

  const existingByEmail = new Map<string, string>();
  for (const user of listData.users) {
    if (user.email) {
      existingByEmail.set(user.email.toLowerCase(), user.id);
    }
  }

  const spawnedUsers: Array<{
    id: string;
    email: string;
    role: string;
    displayName: string;
    leagueRole: "commissioner" | "co_commissioner" | "coach" | "spectator";
    isPlaying: boolean;
    isPlatformAdmin: boolean;
    teamName: string;
  }> = [];

  for (let idx = 1; idx <= count; idx += 1) {
    const persona = QA_PERSONAS[idx - 1];
    const email = persona ? persona.email : formatBotEmail(idx);
    const username = persona
      ? persona.username
      : `qa_bot_${String(idx).padStart(2, "0")}`;
    const displayName = persona
      ? persona.displayName
      : `QA Bot Coach ${String(idx).padStart(2, "0")}`;
    const leagueRole = persona ? persona.leagueRole : "coach";
    const isPlaying = persona ? persona.isPlaying : true;
    const isPlatformAdmin = persona ? persona.isPlatformAdmin : false;
    const teamName = persona
      ? persona.teamName
      : `Arena Squad ${String(idx).padStart(2, "0")}`;

    let userId = existingByEmail.get(email.toLowerCase());

    if (!userId) {
      const { data: created, error: createError } =
        await admin.auth.admin.createUser({
          email,
          password: QA_BOT_PASSWORD,
          email_confirm: true,
          user_metadata: {
            display_name: displayName,
            qa_bot: true,
          },
        });

      if (createError || !created.user) {
        return NextResponse.json(
          { error: createError?.message ?? `Failed creating ${email}` },
          { status: 500 }
        );
      }
      userId = created.user.id;
    }

    const { error: profileError } = await admin.from("profiles").upsert(
      {
        id: userId,
        username,
        display_name: displayName,
        is_platform_admin: isPlatformAdmin,
      },
      { onConflict: "id" }
    );

    if (profileError) {
      return NextResponse.json(
        { error: profileError.message },
        { status: 500 }
      );
    }

    spawnedUsers.push({
      id: userId,
      email,
      role: persona ? persona.role : "coach",
      displayName,
      leagueRole,
      isPlaying,
      isPlatformAdmin,
      teamName,
    });
  }

  // Ensure staging QA league exists
  const creatorId = spawnedUsers[0].id;
  const { data: existingLeague } = await admin
    .from("leagues")
    .select("id")
    .eq("slug", leagueSlug)
    .maybeSingle();

  let leagueId = existingLeague?.id;
  if (!leagueId) {
    const { data: createdLeague, error: leagueError } = await admin
      .from("leagues")
      .insert({
        slug: leagueSlug,
        name: `QA Staging Arena (${count} Coaches)`,
        regulation_id: regulation.id,
        created_by: creatorId,
        status: initDraftSession ? "drafting" : "active",
        visibility: "private",
        config: {
          schema_version: "pdlm.ruleset.v1",
          format: {
            regulation_code: CHAMPIONS_REG_MD_CODE,
            enforce_active_date_window: true,
            level_50_auto_adjust: true,
            species_clause: true,
            item_clause: true,
            enabled_gimmick_slugs: ["mega_evolution"],
          },
          economy: {
            economy_mode: "point_budget",
            point_budget_cap: 100,
            min_roster_size: 8,
            max_roster_size: 10,
            active_gameday_squad_size: 6,
            captain_slot_cap: 1,
          },
          draft: {
            planned_coach_count: count,
            draft_order_type: "snake",
            live_pick_clock_seconds: 120,
            async_pick_window_hours: 8,
            chess_bank_timer_seconds: 600,
            timeout_fallback_behavior: "auto_queue_then_bpa",
            odd_coach_bye_handling: "rotate_bye_round",
          },
        },
        ruleset_hash: `qa-staging-${count}`,
      })
      .select("id")
      .single();

    if (leagueError || !createdLeague) {
      return NextResponse.json(
        { error: leagueError?.message ?? "Failed creating QA staging league" },
        { status: 500 }
      );
    }
    leagueId = createdLeague.id;
  }

  // Upsert all spawned accounts as league members
  const memberRows = spawnedUsers.map((u, idx) => ({
    league_id: leagueId,
    user_id: u.id,
    role: u.leagueRole,
    is_playing: u.isPlaying,
    team_name: u.teamName,
    seed: idx + 1,
    draft_budget_remaining: 100,
    status: "active",
  }));

  const { data: upsertedMembers, error: membersError } = await admin
    .from("league_members")
    .upsert(memberRows, { onConflict: "league_id,user_id" })
    .select("id, user_id, team_name");

  if (membersError || !upsertedMembers) {
    return NextResponse.json(
      { error: membersError?.message ?? "Failed upserting members" },
      { status: 500 }
    );
  }

  let draftSessionId: string | null = null;
  let draftOrder: string[] = [];

  if (initDraftSession) {
    // Clear prior draft artifacts if re-initializing same slug
    await admin.from("draft_sessions").delete().eq("league_id", leagueId);
    await admin.from("rosters").delete().eq("league_id", leagueId);

    const { data: legalPoolRows } = await admin
      .from("regulation_legal_pools")
      .select(
        "species_id, default_point_cost, default_tier, species_catalog ( id, slug, name_en, dex_number, is_mega, type_primary, type_secondary, base_stats, abilities, sprite_path )"
      )
      .eq("regulation_id", regulation.id)
      .eq("is_legal", true)
      .order("species_id", { ascending: true });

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
        is_mega: cat?.is_mega ?? false,
        type_primary: cat?.type_primary ?? "Normal",
        type_secondary: cat?.type_secondary ?? null,
        base_stats: cat?.base_stats ?? {},
        abilities: cat?.abilities ?? [],
        sprite_path: cat?.sprite_path ?? null,
      };
    });

    const snapshotHash = sha256Hex(serializeCanonicalJson(snapshotEntries));

    const { data: snapshotRow, error: snapErr } = await admin
      .from("league_board_snapshots")
      .insert({
        league_id: leagueId,
        snapshot_hash: snapshotHash,
        economy_model: "point_budget",
        budget_per_coach: 100,
        entries: snapshotEntries,
        created_by: creatorId,
      })
      .select("id")
      .single();

    if (snapErr || !snapshotRow) {
      return NextResponse.json(
        { error: snapErr?.message ?? "Failed creating QA draft snapshot" },
        { status: 500 }
      );
    }

    // Order draft deterministically for QA:
    // Pick #1 = coach_a, Pick #2 = coach_b, Pick #3 = playing_commissioner,
    // followed by remaining spawned members up to `count` (preserving odd-coach count!)
    const memberIdByUserId = new Map(
      upsertedMembers.map((m) => [m.user_id, m.id])
    );
    const byRole = new Map(
      spawnedUsers.map((u) => [u.role, memberIdByUserId.get(u.id)!])
    );

    const priorityIds = [
      byRole.get("coach_a"),
      byRole.get("coach_b"),
      byRole.get("playing_commissioner"),
    ].filter((id): id is string => Boolean(id));

    const remainingIds = spawnedUsers
      .map((u) => memberIdByUserId.get(u.id)!)
      .filter((id) => !priorityIds.includes(id));

    draftOrder = [...priorityIds, ...remainingIds].slice(0, count);

    const { data: createdSession, error: dsErr } = await admin
      .from("draft_sessions")
      .insert({
        league_id: leagueId,
        board_snapshot_id: snapshotRow.id,
        draft_type: "snake",
        status: "live",
        total_rounds: 10,
        pick_timer_seconds: 120,
        current_pick_number: 1,
        current_turn_member_id: draftOrder[0],
        turn_expires_at: new Date(Date.now() + 120_000).toISOString(),
        draft_order: draftOrder,
        started_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (dsErr || !createdSession) {
      return NextResponse.json(
        { error: dsErr?.message ?? "Failed initializing QA draft session" },
        { status: 500 }
      );
    }
    draftSessionId = createdSession.id;
  }

  return NextResponse.json({
    leagueId,
    leagueSlug,
    spawnedCount: spawnedUsers.length,
    draftSessionId,
    draftOrder,
    accounts: spawnedUsers.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role,
      leagueRole: u.leagueRole,
      isPlaying: u.isPlaying,
    })),
  });
}
