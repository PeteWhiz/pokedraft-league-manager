import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitAndLockTeamSheetAction } from "@/app/[locale]/(desktop)/leagues/[id]/matches/actions";
import { loadTeamSheetContext } from "@/lib/engine/team-sheet-context";
import { validateTeamSheet } from "@/lib/engine/team-sheet-validator";

const mocks = vi.hoisted(() => ({
  createSupabase: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: mocks.createSupabase,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

const leagueId = "00000000-0000-0000-0000-000000000001";
const matchId = "00000000-0000-0000-0000-000000000002";
const memberId = "00000000-0000-0000-0000-000000000003";
const regulationId = "00000000-0000-0000-0000-000000000004";
const speciesId = "00000000-0000-0000-0000-000000000005";
const userId = "00000000-0000-0000-0000-000000000006";
const paste = "Incineroar @ Safety Goggles\nAbility: Intimidate\nLevel: 60\n- Protect";

function makeFixture() {
  const league = {
    id: leagueId,
    regulation_id: regulationId,
    config: {
      format: { level_50_auto_adjust: false, species_clause: false },
      economy: { active_gameday_squad_size: 1 },
    },
  };
  const rows: Record<string, Array<Record<string, unknown>>> = {
    leagues: [league],
    league_members: [{ id: memberId, league_id: leagueId, user_id: userId, status: "active" }],
    matches: [{
      id: matchId, league_id: leagueId, coach_a_member_id: memberId,
      coach_b_member_id: "other", is_bye: false,
    }],
    rosters: [{
      league_id: leagueId, member_id: memberId, is_active: true,
      species_id: speciesId,
      species_catalog: {
        id: speciesId, slug: "incineroar", name_en: "Incineroar", dex_number: 727,
        base_species_slug: null, is_mega: false, is_restricted: true,
        base_stats: { hp: 95, atk: 115, def: 90, spa: 80, spd: 90, spe: 60 },
        abilities: ["Intimidate"], type_primary: "Fire", type_secondary: "Dark",
      },
    }],
    regulations: [{
      id: regulationId, name: "Level 75 Pilot", level_cap: 75,
      species_clause: true, item_clause: false, max_restricted_per_team: 0,
      rules_metadata: {},
    }],
    regulation_legal_pools: [{
      regulation_id: regulationId, species_id: speciesId,
      is_legal: true, is_restricted_override: false,
    }],
    moves_catalog: [{ slug: "protect", name_en: "Protect", is_public_v1: true }],
    items_catalog: [{ slug: "safety-goggles", name_en: "Safety Goggles", is_public_v1: true,
      is_mega_stone: false, linked_species_slug: null }],
  };
  const failures = new Set<string>();
  const rpc = vi.fn().mockResolvedValue({
    data: [{ sheet_id: "sheet", locked_at: "2027-01-01T12:00:00Z",
      is_revealed: false, both_locked: false }],
    error: null,
  });
  const from = vi.fn((table: string) => {
    let result = [...(rows[table] ?? [])];
    const reply = (single: boolean) => ({
      data: failures.has(table) ? null : single ? result[0] ?? null : result,
      error: failures.has(table) ? { message: "unavailable" } : null,
    });
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => {
        result = result.filter((row) => row[column] === value);
        return query;
      },
      in: (column: string, values: unknown[]) => {
        result = result.filter((row) => values.includes(row[column]));
        return query;
      },
      order: () => query,
      single: () => Promise.resolve(reply(true)),
      maybeSingle: () => Promise.resolve(reply(true)),
      then: (resolve: (value: ReturnType<typeof reply>) => void) =>
        Promise.resolve(reply(false)).then(resolve),
    };
    return query;
  });
  const client = {
    from,
    rpc,
    auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
  };
  return { client, league, rows, failures, rpc, from };
}

describe("OTS action uses the same scoped registry as live preview", () => {
  let f: ReturnType<typeof makeFixture>;
  beforeEach(() => {
    vi.clearAllMocks();
    f = makeFixture();
    mocks.createSupabase.mockResolvedValue(f.client);
  });

  it("uses the chosen regulation's level cap and restricted override, then locks exactly the matching team", async () => {
    const context = await loadTeamSheetContext(
      f.client as unknown as Parameters<typeof loadTeamSheetContext>[0],
      f.league, memberId,
    );
    expect(context).toMatchObject({
      levelCap: 75, speciesClause: false, itemClause: false,
      legalSpeciesIds: [speciesId], restrictedSpeciesIds: [],
      maxRestrictedPerTeam: 0,
    });
    const preview = validateTeamSheet(paste, context!);
    expect(preview.valid).toBe(true);
    const action = await submitAndLockTeamSheetAction({ leagueId, matchId, rawPokepaste: paste });
    expect(action.ok).toBe(true);
    expect(f.rpc).toHaveBeenCalledWith("lock_and_evaluate_ots", {
      p_match_id: matchId, p_raw_pokepaste: paste,
      p_parsed_team: preview.parsedSets, p_is_valid: true,
    });
  });

  it("rejects a match from another league before fetching or locking a team", async () => {
    f.rows.matches[0].league_id = "another-league";
    const action = await submitAndLockTeamSheetAction({ leagueId, matchId, rawPokepaste: paste });
    expect(action.ok).toBe(false);
    expect(f.from).not.toHaveBeenCalledWith("rosters");
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it("does not lock if the roster species is out of the regulation pool", async () => {
    f.rows.regulation_legal_pools[0].is_legal = false;
    const action = await submitAndLockTeamSheetAction({ leagueId, matchId, rawPokepaste: paste });
    expect(action.ok).toBe(false);
    if (!action.ok) expect(action.errors?.some((error) => error.code === "ILLEGAL_SPECIES")).toBe(true);
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it("does not lock if the pool lookup fails", async () => {
    f.failures.add("regulation_legal_pools");
    const action = await submitAndLockTeamSheetAction({ leagueId, matchId, rawPokepaste: paste });
    expect(action.ok).toBe(false);
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it("does not lock after a required legality check has failed", async () => {
    f.rows.regulation_legal_pools[0].is_restricted_override = true;
    const action = await submitAndLockTeamSheetAction({ leagueId, matchId, rawPokepaste: paste });
    expect(action.ok).toBe(false);
    if (!action.ok) expect(action.errors?.some((error) => error.code === "RESTRICTED_CAP_EXCEEDED")).toBe(true);
    expect(f.rpc).not.toHaveBeenCalled();
  });
});
