import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { generateMatchIcs } from "@/lib/integrations/calendar-ics";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ matchId: string }> }
) {
  const { matchId } = await context.params;
  const supabase = await createServerSupabaseClient();

  const { data: match, error } = await supabase
    .from("matches")
    .select(
      "id, league_id, round_id, coach_a_member_id, coach_b_member_id, scheduled_time"
    )
    .eq("id", matchId)
    .maybeSingle();

  if (error || !match || !match.scheduled_time) {
    return NextResponse.json(
      { error: "Scheduled match not found or inaccessible." },
      { status: 404 }
    );
  }

  const { data: league } = await supabase
    .from("leagues")
    .select("name")
    .eq("id", match.league_id)
    .single();

  const { data: round } = await supabase
    .from("rounds")
    .select("label")
    .eq("id", match.round_id)
    .single();

  const { data: members } = await supabase
    .from("league_members")
    .select("id, team_name")
    .in(
      "id",
      [match.coach_a_member_id, match.coach_b_member_id].filter(Boolean)
    );

  const nameById = new Map((members ?? []).map((m) => [m.id, m.team_name]));

  const icsText = generateMatchIcs({
    matchId: match.id,
    leagueName: league?.name ?? "PDLM League",
    roundLabel: round?.label ?? "Matchup",
    coachAName: nameById.get(match.coach_a_member_id) ?? "Coach A",
    coachBName:
      (match.coach_b_member_id && nameById.get(match.coach_b_member_id)) ??
      "Coach B",
    scheduledStartIso: match.scheduled_time,
    generatedAtIso: new Date().toISOString(),
  });

  return new NextResponse(icsText, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="pdlm-match-${match.id.slice(0, 8)}.ics"`,
    },
  });
}
