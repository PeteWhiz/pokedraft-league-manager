import { describe, expect, it } from "vitest";
import { humanizeLabel } from "@/lib/i18n/humanize-labels";
import {
  computeCoachCountBounds,
  computeDynamicRosterBounds,
  computeValidPlayoffCuts,
} from "@/lib/governance/league-config";
import {
  buildInverseStandingsOrder,
  isAsyncHardDeadlineExpired,
  randomizeSeasonOneOrder,
} from "@/lib/engine/draft-ordering";
import { generateSeasonScheduleV2 } from "@/lib/engine/season-generator";
import {
  computeInverseStandingsWaiverOrder,
  computeStandings,
  type SeasonCoach,
} from "@/lib/engine/tiebreakers";
import type { CompletedMatchRecord } from "@/lib/engine/scoring-models";

describe("Platform Overhaul — Humanizer, Dynamic Bounds, Ordering, Schedules & Inverse Waivers", () => {
  it("humanizes every raw enum/status key cleanly into Title Case EN and PT-BR with zero snake_case", () => {
    const rawKeys = [
      "point_budget",
      "tier_slot",
      "auction",
      "champions_reg_md",
      "sv_reg_h",
      "single_round_robin",
      "double_round_robin",
      "custom_weeks",
      "divisions_conferences",
      "in_progress",
      "awaiting_confirmation",
      "ots_sealed",
      "ots_revealed",
      "rolling_priority",
      "league_created_and_locked",
    ];

    for (const key of rawKeys) {
      const enLabel = humanizeLabel(key, "en");
      const ptLabel = humanizeLabel(key, "pt-BR");
      expect(enLabel).not.toContain("_");
      expect(ptLabel).not.toContain("_");
      expect(enLabel.length).toBeGreaterThan(2);
      expect(ptLabel.length).toBeGreaterThan(2);
    }

    expect(humanizeLabel("point_budget", "en")).toBe("Point-Buy Draft");
    expect(humanizeLabel("point_budget", "pt-BR")).toBe("Draft por Pontos");
    expect(humanizeLabel("single_round_robin", "en")).toBe("Single Round-Robin");
    expect(humanizeLabel("champions_reg_md", "en")).toBe(
      "Pokémon Champions — Regulation Set M-D"
    );
  });

  it("computes dynamic coach bounds, roster bounds, and valid playoff cuts from pool size", () => {
    // 200-species Reg M-D pool: capped at 32 coaches (min(32, floor(200/6)))
    const coachBounds = computeCoachCountBounds(200);
    expect(coachBounds.minCoaches).toBe(2);
    expect(coachBounds.maxCoaches).toBe(32);

    // 10 coaches in 200-species pool -> [6..20], default <= 11
    const bounds10 = computeDynamicRosterBounds(200, 10);
    expect(bounds10.minRoster).toBe(6);
    expect(bounds10.maxRoster).toBe(20);
    expect(bounds10.defaultRoster).toBe(11);

    // 24 coaches in 200-species pool -> floor(200/24) = 8
    const bounds24 = computeDynamicRosterBounds(200, 24);
    expect(bounds24.minRoster).toBe(6);
    expect(bounds24.maxRoster).toBe(8);
    expect(bounds24.defaultRoster).toBe(8);

    // Playoff cuts & bye counts
    const cuts10 = computeValidPlayoffCuts(10);
    expect(cuts10.map((c) => c.cut)).toEqual([2, 4, 6, 8]);
    expect(cuts10.find((c) => c.cut === 6)?.byes).toBe(2);
    expect(cuts10.find((c) => c.cut === 4)?.byes).toBe(0);
  });

  it("randomizes Season 1 draft order as a bijection and reverses standings for Season 2+", () => {
    const members = ["m1", "m2", "m3", "m4", "m5", "m6"];
    const shuffled = randomizeSeasonOneOrder(members, () => 0.37);
    expect(shuffled).toHaveLength(members.length);
    expect(new Set(shuffled)).toEqual(new Set(members));

    const inverseStandingsWorstToBest = ["m4", "m3", "m2", "m1"];
    expect(buildInverseStandingsOrder(inverseStandingsWorstToBest)).toEqual([
      "m4",
      "m3",
      "m2",
      "m1",
    ]);

    const futureDeadline = "2026-12-20T00:00:00Z";
    expect(
      isAsyncHardDeadlineExpired(futureDeadline, Date.parse("2026-12-19T23:59:59Z"))
    ).toBe(false);
    expect(
      isAsyncHardDeadlineExpired(futureDeadline, Date.parse("2026-12-20T00:00:00Z"))
    ).toBe(true);
  });

  it("generates single, double, custom-weeks, and divisional schedules cleanly", () => {
    const coaches: SeasonCoach[] = [1, 2, 3, 4, 5, 6].map((n) => ({
      memberId: `c${n}`,
      teamName: `Team ${n}`,
      seed: n,
      conference: n <= 3 ? "A" : "B",
      division: n <= 3 ? "North" : "South",
    }));

    const single = generateSeasonScheduleV2({
      format: "single_round_robin",
      coaches,
    });
    expect(Math.max(...single.map((p) => p.roundNumber))).toBe(5);

    const dbl = generateSeasonScheduleV2({
      format: "double_round_robin",
      coaches,
    });
    expect(Math.max(...dbl.map((p) => p.roundNumber))).toBe(10);

    const custom = generateSeasonScheduleV2({
      format: "custom_weeks",
      coaches,
      customWeeks: 3,
    });
    expect(Math.max(...custom.map((p) => p.roundNumber))).toBe(3);

    const conf = generateSeasonScheduleV2({
      format: "divisions_conferences",
      coaches,
      customWeeks: 6,
    });
    expect(conf.length).toBeGreaterThanOrEqual(18);
  });

  it("computes standings tiebreakers strictly and derives inverse-standings waiver priority (worst to best)", () => {
    const coaches: SeasonCoach[] = [
      { memberId: "alpha", teamName: "Alpha", seed: 1, conference: null, division: null },
      { memberId: "bravo", teamName: "Bravo", seed: 2, conference: null, division: null },
      { memberId: "charlie", teamName: "Charlie", seed: 3, conference: null, division: null },
      { memberId: "delta", teamName: "Delta", seed: 4, conference: null, division: null },
    ];

    const matches: CompletedMatchRecord[] = [
      {
        matchId: "m1",
        roundNumber: 1,
        coachAMemberId: "alpha",
        coachBMemberId: "delta",
        isBye: false,
        bestOf: 3,
        status: "completed",
        winnerMemberId: "alpha",
        coachAGamesWon: 2,
        coachBGamesWon: 0,
        games: [],
      },
      {
        matchId: "m2",
        roundNumber: 1,
        coachAMemberId: "bravo",
        coachBMemberId: "charlie",
        isBye: false,
        bestOf: 3,
        status: "completed",
        winnerMemberId: "bravo",
        coachAGamesWon: 2,
        coachBGamesWon: 1,
        games: [],
      },
      {
        matchId: "m3",
        roundNumber: 2,
        coachAMemberId: "charlie",
        coachBMemberId: "delta",
        isBye: false,
        bestOf: 3,
        status: "completed",
        winnerMemberId: "charlie",
        coachAGamesWon: 2,
        coachBGamesWon: 0,
        games: [],
      },
    ];

    const standings = computeStandings({
      coaches,
      matches,
      scoringModel: "standard_wl",
      tiebreakerCascade: ["game_diff", "h2h", "swiss_owp"],
      threeWayH2hMiniLeague: true,
      swissOwpExcludeByes: true,
      indirectKoAttribution: false,
      remainingRounds: 1,
      qualifierCount: 2,
    });

    // Alpha is 1-0 (+2 game diff) -> #1 ahead of Bravo 1-0 (+1 game diff) -> #2, Charlie 1-1 -> #3, Delta 0-2 -> #4
    expect(standings.rows.map((r) => r.memberId)).toEqual([
      "alpha",
      "bravo",
      "charlie",
      "delta",
    ]);

    // Inverse standings waiver order must put last place (delta) #1 priority and alpha last
    expect(computeInverseStandingsWaiverOrder(standings.rows)).toEqual([
      "delta",
      "charlie",
      "bravo",
      "alpha",
    ]);
  });
});
