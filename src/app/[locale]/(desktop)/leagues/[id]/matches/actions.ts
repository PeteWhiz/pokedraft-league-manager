"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  validateTeamSheet,
  type TeamSheetValidationError,
} from "@/lib/engine/team-sheet-validator";
import { loadTeamSheetContext } from "@/lib/engine/team-sheet-context";
import {
  buildGoogleCalendarUrl,
  generateMatchIcs,
} from "@/lib/integrations/calendar-ics";

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "Invalid UUID format"
  );

const submitOtsSchema = z.object({
  leagueId: uuidSchema,
  matchId: uuidSchema,
  rawPokepaste: z.string().min(1).max(20_000),
});

const availabilitySchema = z.object({
  leagueId: uuidSchema,
  matchId: uuidSchema,
  slots: z
    .array(
      z.object({
        slotStart: z.string().datetime(),
        slotEnd: z.string().datetime(),
      })
    )
    .max(96),
});

const lockScheduleSchema = z.object({
  leagueId: uuidSchema,
  matchId: uuidSchema,
  slotStartIso: z.string().datetime(),
});

const extensionSchema = z.object({
  leagueId: uuidSchema,
  matchId: uuidSchema,
  requestedUntilIso: z.string().datetime(),
  reason: z.string().trim().min(10, "Reason must be at least 10 characters.").max(500),
});

const activityLogSchema = z.object({
  leagueId: uuidSchema,
  matchId: uuidSchema,
  eventType: z.string().trim().min(3).max(64),
  message: z.string().trim().min(3).max(500),
  proofUrl: z.string().url().optional().or(z.literal("")),
});

const inspectDisputeSchema = z.object({
  disputeId: uuidSchema,
  justification: z
    .string()
    .trim()
    .min(15, "Inspection justification must be at least 15 non-whitespace characters.")
    .max(1000),
});

export type SubmitOtsResult =
  | {
      ok: true;
      sheetId: string;
      lockedAt: string;
      isRevealed: boolean;
      bothLocked: boolean;
    }
  | {
      ok: false;
      error: string;
      errors?: TeamSheetValidationError[];
    };

export async function submitAndLockTeamSheetAction(
  rawInput: unknown
): Promise<SubmitOtsResult> {
  const parsed = submitOtsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid OTS submission.",
    };
  }

  const { leagueId, matchId, rawPokepaste } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: "Authentication required to lock team sheet." };
  }

  const { data: league } = await supabase
    .from("leagues")
    .select("id, config, regulation_id")
    .eq("id", leagueId)
    .single();

  if (!league) {
    return { ok: false, error: "League not found." };
  }

  const { data: member } = await supabase
    .from("league_members")
    .select("id")
    .eq("league_id", leagueId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (!member) {
    return { ok: false, error: "Active league membership not found." };
  }

  // Validate against the actual target match's league and participant. A coach
  // in two leagues must not be able to choose the wrong roster/regulation.
  const { data: match } = await supabase
    .from("matches")
    .select("coach_a_member_id, coach_b_member_id, is_bye")
    .eq("id", matchId)
    .eq("league_id", league.id)
    .maybeSingle();
  if (!match || match.is_bye ||
      (match.coach_a_member_id !== member.id && match.coach_b_member_id !== member.id)) {
    return { ok: false, error: "Only competing coaches may lock an OTS for this match." };
  }

  const validationOptions = await loadTeamSheetContext(supabase, league, member.id);
  if (!validationOptions) {
    return { ok: false, error: "Could not load the current roster and regulation. Try again before locking." };
  }
  const validation = validateTeamSheet(rawPokepaste, validationOptions);

  if (!validation.valid) {
    return {
      ok: false,
      error:
        validation.errors[0]?.message ?? "Open Team Sheet validation failed.",
      errors: validation.errors,
    };
  }

  const { data: rpcRows, error: rpcError } = await supabase.rpc(
    "lock_and_evaluate_ots",
    {
      p_match_id: matchId,
      p_raw_pokepaste: rawPokepaste,
      p_parsed_team: validation.parsedSets,
      p_is_valid: true,
    }
  );

  if (rpcError || !Array.isArray(rpcRows) || rpcRows.length === 0) {
    return {
      ok: false,
      error: rpcError?.message ?? "Failed locking Open Team Sheet.",
    };
  }

  const locked = rpcRows[0] as {
    sheet_id: string;
    locked_at: string;
    is_revealed: boolean;
    both_locked: boolean;
  };

  revalidatePath(`/leagues/${leagueId}/matches/${matchId}`);
  revalidatePath(`/leagues/${leagueId}/matches`);

  return {
    ok: true,
    sheetId: locked.sheet_id,
    lockedAt: locked.locked_at,
    isRevealed: locked.is_revealed,
    bothLocked: locked.both_locked,
  };
}

export async function upsertMatchAvailabilityAction(
  rawInput: unknown
): Promise<{ ok: boolean; savedCount?: number; error?: string }> {
  const parsed = availabilitySchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: "Invalid availability slot payload." };
  }

  const { leagueId, matchId, slots } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Authentication required." };
  }

  const { data: member } = await supabase
    .from("league_members")
    .select("id")
    .eq("league_id", leagueId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (!member) {
    return { ok: false, error: "Active membership not found." };
  }

  const { error: delError } = await supabase
    .from("match_availability")
    .delete()
    .eq("match_id", matchId)
    .eq("member_id", member.id);

  if (delError) {
    return { ok: false, error: delError.message };
  }

  if (slots.length > 0) {
    const rows = slots.map((s) => ({
      match_id: matchId,
      league_id: leagueId,
      member_id: member.id,
      slot_start: s.slotStart,
      slot_end: s.slotEnd,
    }));

    const { error: insError } = await supabase
      .from("match_availability")
      .insert(rows);

    if (insError) {
      return { ok: false, error: insError.message };
    }
  }

  await supabase.from("match_activity_logs").insert({
    match_id: matchId,
    league_id: leagueId,
    actor_member_id: member.id,
    event_type: "availability_submitted",
    payload: { slot_count: slots.length },
  });

  revalidatePath(`/leagues/${leagueId}/matches/${matchId}`);
  return { ok: true, savedCount: slots.length };
}

