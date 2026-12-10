// Supabase Edge Function (Deno): process-draft-timeouts
// Headless background worker processing expired draft_sessions turns
// (`turn_expires_at <= effective_now`), picking highest-ranked available
// species from the active coach's `draft_queues` or deterministic BPA fallback,
// and logging `auto_draft_timeout` in `league_audit_logs`.

import { createClient } from "npm:@supabase/supabase-js@2";

interface SnapshotEntry {
  species_id: string;
  slug?: string | null;
  name_en?: string | null;
  dex_number?: number | null;
  point_cost?: number | null;
  tier_label?: string | null;
  is_mega?: boolean | null;
  base_stats?: {
    hp?: number;
    atk?: number;
    def?: number;
    spa?: number;
    spd?: number;
    spe?: number;
  };
}

function getBst(entry: SnapshotEntry): number {
  const s = entry.base_stats ?? {};
  return (
    Number(s.hp ?? 80) +
    Number(s.atk ?? 80) +
    Number(s.def ?? 80) +
    Number(s.spa ?? 80) +
    Number(s.spd ?? 80) +
    Number(s.spe ?? 80)
  );
}

function computeNextMemberId(
  draftOrder: string[],
  draftType: string,
  nextPickNumber: number,
  totalRounds: number
): string | null {
  const coachCount = draftOrder.length;
  if (coachCount === 0 || nextPickNumber > coachCount * totalRounds) {
    return null;
  }
  const round = Math.floor((nextPickNumber - 1) / coachCount) + 1;
  const idxInRound = (nextPickNumber - 1) % coachCount;

  let reversed = false;
  if (draftType === "snake") {
    reversed = round % 2 === 0;
  } else if (draftType === "third_round_reversal" || draftType === "3rr") {
    if (round === 2 || round === 3) reversed = true;
    else if (round > 3) reversed = round % 2 === 1;
  }

  return reversed ? draftOrder[coachCount - 1 - idxInRound] : draftOrder[idxInRound];
}

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const secretKey =
    Deno.env.get("SUPABASE_SECRET_KEY") ??
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !secretKey) {
    return new Response(
      JSON.stringify({ error: "Missing Supabase service credentials." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  let body: { effective_now?: string; draft_session_id?: string } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const effectiveNow = body.effective_now ?? new Date().toISOString();
  const effectiveNowMs = Date.parse(effectiveNow);
  const admin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let query = admin
    .from("draft_sessions")
    .select("*")
    .eq("status", "live")
    .lte("turn_expires_at", effectiveNow);

  if (body.draft_session_id) {
    query = query.eq("id", body.draft_session_id);
  }

  const { data: expiredSessions, error: queryError } = await query;
  if (queryError) {
    return new Response(JSON.stringify({ error: queryError.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const processed: Array<Record<string, unknown>> = [];

  for (const ds of expiredSessions ?? []) {
    if (!ds.current_turn_member_id) continue;

    const { data: league } = await admin
      .from("leagues")
      .select("id, config")
      .eq("id", ds.league_id)
      .single();

    const { data: snapshot } = ds.board_snapshot_id
      ? await admin
          .from("league_board_snapshots")
          .select("entries, economy_model, budget_per_coach")
          .eq("id", ds.board_snapshot_id)
          .single()
      : await admin
          .from("league_board_snapshots")
          .select("entries, economy_model, budget_per_coach")
          .eq("league_id", ds.league_id)
          .order("created_at", { ascending: false })
          .limit(1)
          .single();

    const { data: existingPicks } = await admin
      .from("draft_picks")
      .select("species_id, member_id, cost_paid")
      .eq("draft_session_id", ds.id);

    const { data: memberRow } = await admin
      .from("league_members")
      .select("id, user_id, team_name, draft_budget_remaining")
      .eq("id", ds.current_turn_member_id)
      .single();

    const { data: queueRows } = await admin
      .from("draft_queues")
      .select("species_id, rank_order")
      .eq("draft_session_id", ds.id)
      .eq("member_id", ds.current_turn_member_id)
      .order("rank_order", { ascending: true });

    const takenIds = new Set((existingPicks ?? []).map((p) => p.species_id));
    const entries: SnapshotEntry[] = Array.isArray(snapshot?.entries)
      ? (snapshot.entries as SnapshotEntry[])
      : [];

    const remainingBudget = memberRow?.draft_budget_remaining ?? 100;
    const rawCfg = (league?.config ?? {}) as {
      economy?: { economy_mode?: string; captain_slot_cap?: number };
    };
    const economyMode =
      rawCfg.economy?.economy_mode ?? snapshot?.economy_model ?? "point_budget";
    const captainSlotCap = rawCfg.economy?.captain_slot_cap ?? 1;

    const entryMap = new Map(entries.map((e) => [e.species_id, e]));
    const megaUsed = (existingPicks ?? []).filter(
      (p) => p.member_id === ds.current_turn_member_id && entryMap.get(p.species_id)?.is_mega
    ).length;

    const isEligible = (entry: SnapshotEntry): boolean => {
      if (takenIds.has(entry.species_id)) return false;
      if (entry.is_mega && megaUsed >= captainSlotCap) return false;
      const cost = economyMode === "open" ? 0 : Number(entry.point_cost ?? 10);
      return cost <= remainingBudget;
    };

    let selected: SnapshotEntry | null = null;
    let source: "queue" | "bpa" = "bpa";

    for (const q of queueRows ?? []) {
      const candidate = entryMap.get(q.species_id);
      if (candidate && isEligible(candidate)) {
        selected = candidate;
        source = "queue";
        break;
      }
    }

    if (!selected) {
      const rankedBpa = entries
        .filter(isEligible)
        .sort((a, b) => {
          const costDiff = Number(b.point_cost ?? 10) - Number(a.point_cost ?? 10);
          if (costDiff !== 0) return costDiff;
          const bstDiff = getBst(b) - getBst(a);
          if (bstDiff !== 0) return bstDiff;
          const speDiff =
            Number(b.base_stats?.spe ?? 80) - Number(a.base_stats?.spe ?? 80);
          if (speDiff !== 0) return speDiff;
          return (
            Number(a.dex_number ?? 9999) - Number(b.dex_number ?? 9999)
          );
        });
      selected = rankedBpa[0] ?? null;
      source = "bpa";
    }

    if (!selected) continue;

    const costPaid =
      economyMode === "open" ? 0 : Number(selected.point_cost ?? 10);
    const draftOrder: string[] = Array.isArray(ds.draft_order)
      ? ds.draft_order
      : [];
    const coachCount = Math.max(1, draftOrder.length);
    const roundNumber = Math.floor((ds.current_pick_number - 1) / coachCount) + 1;
    const nextPickNumber = ds.current_pick_number + 1;
    const isCompleted = nextPickNumber > coachCount * ds.total_rounds;
    const nextMemberId = isCompleted
      ? null
      : computeNextMemberId(
          draftOrder,
          ds.draft_type,
          nextPickNumber,
          ds.total_rounds
        );
    const nextExpiresAt =
      !isCompleted && ds.pick_timer_seconds > 0
        ? new Date(effectiveNowMs + ds.pick_timer_seconds * 1000).toISOString()
        : null;

    const { data: insertedPick, error: pickErr } = await admin
      .from("draft_picks")
      .insert({
        draft_session_id: ds.id,
        league_id: ds.league_id,
        member_id: ds.current_turn_member_id,
        species_id: selected.species_id,
        pick_number: ds.current_pick_number,
        round_number: roundNumber,
        cost_paid: costPaid,
        tier_slot: selected.tier_label ?? null,
        is_auto_pick: true,
      })
      .select("id")
      .single();

    if (pickErr || !insertedPick) continue;

    await admin.from("rosters").insert({
      league_id: ds.league_id,
      member_id: ds.current_turn_member_id,
      species_id: selected.species_id,
      acquisition_source: "draft",
      point_cost: costPaid,
      tier_slot: selected.tier_label ?? null,
      is_active: true,
    });

    await admin
      .from("league_members")
      .update({
        draft_budget_remaining: Math.max(0, remainingBudget - costPaid),
      })
      .eq("id", ds.current_turn_member_id);

    await admin
      .from("draft_sessions")
      .update({
        current_pick_number: isCompleted
          ? ds.current_pick_number
          : nextPickNumber,
        current_turn_member_id: nextMemberId,
        turn_expires_at: nextExpiresAt,
        status: isCompleted ? "completed" : "live",
        completed_at: isCompleted ? effectiveNow : null,
      })
      .eq("id", ds.id);

    await admin
      .from("draft_queues")
      .delete()
      .eq("draft_session_id", ds.id)
      .eq("species_id", selected.species_id);

    await admin.from("league_audit_logs").insert({
      league_id: ds.league_id,
      actor_user_id: memberRow?.user_id ?? null,
      actor_member_id: ds.current_turn_member_id,
      action: "auto_draft_timeout",
      target_type: "draft_pick",
      target_id: insertedPick.id,
      justification: `Automatic draft pick triggered after pick timer expiry (${source}).`,
      metadata: {
        draft_session_id: ds.id,
        species_id: selected.species_id,
        source,
        pick_number: ds.current_pick_number,
        cost_paid: costPaid,
      },
    });

    await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
      },
      body: JSON.stringify({
        messages: [
          {
            topic: `draft:${ds.id}`,
            event: "draft:pick",
            payload: {
              pickId: insertedPick.id,
              draftSessionId: ds.id,
              leagueId: ds.league_id,
              pickNumber: ds.current_pick_number,
              roundNumber,
              speciesId: selected.species_id,
              speciesName: selected.name_en ?? selected.slug ?? "Unknown",
              memberId: ds.current_turn_member_id,
              teamName: memberRow?.team_name ?? "Coach",
              costPaid,
              tierSlot: selected.tier_label ?? null,
              isAutoPick: true,
              nextPickNumber,
              nextTurnMemberId: nextMemberId,
              nextTurnExpiresAt: nextExpiresAt,
              sessionStatus: isCompleted ? "completed" : "live",
            },
          },
        ],
      }),
    }).catch(() => {});

    processed.push({
      draftSessionId: ds.id,
      pickNumber: ds.current_pick_number,
      speciesId: selected.species_id,
      source,
    });
  }

  return new Response(
    JSON.stringify({ processedCount: processed.length, processed }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
});
