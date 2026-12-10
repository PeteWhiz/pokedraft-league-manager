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
  initMatchFixture: z.boolean().optional().default(false),
  initSeasonFixture: z.boolean().optional().default(false),
  includeDressRehearsalExtras: z.boolean().optional().default(false),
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

  const {
    count,
    initDraftSession,
    initMatchFixture,
    initSeasonFixture,
    includeDressRehearsalExtras,
  } = parsed.data;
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
          schedule: {
            schedule_format: includeDressRehearsalExtras
              ? "swiss"
              : "round_robin",
            regular_season_rounds: includeDressRehearsalExtras ? 1 : 7,
            match_format: "bo3",
            playoff_qualifier_count: Math.min(4, count),
            play_in_bracket_enabled: false,
          },
          scoring: {
            scoring_model: "weighted_bo3",
            tiebreaker_cascade: [
              "game_diff",
              "h2h",
              "swiss_owp",
              "swiss_oowp",
              "ko_diff",
              "play_in",
            ],
            three_way_h2h_mini_league: true,
            swiss_owp_exclude_byes: true,
            indirect_ko_attribution: true,
          },
          governance: {
            waiver_system: "fab",
            fab_budget: 100,
            trade_deadline_round: 5,
            mid_season_drop_add_limit: 3,
            is_playing_commissioner: true,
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

  let matchFixture: {
    roundId: string;
    matchId: string;
    disputedMatchId: string;
    disputeId: string;
    commPokepaste: string;
    coachBPokepaste: string;
  } | null = null;

  if (initMatchFixture) {
    const memberIdByUserId = new Map(
      upsertedMembers.map((m) => [m.user_id, m.id])
    );
    const commUser = spawnedUsers.find((u) => u.role === "playing_commissioner");
    const coachBUser = spawnedUsers.find((u) => u.role === "coach_b");

    if (commUser && coachBUser) {
      const commMemberId = memberIdByUserId.get(commUser.id)!;
      const coachBMemberId = memberIdByUserId.get(coachBUser.id)!;

      await admin.from("rosters").delete().eq("league_id", leagueId);
      await admin.from("rounds").delete().eq("league_id", leagueId);

      // 6 distinct Reg Set M-D species for Playing Commissioner + 6 for Coach B
      const commSpeciesIds = [
        "30000000-0000-0000-0000-000000000001", // Incineroar
        "30000000-0000-0000-0000-000000000003", // Amoonguss
        "30000000-0000-0000-0000-000000000004", // Tornadus
        "30000000-0000-0000-0000-000000000006", // Urshifu-Rapid-Strike
        "30000000-0000-0000-0000-000000000011", // Gholdengo
        "30000000-0000-0000-0000-000000000015", // Charizard-Mega-Y
      ];
      const coachBSpeciesIds = [
        "30000000-0000-0000-0000-000000000002", // Rillaboom
        "30000000-0000-0000-0000-000000000007", // Archaludon
        "30000000-0000-0000-0000-000000000008", // Pelipper
        "30000000-0000-0000-0000-000000000012", // Kingambit
        "30000000-0000-0000-0000-000000000013", // Farigiraf
        "30000000-0000-0000-0000-000000000017", // Metagross-Mega
      ];

      await admin.from("rosters").insert([
        ...commSpeciesIds.map((spId) => ({
          league_id: leagueId,
          member_id: commMemberId,
          species_id: spId,
          acquisition_source: "draft",
          point_cost: 15,
          is_active: true,
        })),
        ...coachBSpeciesIds.map((spId) => ({
          league_id: leagueId,
          member_id: coachBMemberId,
          species_id: spId,
          acquisition_source: "draft",
          point_cost: 15,
          is_active: true,
        })),
      ]);

      const { data: roundRow } = await admin
        .from("rounds")
        .insert({
          league_id: leagueId,
          round_number: 1,
          stage: "regular",
          label: "Week 1",
          status: "active",
        })
        .select("id")
        .single();

      if (roundRow) {
        const futureIso = new Date(Date.now() + 6 * 3600_000).toISOString();
        const { data: match1 } = await admin
          .from("matches")
          .insert({
            league_id: leagueId,
            round_id: roundRow.id,
            coach_a_member_id: commMemberId,
            coach_b_member_id: coachBMemberId,
            best_of: 3,
            scheduled_time: futureIso,
            status: "scheduled",
          })
          .select("id")
          .single();

        // Match 2: disputed match between Coach A and Coach B with unrevealed locked sheet for Coach B
        const coachAUser = spawnedUsers.find((u) => u.role === "coach_a");
        const coachAMemberId = coachAUser
          ? memberIdByUserId.get(coachAUser.id)!
          : commMemberId;

        const { data: match2 } = await admin
          .from("matches")
          .insert({
            league_id: leagueId,
            round_id: roundRow.id,
            coach_a_member_id: coachAMemberId,
            coach_b_member_id: coachBMemberId,
            best_of: 3,
            scheduled_time: futureIso,
            status: "disputed",
          })
          .select("id")
          .single();

        const coachBPokepaste = [
          "Rillaboom @ Assault Vest\nAbility: Grassy Surge\nLevel: 50\nEVs: 252 HP / 116 Atk / 140 Spe\nAdamant Nature\n- Grassy Glide\n- Wood Hammer\n- Fake Out\n- Protect",
          "Archaludon @ Leftovers\nAbility: Stamina\nLevel: 50\nEVs: 252 HP / 252 SpA / 4 Spe\nModest Nature\n- Electro Shot\n- Protect",
          "Pelipper @ Focus Sash\nAbility: Drizzle\nLevel: 50\nEVs: 4 HP / 252 SpA / 252 Spe\nTimid Nature\n- Tailwind\n- Protect",
          "Kingambit @ Black Glasses\nAbility: Defiant\nLevel: 50\nEVs: 252 HP / 252 Atk / 4 Spe\nAdamant Nature\n- Protect",
          "Farigiraf @ Sitrus Berry\nAbility: Armor Tail\nLevel: 50\nEVs: 252 HP / 252 Def / 4 SpD\nBold Nature\n- Trick Room\n- Hyper Voice",
          "Metagross-Mega @ Metagrossite\nAbility: Tough Claws\nLevel: 50\nEVs: 4 HP / 252 Atk / 252 Spe\nJolly Nature\n- Protect",
        ].join("\n\n");

        const commPokepaste = [
          "Incineroar @ Safety Goggles\nAbility: Intimidate\nLevel: 50\nEVs: 252 HP / 4 Atk / 252 Spe\nJolly Nature\n- Fake Out\n- Flare Blitz\n- Parting Shot\n- Protect",
          "Amoonguss @ Rocky Helmet\nAbility: Regenerator\nLevel: 50\nEVs: 252 HP / 252 Def / 4 SpD\nRelaxed Nature\nIVs: 0 Spe\n- Spore\n- Rage Powder\n- Pollen Puff\n- Protect",
          "Tornadus @ Covert Cloak\nAbility: Prankster\nLevel: 50\nEVs: 4 HP / 252 SpA / 252 Spe\nTimid Nature\n- Bleakwind Storm\n- Tailwind\n- Protect",
          "Urshifu-Rapid-Strike @ Choice Scarf\nAbility: Unseen Fist\nLevel: 50\nEVs: 4 HP / 252 Atk / 252 Spe\nJolly Nature\n- Surging Strikes\n- Close Combat",
          "Gholdengo @ Life Orb\nAbility: Good as Gold\nLevel: 50\nEVs: 4 HP / 252 SpA / 252 Spe\nTimid Nature\n- Make It Rain\n- Protect",
          "Charizard-Mega-Y @ Charizardite Y\nAbility: Drought\nLevel: 50\nEVs: 4 HP / 252 SpA / 252 Spe\nTimid Nature\n- Heat Wave\n- Protect",
        ].join("\n\n");

        if (match2) {
          await admin.from("team_sheets").insert({
            match_id: match2.id,
            league_id: leagueId,
            member_id: coachBMemberId,
            user_id: coachBUser.id,
            raw_pokepaste: coachBPokepaste,
            parsed_team: [],
            is_valid: true,
            locked_at: new Date().toISOString(),
            is_revealed: false,
          });

          const { data: disputeRow } = await admin
            .from("disputes")
            .insert({
              league_id: leagueId,
              match_id: match2.id,
              opened_by_member_id: coachAMemberId,
              reason: "Verify Coach B unrevealed Mega Stone & item legality.",
              status: "open",
            })
            .select("id")
            .single();

          if (match1 && disputeRow) {
            matchFixture = {
              roundId: roundRow.id,
              matchId: match1.id,
              disputedMatchId: match2.id,
              disputeId: disputeRow.id,
              commPokepaste,
              coachBPokepaste,
            };
          }
        }
      }
    }
  }

  let seasonFixture: {
    roundId: string;
    reportableMatchId: string;
    completedMatchId: string;
    disputedMatchId: string;
    disputeId: string;
    antiSkewMatchId?: string;
    antiSkewDisputeId?: string;
    replacementUserId: string;
    replacementEmail: string;
    outgoingMemberId: string;
  } | null = null;

  if (initSeasonFixture) {
    const memberIdByUserId = new Map(
      upsertedMembers.map((m) => [m.user_id, m.id])
    );
    const commUser = spawnedUsers.find(
      (u) => u.role === "playing_commissioner"
    );
    const coachAUser = spawnedUsers.find((u) => u.role === "coach_a");
    const coachBUser = spawnedUsers.find((u) => u.role === "coach_b");
    const bot4User =
      spawnedUsers.find(
        (u) =>
          u.isPlaying &&
          u.id !== commUser?.id &&
          u.id !== coachAUser?.id &&
          u.id !== coachBUser?.id
      ) ?? spawnedUsers[spawnedUsers.length - 1];

    // Ensure an unattached replacement profile exists for Orphaned Roster Transfer QA
    const replacementEmail = "qa_replacement@pdlm.local";
    let replacementUserId = existingByEmail.get(replacementEmail);
    if (!replacementUserId) {
      const { data: repCreated } = await admin.auth.admin.createUser({
        email: replacementEmail,
        password: QA_BOT_PASSWORD,
        email_confirm: true,
        user_metadata: { display_name: "Replacement Coach QA", qa_bot: true },
      });
      replacementUserId = repCreated.user?.id;
    }
    if (replacementUserId) {
      await admin.from("profiles").upsert(
        {
          id: replacementUserId,
          username: "qa_replacement",
          display_name: "Replacement Coach QA",
          is_platform_admin: false,
        },
        { onConflict: "id" }
      );
      await admin
        .from("league_members")
        .delete()
        .eq("league_id", leagueId)
        .eq("user_id", replacementUserId);
    }

    // Ensure snapshot exists for Trade & Waiver lookups
    const { data: existingSnap } = await admin
      .from("league_board_snapshots")
      .select("id")
      .eq("league_id", leagueId)
      .maybeSingle();

    if (!existingSnap) {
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
      await admin.from("league_board_snapshots").insert({
        league_id: leagueId,
        snapshot_hash: sha256Hex(serializeCanonicalJson(snapshotEntries)),
        economy_model: "point_budget",
        budget_per_coach: 100,
        entries: snapshotEntries,
        created_by: creatorId,
      });
    }

    if (commUser && coachAUser && coachBUser && bot4User && replacementUserId) {
      const commMemberId = memberIdByUserId.get(commUser.id)!;
      const coachAMemberId = memberIdByUserId.get(coachAUser.id)!;
      const coachBMemberId = memberIdByUserId.get(coachBUser.id)!;
      const bot4MemberId = memberIdByUserId.get(bot4User.id)!;

      await admin.from("trades").delete().eq("league_id", leagueId);
      await admin.from("waiver_claims").delete().eq("league_id", leagueId);
      await admin.from("rosters").delete().eq("league_id", leagueId);
      await admin.from("rounds").delete().eq("league_id", leagueId);

      // Seed 4 distinct rosters using deterministic seed species 0001..0016
      const rosterPlan: Array<{ memberId: string; speciesIds: string[] }> = [
        {
          memberId: commMemberId,
          speciesIds: [
            "30000000-0000-0000-0000-000000000001",
            "30000000-0000-0000-0000-000000000003",
            "30000000-0000-0000-0000-000000000004",
            "30000000-0000-0000-0000-000000000015",
          ],
        },
        {
          memberId: coachBMemberId,
          speciesIds: [
            "30000000-0000-0000-0000-000000000002",
            "30000000-0000-0000-0000-000000000007",
            "30000000-0000-0000-0000-000000000008",
            "30000000-0000-0000-0000-000000000017",
          ],
        },
        {
          memberId: coachAMemberId,
          speciesIds: [
            "30000000-0000-0000-0000-000000000005",
            "30000000-0000-0000-0000-000000000006",
            "30000000-0000-0000-0000-000000000009",
            "30000000-0000-0000-0000-000000000016",
          ],
        },
        {
          memberId: bot4MemberId,
          speciesIds: [
            "30000000-0000-0000-0000-000000000010",
            "30000000-0000-0000-0000-000000000011",
            "30000000-0000-0000-0000-000000000012",
            "30000000-0000-0000-0000-000000000018",
          ],
        },
      ];

      await admin.from("rosters").insert(
        rosterPlan.flatMap((grp) =>
          grp.speciesIds.map((spId) => ({
            league_id: leagueId,
            member_id: grp.memberId,
            species_id: spId,
            acquisition_source: "draft",
            point_cost: 15,
            is_active: true,
          }))
        )
      );

      const { data: roundRow } = await admin
        .from("rounds")
        .insert({
          league_id: leagueId,
          round_number: 1,
          stage: "regular",
          label: "Week 1",
          status: "active",
        })
        .select("id")
        .single();

      if (roundRow) {
        const { data: reportableMatch } = await admin
          .from("matches")
          .insert({
            league_id: leagueId,
            round_id: roundRow.id,
            coach_a_member_id: commMemberId,
            coach_b_member_id: coachBMemberId,
            best_of: 3,
            status: "scheduled",
          })
          .select("id")
          .single();

        const { data: completedMatch } = await admin
          .from("matches")
          .insert({
            league_id: leagueId,
            round_id: roundRow.id,
            coach_a_member_id: coachAMemberId,
            coach_b_member_id: bot4MemberId,
            best_of: 3,
            status: "completed",
            winner_member_id: coachAMemberId,
            coach_a_games_won: 2,
            coach_b_games_won: 1,
            coach_a_ko_diff: 3,
            coach_b_ko_diff: -3,
            completed_at: new Date().toISOString(),
          })
          .select("id")
          .single();

        if (completedMatch) {
          await admin.from("match_games").insert([
            {
              match_id: completedMatch.id,
              league_id: leagueId,
              game_number: 1,
              winner_member_id: coachAMemberId,
              coach_a_kos: 4,
              coach_b_kos: 2,
              coach_a_indirect_kos: 0,
              coach_b_indirect_kos: 0,
            },
            {
              match_id: completedMatch.id,
              league_id: leagueId,
              game_number: 2,
              winner_member_id: bot4MemberId,
              coach_a_kos: 2,
              coach_b_kos: 4,
              coach_a_indirect_kos: 0,
              coach_b_indirect_kos: 0,
            },
            {
              match_id: completedMatch.id,
              league_id: leagueId,
              game_number: 3,
              winner_member_id: coachAMemberId,
              coach_a_kos: 4,
              coach_b_kos: 1,
              coach_a_indirect_kos: 0,
              coach_b_indirect_kos: 0,
            },
          ]);
        }

        const { data: disputedMatch } = await admin
          .from("matches")
          .insert({
            league_id: leagueId,
            round_id: roundRow.id,
            coach_a_member_id: commMemberId,
            coach_b_member_id: coachAMemberId,
            best_of: 3,
            status: "disputed",
          })
          .select("id")
          .single();

        if (disputedMatch) {
          await admin.from("match_games").insert({
            match_id: disputedMatch.id,
            league_id: leagueId,
            game_number: 1,
            winner_member_id: commMemberId,
            coach_a_kos: 4,
            coach_b_kos: 2,
            coach_a_indirect_kos: 1,
            coach_b_indirect_kos: 0,
          });

          const { data: disputeRow } = await admin
            .from("disputes")
            .insert({
              league_id: leagueId,
              match_id: disputedMatch.id,
              opened_by_member_id: coachAMemberId,
              reason:
                "Relay disconnect occurred during Game 2 after Playing Comm won Game 1.",
              status: "open",
            })
            .select("id")
            .single();

          let antiSkewMatchId: string | undefined;
          let antiSkewDisputeId: string | undefined;

          if (includeDressRehearsalExtras) {
            const bot5User = spawnedUsers.find(
              (u) =>
                u.isPlaying &&
                u.id !== commUser.id &&
                u.id !== coachAUser.id &&
                u.id !== coachBUser.id &&
                u.id !== bot4User.id
            );
            if (bot5User) {
              const bot5MemberId = memberIdByUserId.get(bot5User.id);
              if (bot5MemberId) {
                await admin.from("matches").insert({
                  league_id: leagueId,
                  round_id: roundRow.id,
                  coach_a_member_id: bot5MemberId,
                  coach_b_member_id: null,
                  is_bye: true,
                  best_of: 3,
                  status: "bye",
                  winner_member_id: bot5MemberId,
                  coach_a_games_won: 2,
                  coach_b_games_won: 0,
                  completed_at: new Date().toISOString(),
                });
              }
            }

            const { data: antiSkewMatch } = await admin
              .from("matches")
              .insert({
                league_id: leagueId,
                round_id: roundRow.id,
                coach_a_member_id: coachAMemberId,
                coach_b_member_id: bot4MemberId,
                best_of: 3,
                status: "disputed",
              })
              .select("id")
              .single();

            if (antiSkewMatch) {
              antiSkewMatchId = antiSkewMatch.id;
              const { data: antiSkewDispute } = await admin
                .from("disputes")
                .insert({
                  league_id: leagueId,
                  match_id: antiSkewMatch.id,
                  opened_by_member_id: coachAMemberId,
                  reason:
                    "Scheduling no-show verified; requesting Anti-Skew Forfeit adjudication.",
                  status: "open",
                })
                .select("id")
                .single();
              antiSkewDisputeId = antiSkewDispute?.id;
            }
          }

          if (reportableMatch && completedMatch && disputeRow) {
            seasonFixture = {
              roundId: roundRow.id,
              reportableMatchId: reportableMatch.id,
              completedMatchId: completedMatch.id,
              disputedMatchId: disputedMatch.id,
              disputeId: disputeRow.id,
              antiSkewMatchId,
              antiSkewDisputeId,
              replacementUserId,
              replacementEmail,
              outgoingMemberId: bot4MemberId,
            };
          }
        }
      }
    }
  }

  return NextResponse.json({
    leagueId,
    leagueSlug,
    spawnedCount: spawnedUsers.length,
    draftSessionId,
    draftOrder,
    matchFixture,
    seasonFixture,
    accounts: spawnedUsers.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role,
      leagueRole: u.leagueRole,
      isPlaying: u.isPlaying,
    })),
  });
}
