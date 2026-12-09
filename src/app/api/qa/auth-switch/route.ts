import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isQaHarnessEnabled } from "@/lib/qa/guard";
import { createQaAdminClient } from "@/lib/qa/admin-client";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  getPersonaByRole,
  QA_BOT_PASSWORD,
  type QaPersonaRole,
} from "@/lib/qa/roles";

const authSwitchSchema = z.object({
  role: z.enum([
    "platform_admin",
    "playing_commissioner",
    "non_playing_commissioner",
    "co_commissioner",
    "coach_a",
    "coach_b",
    "spectator",
  ]),
});

/**
 * Real-JWT Role Impersonation endpoint.
 * Issues a genuine Supabase Auth JWT session cookie via signInWithPassword —
 * never mocks client React auth state (per .agents/rules/04-qa-and-testing.md).
 */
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

  const parsed = authSwitchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid QA impersonation role" },
      { status: 400 }
    );
  }

  const persona = getPersonaByRole(parsed.data.role as QaPersonaRole);
  const admin = createQaAdminClient();

  // Ensure target persona exists in auth.users with the staging password
  const { data: listData, error: listError } = await admin.auth.admin.listUsers(
    { page: 1, perPage: 200 }
  );
  if (listError) {
    return NextResponse.json({ error: listError.message }, { status: 500 });
  }

  let existing = listData.users.find(
    (u) => u.email?.toLowerCase() === persona.email.toLowerCase()
  );

  if (!existing) {
    const { data: created, error: createError } =
      await admin.auth.admin.createUser({
        email: persona.email,
        password: QA_BOT_PASSWORD,
        email_confirm: true,
        user_metadata: {
          display_name: persona.displayName,
          qa_bot: true,
        },
      });
    if (createError || !created.user) {
      return NextResponse.json(
        { error: createError?.message ?? "Failed to create persona account" },
        { status: 500 }
      );
    }
    existing = created.user;
  }

  await admin.from("profiles").upsert(
    {
      id: existing.id,
      username: persona.username,
      display_name: persona.displayName,
      is_platform_admin: persona.isPlatformAdmin,
    },
    { onConflict: "id" }
  );

  // Sign in using the SSR publishable client so real Supabase Auth JWT cookies are written
  const supabase = await createServerSupabaseClient();
  const { data: signInData, error: signInError } =
    await supabase.auth.signInWithPassword({
      email: persona.email,
      password: QA_BOT_PASSWORD,
    });

  if (signInError || !signInData.session || !signInData.user) {
    return NextResponse.json(
      { error: signInError?.message ?? "Failed to issue Supabase Auth JWT" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    switchedAt: new Date().toISOString(),
    persona: persona.role,
    user: {
      id: signInData.user.id,
      email: signInData.user.email,
      displayName: persona.displayName,
      leagueRole: persona.leagueRole,
      isPlaying: persona.isPlaying,
      isPlatformAdmin: persona.isPlatformAdmin,
    },
    tokenType: signInData.session.token_type,
    expiresAt: signInData.session.expires_at,
  });
}