export async function lockMatchScheduleAction(rawInput: unknown): Promise<{
  ok: boolean;
  scheduledTime?: string;
  icsContent?: string;
  googleCalendarUrl?: string;
  error?: string;
}> {
  const parsed = lockScheduleSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: "Invalid schedule lock timestamp." };
  }

  const { leagueId, matchId, slotStartIso } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Authentication required." };
  }

  const { data: member } = await supabase
    .from("league_members")
    .select("id")
    .eq("league_id", leagueId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (!member) {
    return { ok: false, error: "Active membership not found." };
  }

  const { data: match, error: updateErr } = await supabase
    .from("matches")
    .update({ scheduled_time: slotStartIso })
    .eq("id", matchId)
    .eq("league_id", leagueId)
    .select(
      "id, scheduled_time, coach_a_member_id, coach_b_member_id, round_id"
    )
    .single();

  if (updateErr || !match) {
    return {
      ok: false,
      error: updateErr?.message ?? "Failed locking match schedule.",
    };
  }

  await supabase.from("match_activity_logs").insert({
    match_id: matchId,
    league_id: leagueId,
    actor_member_id: member.id,
    event_type: "match_scheduled",
    payload: {
      scheduled_time: slotStartIso,
      calendar_fallback: "rfc5545_ics",
    },
  });

  const { data: league } = await supabase
    .from("leagues")
    .select("name")
    .eq("id", leagueId)
    .single();

  const { data: round } = await supabase
    .from("rounds")
    .select("label")
    .eq("id", match.round_id)
    .single();

  const { data: matchMembers } = await supabase
    .from("league_members")
    .select("id, team_name")
    .in(
      "id",
      [match.coach_a_member_id, match.coach_b_member_id].filter(Boolean)
    );

  const nameById = new Map(
    (matchMembers ?? []).map((m) => [m.id, m.team_name])
  );

  const calInput = {
    matchId,
    leagueName: league?.name ?? "PDLM League",
    roundLabel: round?.label ?? "Matchup",
    coachAName: nameById.get(match.coach_a_member_id) ?? "Coach A",
    coachBName:
      (match.coach_b_member_id && nameById.get(match.coach_b_member_id)) ??
      "Coach B",
    scheduledStartIso: slotStartIso,
    generatedAtIso: new Date().toISOString(),
  };

  revalidatePath(`/leagues/${leagueId}/matches/${matchId}`);
  revalidatePath(`/leagues/${leagueId}/matches`);

  return {
    ok: true,
    scheduledTime: slotStartIso,
    icsContent: generateMatchIcs(calInput),
    googleCalendarUrl: buildGoogleCalendarUrl(calInput),
  };
}

export async function requestMatchExtensionAction(
  rawInput: unknown
): Promise<{ ok: boolean; error?: string }> {
  const parsed = extensionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid extension request.",
    };
  }

  const { leagueId, matchId, requestedUntilIso, reason } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { ok: false, error: "Authentication required." };

  const { data: member } = await supabase
    .from("league_members")
    .select("id")
    .eq("league_id", leagueId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (!member) return { ok: false, error: "Active membership not found." };

  const { error } = await supabase.from("match_activity_logs").insert({
    match_id: matchId,
    league_id: leagueId,
    actor_member_id: member.id,
    event_type: "extension_requested",
    payload: {
      requested_until: requestedUntilIso,
      reason,
    },
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath(`/leagues/${leagueId}/matches/${matchId}`);
  return { ok: true };
}

export async function logMatchActivityAction(
  rawInput: unknown
): Promise<{ ok: boolean; error?: string }> {
  const parsed = activityLogSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid activity log entry.",
    };
  }

  const { leagueId, matchId, eventType, message, proofUrl } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { ok: false, error: "Authentication required." };

  const { data: member } = await supabase
    .from("league_members")
    .select("id")
    .eq("league_id", leagueId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (!member) return { ok: false, error: "Active membership not found." };

  const { error } = await supabase.from("match_activity_logs").insert({
    match_id: matchId,
    league_id: leagueId,
    actor_member_id: member.id,
    event_type: eventType,
    payload: {
      message,
      proof_url: proofUrl || null,
    },
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath(`/leagues/${leagueId}/matches/${matchId}`);
  return { ok: true };
}

export interface InspectedSheetRecord {
  sheet_id: string;
  match_id: string;
  league_id: string;
  member_id: string;
  raw_pokepaste: string;
  parsed_team: unknown;
  is_valid: boolean;
  locked_at: string | null;
  is_revealed: boolean;
  audit_log_id: string;
}

export async function inspectDisputedSheetAction(rawInput: unknown): Promise<
  | {
      ok: true;
      sheets: InspectedSheetRecord[];
      auditLogId: string;
    }
  | {
      ok: false;
      error: string;
    }
> {
  const parsed = inspectDisputeSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Justification must be at least 15 characters.",
    };
  }

  const { disputeId, justification } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Authentication required." };
  }

  const { data, error } = await supabase.rpc("inspect_disputed_sheet", {
    p_dispute_id: disputeId,
    p_justification: justification,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const sheets = (data ?? []) as InspectedSheetRecord[];
  const auditLogId = sheets[0]?.audit_log_id ?? "";

  return {
    ok: true,
    sheets,
    auditLogId,
  };
}
