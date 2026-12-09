import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isQaHarnessEnabled } from "@/lib/qa/guard";
import { createQaAdminClient } from "@/lib/qa/admin-client";
import { QA_STAGING_LEAGUE_SLUG } from "@/lib/qa/roles";

const timeTravelSchema = z.object({
  shiftMinutes: z.number().int().min(-43200).max(43200),
  leagueSlug: z.string().min(3).max(64).optional(),
  matchId: z.string().uuid().optional(),
  target: z.enum(["matches", "rounds", "draft_sessions", "all"]).default("all"),
});

function shiftIsoTimestamp(
  iso: string | null,
  shiftMinutes: number,
  fallbackBaseMs: number
): string {
  const baseMs = iso ? Date.parse(iso) : fallbackBaseMs;
  return new Date(baseMs + shiftMinutes * 60_000).toISOString();
}

/**
 * Shifts match/round/draft timestamps on staging leagues to exercise OTS
 * simultaneous reveal gates (scheduled_time <= NOW()) and draft turn timers.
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

  const parsed = timeTravelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "shiftMinutes must be an integer between -43200 and 43200" },
      { status: 400 }
    );
  }

  const { shiftMinutes, matchId, target } = parsed.data;
  const leagueSlug = parsed.data.leagueSlug ?? QA_STAGING_LEAGUE_SLUG;
  const admin = createQaAdminClient();
  const nowMs = Date.now();

  const { data: league } = await admin
    .from("leagues")
    .select("id")
    .eq("slug", leagueSlug)
    .maybeSingle();

  if (!league && !matchId) {
    return NextResponse.json({
      shiftedMinutes: shiftMinutes,
      matchesUpdated: 0,
      roundsUpdated: 0,
      draftSessionsUpdated: 0,
      note: "No staging league found yet. Spawn coaches first.",
    });
  }

  let matchesUpdated = 0;
  let roundsUpdated = 0;
  let draftSessionsUpdated = 0;

  if (target === "matches" || target === "all") {
    const query = admin.from("matches").select("id, scheduled_time");
    const { data: matches } = matchId
      ? await query.eq("id", matchId)
      : await query.eq("league_id", league!.id);

    for (const match of matches ?? []) {
      const nextScheduled = shiftIsoTimestamp(
        match.scheduled_time,
        shiftMinutes,
        nowMs
      );
      const { error } = await admin
        .from("matches")
        .update({ scheduled_time: nextScheduled })
        .eq("id", match.id);
      if (!error) {
        matchesUpdated += 1;
      }
    }
  }

  if (league && (target === "rounds" || target === "all")) {
    const { data: rounds } = await admin
      .from("rounds")
      .select("id, starts_at, ends_at, ots_deadline")
      .eq("league_id", league.id);

    for (const round of rounds ?? []) {
      const { error } = await admin
        .from("rounds")
        .update({
          starts_at: shiftIsoTimestamp(round.starts_at, shiftMinutes, nowMs),
          ends_at: round.ends_at
            ? shiftIsoTimestamp(round.ends_at, shiftMinutes, nowMs)
            : null,
          ots_deadline: round.ots_deadline
            ? shiftIsoTimestamp(round.ots_deadline, shiftMinutes, nowMs)
            : null,
        })
        .eq("id", round.id);
      if (!error) {
        roundsUpdated += 1;
      }
    }
  }

  if (league && (target === "draft_sessions" || target === "all")) {
    const { data: sessions } = await admin
      .from("draft_sessions")
      .select("id, turn_expires_at")
      .eq("league_id", league.id);

    for (const session of sessions ?? []) {
      if (!session.turn_expires_at) continue;
      const { error } = await admin
        .from("draft_sessions")
        .update({
          turn_expires_at: shiftIsoTimestamp(
            session.turn_expires_at,
            shiftMinutes,
            nowMs
          ),
        })
        .eq("id", session.id);
      if (!error) {
        draftSessionsUpdated += 1;
      }
    }
  }

  return NextResponse.json({
    shiftedMinutes: shiftMinutes,
    matchesUpdated,
    roundsUpdated,
    draftSessionsUpdated,
    effectiveNow: new Date(nowMs + shiftMinutes * 60_000).toISOString(),
  });
}
