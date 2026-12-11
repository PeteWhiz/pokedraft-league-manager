"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "Invalid UUID format"
  );

const gameInputSchema = z.object({
  game_number: z.number().int().min(1).max(5),
  winner_member_id: uuidSchema.nullable(),
  coach_a_kos: z.number().int().min(0).max(6),
  coach_b_kos: z.number().int().min(0).max(6),
  coach_a_indirect_kos: z.number().int().min(0).max(6).default(0),
  coach_b_indirect_kos: z.number().int().min(0).max(6).default(0),
  replay_url: z.string().max(400).optional(),
});

const reportMatchResultSchema = z.object({
  leagueId: uuidSchema,
  matchId: uuidSchema,
  games: z.array(gameInputSchema).min(1).max(5),
});

const confirmMatchResultSchema = z.object({
  leagueId: uuidSchema,
  matchId: uuidSchema,
});

const overrideMatchResultSchema = z.object({
  leagueId: uuidSchema,
  matchId: uuidSchema,
  winnerMemberId: uuidSchema,
  gamesA: z.number().int().min(0).max(2),
  gamesB: z.number().int().min(0).max(2),
  justification: z
    .string()
    .trim()
    .min(15, "Commissioner override requires at least 15 characters of justification.")
    .max(1000),
});

const resolveDisputeSchema = z.object({
  leagueId: uuidSchema,
  disputeId: uuidSchema,
  rulingType: z.enum([
    "double_game_loss",
    "game_loss_disconnect",
    "desync_replay",
    "anti_skew_forfeit",
    "overturn_result",
    "emergency_rematch_valve",
  ]),
  justification: z
    .string()
    .trim()
    .min(15, "Commissioner ruling requires at least 15 characters of justification.")
    .max(1000),
  overrideWinnerMemberId: uuidSchema.nullable().optional(),
  overrideGamesA: z.number().int().min(0).max(5).nullable().optional(),
  overrideGamesB: z.number().int().min(0).max(5).nullable().optional(),
});

const transferOrphanedRosterSchema = z.object({
  leagueId: uuidSchema,
  outgoingMemberId: uuidSchema,
  replacementUserId: uuidSchema,
  newTeamName: z.string().trim().min(2).max(60),
  justification: z
    .string()
    .trim()
    .min(15, "Orphaned roster transfer requires at least 15 characters of justification.")
    .max(1000),
});

function revalidateSeasonPaths(leagueId: string) {
  revalidatePath(`/en/leagues/${leagueId}/standings`);
  revalidatePath(`/en/leagues/${leagueId}/governance`);
  revalidatePath(`/en/leagues/${leagueId}/matches`);
  revalidatePath(`/en/leagues/${leagueId}`);
}

export async function reportMatchResultAction(rawInput: unknown) {
  const parsed = reportMatchResultSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid match report payload.",
    };
  }

  const { leagueId, matchId, games } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data, error } = await supabase.rpc(
    "report_and_confirm_match_result",
    {
      p_match_id: matchId,
      p_games: games,
      p_action: "report",
    }
  );

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateSeasonPaths(leagueId);
  return {
    ok: true as const,
    result: data as {
      match_id: string;
      status: string;
      winner_member_id: string | null;
      coach_a_games_won: number;
      coach_b_games_won: number;
      coach_a_ko_diff: number;
      coach_b_ko_diff: number;
    },
  };
}

export async function confirmMatchResultAction(rawInput: unknown) {
  const parsed = confirmMatchResultSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid confirmation payload.",
    };
  }

  const { leagueId, matchId } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data, error } = await supabase.rpc(
    "report_and_confirm_match_result",
    {
      p_match_id: matchId,
      p_games: [],
      p_action: "confirm",
    }
  );

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateSeasonPaths(leagueId);
  return {
    ok: true as const,
    result: data as {
      match_id: string;
      status: string;
      winner_member_id: string | null;
      coach_a_games_won: number;
      coach_b_games_won: number;
      coach_a_ko_diff: number;
      coach_b_ko_diff: number;
    },
  };
}

export async function overrideMatchResultAction(rawInput: unknown) {
  const parsed = overrideMatchResultSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error:
        parsed.error.issues[0]?.message ?? "Invalid match override payload.",
    };
  }

  const { leagueId, matchId, winnerMemberId, gamesA, gamesB, justification } =
    parsed.data;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data, error } = await supabase.rpc(
    "commissioner_override_match_result",
    {
      p_match_id: matchId,
      p_winner_member_id: winnerMemberId,
      p_games_a: gamesA,
      p_games_b: gamesB,
      p_justification: justification,
    }
  );

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateSeasonPaths(leagueId);
  return {
    ok: true as const,
    result: data as {
      match_id: string;
      status: string;
      winner_member_id: string | null;
      coach_a_games_won: number;
      coach_b_games_won: number;
    },
  };
}

export async function resolveDisputeAction(rawInput: unknown) {
  const parsed = resolveDisputeSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid dispute ruling input.",
    };
  }

  const {
    leagueId,
    disputeId,
    rulingType,
    justification,
    overrideWinnerMemberId,
    overrideGamesA,
    overrideGamesB,
  } = parsed.data;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data, error } = await supabase.rpc("resolve_dispute_ruling", {
    p_dispute_id: disputeId,
    p_ruling_type: rulingType,
    p_justification: justification,
    p_override_winner_member_id: overrideWinnerMemberId ?? null,
    p_override_games_a: overrideGamesA ?? null,
    p_override_games_b: overrideGamesB ?? null,
  });

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateSeasonPaths(leagueId);
  return {
    ok: true as const,
    result: data as {
      dispute_id: string;
      match_id: string;
      ruling_type: string;
      match_status: string;
      rematch_token: string | null;
      preserved_games_count: number;
    },
  };
}

export async function transferOrphanedRosterAction(rawInput: unknown) {
  const parsed = transferOrphanedRosterSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid transfer payload.",
    };
  }

  const {
    leagueId,
    outgoingMemberId,
    replacementUserId,
    newTeamName,
    justification,
  } = parsed.data;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data, error } = await supabase.rpc("transfer_orphaned_roster", {
    p_league_id: leagueId,
    p_outgoing_member_id: outgoingMemberId,
    p_replacement_user_id: replacementUserId,
    p_new_team_name: newTeamName,
    p_justification: justification,
  });

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateSeasonPaths(leagueId);
  return {
    ok: true as const,
    result: data as {
      member_id: string;
      outgoing_user_id: string;
      replacement_user_id: string;
      team_name: string;
      preserved_roster_count: number;
      preserved_matches_count: number;
    },
  };
}
