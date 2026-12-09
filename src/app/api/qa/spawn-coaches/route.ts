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

const spawnSchema = z.object({
  count: z.union([z.literal(4), z.literal(8), z.literal(15), z.literal(32)]),
  leagueSlug: z.string().min(3).max(64).optional(),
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

  const { count } = parsed.data;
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
        status: "active",
        visibility: "private",
        config: {
          scoring: "weighted_bo3",
          draft_type: "snake",
          economy_model: "point_budget",
          budget_per_coach: 120,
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
    status: "active",
  }));

  const { error: membersError } = await admin
    .from("league_members")
    .upsert(memberRows, { onConflict: "league_id,user_id" });

  if (membersError) {
    return NextResponse.json({ error: membersError.message }, { status: 500 });
  }

  return NextResponse.json({
    leagueId,
    leagueSlug,
    spawnedCount: spawnedUsers.length,
    accounts: spawnedUsers.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role,
      leagueRole: u.leagueRole,
      isPlaying: u.isPlaying,
    })),
  });
}
