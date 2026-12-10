import { notFound } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { resolveLeagueAccentPair } from "@/lib/theme/league-accent";
import type { LeagueRulesetConfig } from "@/lib/governance/league-config";
import {
  TradeMachine,
  type RosterTradeOption,
  type VisibleTradeRecord,
} from "@/components/transactions/trade-machine";
import {
  WaiverWire,
  type FreeAgentOption,
  type WaiverClaimItem,
} from "@/components/transactions/waiver-wire";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LeagueTradesPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const column = UUID_REGEX.test(id) ? "id" : "slug";
  const { data: league } = await supabase
    .from("leagues")
    .select("id, name, slug, accent_color, regulation_id, config")
    .eq(column, id)
    .maybeSingle();

  if (!league) {
    notFound();
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [
    { data: members },
    { data: rosters },
    { data: snapshot },
    { data: analyticsRows },
    { data: tradesRows },
    { data: waiverRows },
  ] = await Promise.all([
    supabase
      .from("league_members")
      .select("id, user_id, team_name, role, is_playing, draft_budget_remaining, status")
      .eq("league_id", league.id)
      .eq("status", "active"),
    supabase
      .from("rosters")
      .select(
        "id, member_id, species_id, point_cost, tier_slot, species_catalog ( id, name_en, is_mega, type_primary, type_secondary, base_stats, abilities )"
      )
      .eq("league_id", league.id)
      .eq("is_active", true),
    supabase
      .from("league_board_snapshots")
      .select("entries")
      .eq("league_id", league.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("mv_species_analytics")
      .select("species_id, draft_count, avg_cost_paid")
      .eq("regulation_id", league.regulation_id),
    supabase
      .from("trades")
      .select(
        "id, proposer_member_id, recipient_member_id, status, fairness_score, proposer_notes, trade_items ( from_member_id, to_member_id, species_id, species_catalog ( name_en ) )"
      )
      .eq("league_id", league.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("waiver_claims")
      .select(
        "id, member_id, add_species_id, faab_bid, priority_rank, status, species_catalog ( name_en )"
      )
      .eq("league_id", league.id)
      .order("created_at", { ascending: false }),
  ]);

  const memberNameById = new Map(
    (members ?? []).map((m) => [m.id, m.team_name])
  );
  const callerMember = user
    ? (members ?? []).find((m) => m.user_id === user.id) ?? null
    : null;
  const callerIsCommissioner =
    callerMember?.role === "commissioner" ||
    callerMember?.role === "co_commissioner";

  const snapshotEntries = Array.isArray(snapshot?.entries)
    ? (snapshot.entries as Array<Record<string, unknown>>)
    : [];
  const snapshotMap = new Map<
    string,
    { point_cost?: number; tier_label?: string; name_en?: string }
  >();
  for (const e of snapshotEntries) {
    if (typeof e.species_id === "string") {
      snapshotMap.set(e.species_id, {
        point_cost: typeof e.point_cost === "number" ? e.point_cost : undefined,
        tier_label: typeof e.tier_label === "string" ? e.tier_label : undefined,
        name_en: typeof e.name_en === "string" ? e.name_en : undefined,
      });
    }
  }

  const analyticsMap = new Map(
    (analyticsRows ?? []).map((a) => [a.species_id, a])
  );

  const rosterOptions: RosterTradeOption[] = (rosters ?? []).map((r) => {
    const cat = Array.isArray(r.species_catalog)
      ? r.species_catalog[0]
      : r.species_catalog;
    const snap = snapshotMap.get(r.species_id);
    const mv = analyticsMap.get(r.species_id);
    const statsRaw = (cat?.base_stats ?? {}) as Record<string, number>;
    return {
      rosterId: r.id,
      memberId: r.member_id,
      speciesId: r.species_id,
      nameEn: cat?.name_en ?? snap?.name_en ?? "Unknown",
      pointCost: r.point_cost > 0 ? r.point_cost : (snap?.point_cost ?? 10),
      tierLabel: r.tier_slot ?? snap?.tier_label ?? "B",
      isMega: Boolean(cat?.is_mega),
      typePrimary: cat?.type_primary ?? "Normal",
      typeSecondary: cat?.type_secondary ?? null,
      baseStats: {
        hp: Number(statsRaw.hp ?? 80),
        atk: Number(statsRaw.atk ?? 80),
        def: Number(statsRaw.def ?? 80),
        spa: Number(statsRaw.spa ?? 80),
        spd: Number(statsRaw.spd ?? 80),
        spe: Number(statsRaw.spe ?? 80),
      },
      abilities: Array.isArray(cat?.abilities)
        ? (cat.abilities as string[])
        : [],
      draftCount: Number(mv?.draft_count ?? 0),
      avgCostPaid: Number(mv?.avg_cost_paid ?? 0),
      usageRate: Math.min(1, Number(mv?.draft_count ?? 0) / 10),
    };
  });

  const activeRosterSpeciesIds = new Set(rosterOptions.map((r) => r.speciesId));
  const freeAgents: FreeAgentOption[] = snapshotEntries
    .filter(
      (e) =>
        typeof e.species_id === "string" &&
        !activeRosterSpeciesIds.has(e.species_id)
    )
    .slice(0, 60)
    .map((e) => ({
      speciesId: e.species_id as string,
      nameEn: typeof e.name_en === "string" ? e.name_en : "Unknown",
      pointCost: typeof e.point_cost === "number" ? e.point_cost : 10,
      tierLabel: typeof e.tier_label === "string" ? e.tier_label : "B",
    }));

  const visibleTrades: VisibleTradeRecord[] = (tradesRows ?? []).map((t) => {
    const rawItems = Array.isArray(t.trade_items) ? t.trade_items : [];
    return {
      id: t.id,
      proposerMemberId: t.proposer_member_id,
      proposerName: memberNameById.get(t.proposer_member_id) ?? "Coach",
      recipientMemberId: t.recipient_member_id,
      recipientName: memberNameById.get(t.recipient_member_id) ?? "Partner",
      status: t.status,
      fairnessScore:
        t.fairness_score !== null ? Number(t.fairness_score) : null,
      proposerNotes: t.proposer_notes,
      items: rawItems.map((item) => {
        const sp = Array.isArray(item.species_catalog)
          ? item.species_catalog[0]
          : item.species_catalog;
        return {
          fromMemberId: item.from_member_id,
          toMemberId: item.to_member_id,
          speciesName: sp?.name_en ?? "Pokemon",
        };
      }),
    };
  });

  const visibleClaims: WaiverClaimItem[] = (waiverRows ?? []).map((w) => {
    const sp = Array.isArray(w.species_catalog)
      ? w.species_catalog[0]
      : w.species_catalog;
    return {
      id: w.id,
      memberId: w.member_id,
      memberName: memberNameById.get(w.member_id) ?? "Coach",
      addSpeciesName:
        sp?.name_en ?? snapshotMap.get(w.add_species_id)?.name_en ?? "Pokemon",
      faabBid: w.faab_bid,
      priorityRank: w.priority_rank,
      status: w.status,
    };
  });

  const config = (league.config ?? {}) as Partial<LeagueRulesetConfig>;
  const waiverSystem = config.governance?.waiver_system ?? "fab";
  const accentPair = resolveLeagueAccentPair(league.accent_color);

  return (
    <div className="flex flex-col gap-5">
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-5"
        style={{
          borderBottomWidth: "3px",
          borderBottomColor: accentPair.dark,
        }}
      >
        <div>
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="size-4 text-crimson" aria-hidden="true" />
            <span className="font-telemetry text-[11px] font-bold uppercase text-info">
              ROSTER TRANSACTIONS · {waiverSystem.toUpperCase()}
            </span>
          </div>
          <h1 className="mt-1 font-broadcast-heading text-2xl font-bold tracking-wide text-foreground">
            {league.name} · Trades &amp; Waiver Wire
          </h1>
        </div>
        <span className="font-telemetry text-xs text-muted-foreground">
          {visibleTrades.length} VISIBLE TRADES · {freeAgents.length} FREE
          AGENTS
        </span>
      </section>

      <TradeMachine
        leagueId={league.id}
        callerMemberId={callerMember?.id ?? null}
        callerIsCommissioner={callerIsCommissioner}
        coaches={(members ?? [])
          .filter((m) => m.is_playing)
          .map((m) => ({ memberId: m.id, teamName: m.team_name }))}
        rosterOptions={rosterOptions}
        trades={visibleTrades}
      />

      <WaiverWire
        leagueId={league.id}
        waiverSystem={waiverSystem}
        callerMemberId={callerMember?.id ?? null}
        callerFabRemaining={callerMember?.draft_budget_remaining ?? 0}
        callerIsCommissioner={callerIsCommissioner}
        freeAgents={freeAgents}
        callerRosterDrops={rosterOptions
          .filter((r) => r.memberId === callerMember?.id)
          .map((r) => ({ rosterId: r.rosterId, nameEn: r.nameEn }))}
        claims={visibleClaims}
      />
    </div>
  );
}
