"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const acceptInviteSchema = z.object({
  token: z.string().trim().min(3).max(80),
  teamName: z.string().trim().min(2, "Team name must be at least 2 characters.").max(60),
  teamLogoUrl: z.string().max(600).nullable().optional(),
  primaryColor: z
    .string()
    .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
    .default("#D92D3A"),
  secondaryColor: z
    .string()
    .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
    .default("#1A202C"),
});

const createEmailInviteSchema = z.object({
  leagueId: z.string().regex(UUID_REGEX, "Invalid league ID."),
  email: z.string().trim().email("Please enter a valid email address."),
});

const memberLobbySchema = z.object({
  leagueId: z.string().regex(UUID_REGEX, "Invalid league ID."),
  memberId: z.string().regex(UUID_REGEX, "Invalid member ID."),
});

const leagueOnlySchema = z.object({
  leagueId: z.string().regex(UUID_REGEX, "Invalid league ID."),
});

const pauseResumeSchema = z.object({
  leagueId: z.string().regex(UUID_REGEX, "Invalid league ID."),
  draftSessionId: z.string().regex(UUID_REGEX, "Invalid draft session ID."),
  action: z.enum(["pause", "resume"]),
});

function revalidateLeagueAll(leagueId: string) {
  revalidatePath("/en");
  revalidatePath("/pt-BR");
  revalidatePath(`/en/leagues/${leagueId}`);
  revalidatePath(`/pt-BR/leagues/${leagueId}`);
  revalidatePath(`/en/leagues/${leagueId}/draft/lobby`);
  revalidatePath(`/pt-BR/leagues/${leagueId}/draft/lobby`);
  revalidatePath(`/en/leagues/${leagueId}/draft`);
  revalidatePath(`/pt-BR/leagues/${leagueId}/draft`);
}

export async function acceptLeagueInviteAction(rawInput: unknown) {
  const parsed = acceptInviteSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid onboarding input.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Sign in required to join this league." };
  }

  const { token, teamName, teamLogoUrl, primaryColor, secondaryColor } =
    parsed.data;

  const { data, error } = await supabase.rpc("accept_league_invite", {
    p_token: token,
    p_team_name: teamName,
    p_team_logo_url: teamLogoUrl ?? null,
    p_primary_color: primaryColor,
    p_secondary_color: secondaryColor,
  });

  if (error) {
    return { ok: false as const, error: error.message };
  }

  const payload = data as {
    league_id: string;
    league_slug: string;
    already_member: boolean;
  };
  revalidateLeagueAll(payload.league_id);

  return {
    ok: true as const,
    leagueId: payload.league_id,
    leagueSlug: payload.league_slug,
    alreadyMember: payload.already_member,
  };
}

export async function createEmailInviteAction(rawInput: unknown) {
  const parsed = createEmailInviteSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid email invite input.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const token = `EMAIL-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;

  const { data: inviteRow, error } = await supabase
    .from("league_invites")
    .insert({
      league_id: parsed.data.leagueId,
      invite_type: "email",
      token,
      invited_email: parsed.data.email.toLowerCase(),
      max_uses: 1,
      uses_count: 0,
      status: "active",
      created_by: user.id,
    })
    .select("id, token, invited_email, status")
    .single();

  if (error || !inviteRow) {
    return {
      ok: false as const,
      error: error?.message ?? "Failed creating direct email invitation.",
    };
  }

  revalidateLeagueAll(parsed.data.leagueId);
  return {
    ok: true as const,
    invite: inviteRow,
  };
}

export async function regenerateLinkInviteAction(rawInput: unknown) {
  const parsed = leagueOnlySchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false as const, error: "Invalid league ID." };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const [{ data: league }, { count: joinedPlayingCount }] = await Promise.all([
    supabase
      .from("leagues")
      .select("id, config")
      .eq("id", parsed.data.leagueId)
      .single(),
    supabase
      .from("league_members")
      .select("id", { count: "exact", head: true })
      .eq("league_id", parsed.data.leagueId)
      .eq("status", "active")
      .eq("is_playing", true),
  ]);

  if (!league) {
    return { ok: false as const, error: "League not found." };
  }

  const cfg = (league.config ?? {}) as {
    draft?: { planned_coach_count?: number };
  };
  const planned = cfg.draft?.planned_coach_count ?? 8;
  const openSeats = Math.max(1, planned - (joinedPlayingCount ?? 0));

  await supabase
    .from("league_invites")
    .update({ status: "revoked" })
    .eq("league_id", league.id)
    .eq("invite_type", "link")
    .eq("status", "active");

  const token = `PDLM-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const { data: created, error } = await supabase
    .from("league_invites")
    .insert({
      league_id: league.id,
      invite_type: "link",
      token,
      max_uses: openSeats,
      uses_count: 0,
      status: "active",
      created_by: user.id,
    })
    .select("id, token, max_uses, uses_count, status")
    .single();

  if (error || !created) {
    return {
      ok: false as const,
      error: error?.message ?? "Failed generating capped invite link.",
    };
  }

  revalidateLeagueAll(league.id);
  return { ok: true as const, invite: created };
}

export async function removeLobbyCoachAction(rawInput: unknown) {
  const parsed = memberLobbySchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false as const, error: "Invalid coach removal request." };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("remove_lobby_coach", {
    p_league_id: parsed.data.leagueId,
    p_member_id: parsed.data.memberId,
  });

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateLeagueAll(parsed.data.leagueId);
  return { ok: true as const };
}

export async function startRandomizedDraftAction(rawInput: unknown) {
  const parsed = leagueOnlySchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false as const, error: "Invalid league ID." };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("start_randomized_draft", {
    p_league_id: parsed.data.leagueId,
  });

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateLeagueAll(parsed.data.leagueId);
  return {
    ok: true as const,
    result: data as {
      draft_session_id: string;
      status: string;
      draft_order: string[];
    },
  };
}

export async function pauseOrResumeDraftAction(rawInput: unknown) {
  const parsed = pauseResumeSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false as const, error: "Invalid draft control payload." };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("pause_or_resume_draft", {
    p_draft_session_id: parsed.data.draftSessionId,
    p_action: parsed.data.action,
  });

  if (error) {
    return { ok: false as const, error: error.message };
  }

  revalidateLeagueAll(parsed.data.leagueId);
  return {
    ok: true as const,
    result: data as { status: string; turn_expires_at?: string },
  };
}
