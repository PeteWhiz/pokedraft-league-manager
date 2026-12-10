"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  computePresetContentHash,
  createPresetBoardSchema,
} from "@/lib/governance/preset-boards";

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "Invalid UUID format"
  );

function revalidatePresetPaths() {
  revalidatePath("/en/presets");
  revalidatePath("/pt-BR/presets");
  revalidatePath("/en/leagues/new");
}

export async function createDraftPresetAction(rawInput: unknown) {
  const parsed = createPresetBoardSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid preset payload.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const {
    title,
    slug,
    description,
    regulation_code,
    economy_model,
    default_budget,
    entries,
  } = parsed.data;

  const { data: regulation } = await supabase
    .from("regulations")
    .select("id, code")
    .eq("code", regulation_code)
    .maybeSingle();

  if (!regulation) {
    return {
      ok: false as const,
      error: `Regulation "${regulation_code}" not found.`,
    };
  }

  const contentHash = computePresetContentHash({
    regulationCode: regulation.code,
    economyModel: economy_model,
    defaultBudget: default_budget,
    entries,
  });

  const { data: board, error: insertErr } = await supabase
    .from("preset_boards")
    .insert({
      creator_id: user.id,
      regulation_id: regulation.id,
      slug,
      title,
      description,
      version: 1,
      lifecycle_state: "draft",
      economy_model,
      default_budget,
      content_hash: contentHash,
    })
    .select("id, slug, version, lifecycle_state, content_hash")
    .single();

  if (insertErr || !board) {
    return {
      ok: false as const,
      error: insertErr?.message ?? "Failed creating draft preset board.",
    };
  }

  const entryRows = entries.map((e) => ({
    board_id: board.id,
    species_id: e.species_id,
    point_cost: e.point_cost,
    tier_label: e.tier_label,
    is_banned: e.is_banned,
    notes: e.notes ?? null,
  }));

  const { error: entriesErr } = await supabase
    .from("preset_board_entries")
    .insert(entryRows);

  if (entriesErr) {
    await supabase.from("preset_boards").delete().eq("id", board.id);
    return { ok: false as const, error: entriesErr.message };
  }

  revalidatePresetPaths();
  return {
    ok: true as const,
    board,
  };
}

export async function publishPresetBoardAction(boardIdRaw: unknown) {
  const parsedId = uuidSchema.safeParse(boardIdRaw);
  if (!parsedId.success) {
    return { ok: false as const, error: "Invalid preset board ID." };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data, error } = await supabase
    .from("preset_boards")
    .update({ lifecycle_state: "published" })
    .eq("id", parsedId.data)
    .select("id, lifecycle_state, published_at")
    .single();

  if (error || !data) {
    return {
      ok: false as const,
      error: error?.message ?? "Failed publishing preset board.",
    };
  }

  revalidatePresetPaths();
  return { ok: true as const, board: data };
}

export async function archivePresetBoardAction(boardIdRaw: unknown) {
  const parsedId = uuidSchema.safeParse(boardIdRaw);
  if (!parsedId.success) {
    return { ok: false as const, error: "Invalid preset board ID." };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data, error } = await supabase
    .from("preset_boards")
    .update({ lifecycle_state: "archived" })
    .eq("id", parsedId.data)
    .select("id, lifecycle_state, archived_at")
    .single();

  if (error || !data) {
    return {
      ok: false as const,
      error: error?.message ?? "Failed archiving preset board.",
    };
  }

  revalidatePresetPaths();
  return { ok: true as const, board: data };
}

export async function forkPresetBoardAction(boardIdRaw: unknown) {
  const parsedId = uuidSchema.safeParse(boardIdRaw);
  if (!parsedId.success) {
    return { ok: false as const, error: "Invalid preset board ID." };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false as const, error: "Authentication required." };
  }

  const { data: source } = await supabase
    .from("preset_boards")
    .select(
      "id, slug, title, description, regulation_id, economy_model, default_budget, content_hash"
    )
    .eq("id", parsedId.data)
    .single();

  if (!source) {
    return { ok: false as const, error: "Source preset board not found." };
  }

  const { data: existingVersions } = await supabase
    .from("preset_boards")
    .select("version")
    .eq("slug", source.slug)
    .order("version", { ascending: false })
    .limit(1);

  const nextVersion = (existingVersions?.[0]?.version ?? 1) + 1;

  const { data: forked, error: forkErr } = await supabase
    .from("preset_boards")
    .insert({
      creator_id: user.id,
      regulation_id: source.regulation_id,
      parent_board_id: source.id,
      slug: source.slug,
      title: source.title,
      description: source.description,
      version: nextVersion,
      lifecycle_state: "draft",
      economy_model: source.economy_model,
      default_budget: source.default_budget,
      content_hash: source.content_hash,
    })
    .select("id, slug, version, lifecycle_state")
    .single();

  if (forkErr || !forked) {
    return {
      ok: false as const,
      error: forkErr?.message ?? "Failed forking preset board.",
    };
  }

  const { data: sourceEntries } = await supabase
    .from("preset_board_entries")
    .select("species_id, point_cost, tier_label, is_banned, notes")
    .eq("board_id", source.id);

  if (sourceEntries && sourceEntries.length > 0) {
    await supabase.from("preset_board_entries").insert(
      sourceEntries.map((e) => ({
        board_id: forked.id,
        species_id: e.species_id,
        point_cost: e.point_cost,
        tier_label: e.tier_label,
        is_banned: e.is_banned,
        notes: e.notes,
      }))
    );
  }

  revalidatePresetPaths();
  return { ok: true as const, board: forked };
}

/**
 * Verifies PostgreSQL version-lock trigger (`55000`) blocks editing a published preset.
 */
export async function probePublishedPresetImmutabilityAction(
  boardIdRaw: unknown
) {
  const parsedId = uuidSchema.safeParse(boardIdRaw);
  if (!parsedId.success) {
    return {
      mutated: false,
      errorCode: "22023",
      errorMessage: "Invalid preset board ID.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("preset_boards")
    .update({ title: "Tampered Published Title" })
    .eq("id", parsedId.data);

  if (!error) {
    return {
      mutated: true,
      errorCode: null,
      errorMessage: null,
    };
  }

  return {
    mutated: false,
    errorCode: error.code ?? "55000",
    errorMessage: error.message,
  };
}
