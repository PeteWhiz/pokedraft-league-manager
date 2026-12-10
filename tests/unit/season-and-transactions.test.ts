import { describe, expect, it } from "vitest";
import {
  generateConferenceSchedule,
  generatePlayoffBracket,
  generateRoundRobinSchedule,
  generateSwissRound,
} from "@/lib/engine/season-generator";
import {
  computeMatchKoTotals,
  computeMatchPoints,
  type CompletedMatchRecord,
} from "@/lib/engine/scoring-models";
import {
  computeStandings,
  type SeasonCoach,
} from "@/lib/engine/tiebreakers";
import {
  evaluateTradeFairness,
  type TradeAssetInput,
} from "@/lib/analytics/trade-fairness";

function makeCoaches(count: number): SeasonCoach[] {
  return Array.from({ length: count }, (_, idx) => ({
    memberId: `coach-${String(idx + 1).padStart(2, "0")}`,
    teamName: `Team ${String(idx + 1).padStart(2, "0")}`,
    seed: idx + 1,
    conference: idx % 2 === 0 ? "East" : "West",
    division: `Div-${(idx % 4) + 1}`,
  }));
}

function makeAsset(overrides: Partial<TradeAssetInput> & { speciesId: string; nameEn: string }): TradeAssetInput {
  return {
    pointCost: 12,
    tierLabel: "B",
    isMega: false,
    typePrimary: "Fire",
    typeSecondary: "Dark",
    baseStats: { hp: 90, atk: 100, def: 85, spa: 90, spd: 85, spe: 85 },
    abilities: ["Intimidate"],
    usageRate: 0.35,
    avgCostPaid: 12,
    draftCount: 4,
    ...overrides,
  };
}

describe("QA-SEA-01..05: Season Generator, Scoring Models & Cascading Tiebreakers", () => {
  it("QA-SEA-01: generates 15-coach Berger Round Robin with rotating Byes and zero duplicate matchups", () => {
    const coaches = makeCoaches(15);
    const schedule = generateRoundRobinSchedule(coaches);

    // 15 coaches -> 15 rounds; 7 matches + 1 Bye = 8 entries per round = 120 entries
    expect(schedule).toHaveLength(15 * 8);

    const byesPerCoach = new Map<string, number>();
    const uniquePairs = new Set<string>();

    for (let r = 1; r <= 15; r += 1) {
      const roundMatches = schedule.filter((p) => p.roundNumber === r);
      const roundByes = roundMatches.filter((p) => p.isBye);
      expect(roundMatches).toHaveLength(8);
      expect(roundByes).toHaveLength(1);

      for (const m of roundMatches) {
        if (m.isBye) {
          byesPerCoach.set(
            m.coachAMemberId,
            (byesPerCoach.get(m.coachAMemberId) ?? 0) + 1
          );
        } else {
          expect(m.coachBMemberId).toBeTruthy();
          const key = [m.coachAMemberId, m.coachBMemberId!].sort().join(":");
          expect(uniquePairs.has(key)).toBe(false);
          uniquePairs.add(key);
        }
      }
    }

    // Every coach gets exactly 1 Bye and plays all 14 other coaches (105 pairs total)
    expect(uniquePairs.size).toBe((15 * 14) / 2);
    for (const c of coaches) {
      expect(byesPerCoach.get(c.memberId)).toBe(1);
    }
  });

  it("QA-SEA-01b: generates 15-coach Swiss rounds avoiding rematches and awarding at most 1 Bye per coach", () => {
    const coaches = makeCoaches(15);
    const completed: CompletedMatchRecord[] = [];
    const byesSeen = new Map<string, number>();
    const pairHistory = new Set<string>();

    for (let round = 1; round <= 4; round += 1) {
      const standings = computeStandings({
        coaches,
        matches: completed,
        scoringModel: "play_pokemon_3_1_0",
        tiebreakerCascade: ["game_diff", "h2h", "swiss_owp", "swiss_oowp"],
        threeWayH2hMiniLeague: true,
        swissOwpExcludeByes: true,
        indirectKoAttribution: false,
      });

      const pairings = generateSwissRound({
        roundNumber: round,
        coaches,
        standings: standings.rows,
        completedMatches: completed,
      });

      expect(pairings).toHaveLength(8);
      for (const p of pairings) {
        if (p.isBye) {
          const prev = byesSeen.get(p.coachAMemberId) ?? 0;
          expect(prev).toBe(0);
          byesSeen.set(p.coachAMemberId, prev + 1);
          completed.push({
            matchId: `r${round}-bye-${p.coachAMemberId}`,
            roundNumber: round,
            coachAMemberId: p.coachAMemberId,
            coachBMemberId: null,
            isBye: true,
            bestOf: 3,
            status: "bye",
            winnerMemberId: p.coachAMemberId,
            coachAGamesWon: 2,
            coachBGamesWon: 0,
            games: [],
          });
        } else {
          const key = [p.coachAMemberId, p.coachBMemberId!].sort().join(":");
          expect(pairHistory.has(key)).toBe(false);
          pairHistory.add(key);
          completed.push({
            matchId: `r${round}-${key}`,
            roundNumber: round,
            coachAMemberId: p.coachAMemberId,
            coachBMemberId: p.coachBMemberId,
            isBye: false,
            bestOf: 3,
            status: "completed",
            winnerMemberId: p.coachAMemberId,
            coachAGamesWon: 2,
            coachBGamesWon: 0,
            games: [],
          });
        }
      }
    }
  });

  it("QA-SEA-01c: generates conference-weighted schedules and playoff + Play-In brackets", () => {
    const coaches = makeCoaches(8);
    const confSchedule = generateConferenceSchedule({
      coaches,
      totalRounds: 5,
      interConferenceWeight: 0.4,
    });
    expect(confSchedule.length).toBeGreaterThanOrEqual(20);

    const standings = computeStandings({
      coaches,
      matches: [],
      scoringModel: "weighted_bo3",
      tiebreakerCascade: ["game_diff", "h2h", "ko_diff"],
      threeWayH2hMiniLeague: true,
      swissOwpExcludeByes: true,
      indirectKoAttribution: false,
      qualifierCount: 4,
    });

    const bracket = generatePlayoffBracket({
      rankedCoaches: standings.rows,
      qualifierCount: 4,
      playInEnabled: true,
      doubleElimination: false,
    });

    expect(bracket.nodes.some((n) => n.bracket === "play_in")).toBe(true);
    expect(bracket.nodes.some((n) => n.bracket === "finals")).toBe(true);
  });

  it("QA-SEA-02: evaluates all 3 scoring models and respects Indirect KO toggle", () => {
    expect(computeMatchPoints("standard_wl", "win", 2, 1)).toBe(1);
    expect(computeMatchPoints("play_pokemon_3_1_0", "tie", 1, 1)).toBe(1);
    expect(computeMatchPoints("weighted_bo3", "win", 2, 0)).toBe(3);
    expect(computeMatchPoints("weighted_bo3", "win", 2, 1)).toBe(2);
    expect(computeMatchPoints("weighted_bo3", "loss", 1, 2)).toBe(1);
    expect(computeMatchPoints("weighted_bo3", "loss", 0, 2)).toBe(0);

    const matchWithIndirect: CompletedMatchRecord = {
      matchId: "m-ind",
      roundNumber: 1,
      coachAMemberId: "A",
      coachBMemberId: "B",
      isBye: false,
      bestOf: 3,
      status: "completed",
      winnerMemberId: "A",
      coachAGamesWon: 2,
      coachBGamesWon: 1,
      games: [
        {
          gameNumber: 1,
          winnerMemberId: "A",
          coachAKos: 3,
          coachBKos: 2,
          coachAIndirectKos: 0,
          coachBIndirectKos: 0,
          indirectKoBreakdown: {
            burn: { coachA: 1, coachB: 0 },
            hazards: { coachA: 1, coachB: 0 },
            destiny_bond: { coachA: 0, coachB: 1 },
          },
        },
      ],
    };

    const directOnly = computeMatchKoTotals(matchWithIndirect, false);
    const withIndirect = computeMatchKoTotals(matchWithIndirect, true);
    expect(directOnly.coachAKoDiff).toBe(1); // 3 - 2
    expect(withIndirect.coachAKoDiff).toBe(2); // (3+2) - (2+1)
  });

  it("QA-SEA-03: breaks 3-way circular H2H deadlocks via cascade and flags Play-In when deadlocked", () => {
    const coaches = makeCoaches(3);
    // Circular H2H: coach-01 beat 02 (2-0), 02 beat 03 (2-1), 03 beat 01 (2-1)
    // Wait: let's make mini-league points identical (1 win each) and identical gameDiff (0 each),
    // differing only on Indirect KO diff!
    const matches: CompletedMatchRecord[] = [
      {
        matchId: "m12",
        roundNumber: 1,
        coachAMemberId: "coach-01",
        coachBMemberId: "coach-02",
        isBye: false,
        bestOf: 3,
        status: "completed",
        winnerMemberId: "coach-01",
        coachAGamesWon: 2,
        coachBGamesWon: 1,
        games: [
          {
            gameNumber: 1,
            winnerMemberId: "coach-01",
            coachAKos: 4,
            coachBKos: 2,
            coachAIndirectKos: 2,
            coachBIndirectKos: 0,
          },
        ],
      },
      {
        matchId: "m23",
        roundNumber: 2,
        coachAMemberId: "coach-02",
        coachBMemberId: "coach-03",
        isBye: false,
        bestOf: 3,
        status: "completed",
        winnerMemberId: "coach-02",
        coachAGamesWon: 2,
        coachBGamesWon: 1,
        games: [
          {
            gameNumber: 1,
            winnerMemberId: "coach-02",
            coachAKos: 3,
            coachBKos: 3,
            coachAIndirectKos: 0,
            coachBIndirectKos: 0,
          },
        ],
      },
      {
        matchId: "m31",
        roundNumber: 3,
        coachAMemberId: "coach-03",
        coachBMemberId: "coach-01",
        isBye: false,
        bestOf: 3,
        status: "completed",
        winnerMemberId: "coach-03",
        coachAGamesWon: 2,
        coachBGamesWon: 1,
        games: [
          {
            gameNumber: 1,
            winnerMemberId: "coach-03",
            coachAKos: 2,
            coachBKos: 3,
            coachAIndirectKos: 0,
            coachBIndirectKos: 1,
          },
        ],
      },
    ];

    const res = computeStandings({
      coaches,
      matches,
      scoringModel: "play_pokemon_3_1_0",
      tiebreakerCascade: ["game_diff", "h2h", "ko_diff", "play_in"],
      threeWayH2hMiniLeague: true,
      swissOwpExcludeByes: true,
      indirectKoAttribution: true,
    });

    // All three have 3 pts, 0 gameDiff, deadlocked circular H2H -> broken by KO Diff (coach-01 has +4)
    expect(res.rows[0].memberId).toBe("coach-01");
    expect(res.rows[0].tiebreakerLog.some((l) => l.includes("circular H2H deadlocked"))).toBe(
      true
    );

    // Identical stats cascade down to play_in -> flagged
    const tiedRes = computeStandings({
      coaches: makeCoaches(2),
      matches: [],
      scoringModel: "standard_wl",
      tiebreakerCascade: ["game_diff", "ko_diff", "play_in"],
      threeWayH2hMiniLeague: true,
      swissOwpExcludeByes: true,
      indirectKoAttribution: false,
    });
    expect(tiedRes.playInGroups).toHaveLength(1);
    expect(tiedRes.rows.every((r) => r.needsPlayIn)).toBe(true);
  });

  it("QA-SEA-04: excludes Bye rounds strictly from Swiss OWP denominators", () => {
    const coaches = makeCoaches(3);
    const matches: CompletedMatchRecord[] = [
      // Coach 1 beat Coach 2 (1-0)
      {
        matchId: "m1",
        roundNumber: 1,
        coachAMemberId: "coach-01",
        coachBMemberId: "coach-02",
        isBye: false,
        bestOf: 3,
        status: "completed",
        winnerMemberId: "coach-01",
        coachAGamesWon: 2,
        coachBGamesWon: 0,
        games: [],
      },
      // Coach 2 got a Bye in Round 2 (MUST NOT inflate Coach 1's OWP via Coach 2's 0-1 -> 1-1 Bye!)
      {
        matchId: "m2",
        roundNumber: 2,
        coachAMemberId: "coach-02",
        coachBMemberId: null,
        isBye: true,
        bestOf: 3,
        status: "bye",
        winnerMemberId: "coach-02",
        coachAGamesWon: 2,
        coachBGamesWon: 0,
        games: [],
      },
    ];

    const res = computeStandings({
      coaches,
      matches,
      scoringModel: "play_pokemon_3_1_0",
      tiebreakerCascade: ["swiss_owp"],
      threeWayH2hMiniLeague: true,
      swissOwpExcludeByes: true,
      indirectKoAttribution: false,
    });

    const coach1 = res.rows.find((r) => r.memberId === "coach-01")!;
    const coach2 = res.rows.find((r) => r.memberId === "coach-02")!;
    // Coach 2 played 1 non-Bye match (0W-1L => 0.0 floored to 0.25 Play! Pokemon min)
    // Coach 1's OWP = Coach 2's winPctExcludingByes = 0.25 (NOT 0.5 from counting Bye!)
    expect(coach2.nonByeMatchesPlayed).toBe(1);
    expect(coach2.winPctExcludingByes).toBe(0.25);
    expect(coach1.owp).toBe(0.25);
  });

  it("QA-SEA-05: caps Anti-Skew Forfeit differentials (+1 game diff, +2 KO diff) without distorting standings", () => {
    const coaches = makeCoaches(2);
    const matches: CompletedMatchRecord[] = [
      {
        matchId: "m-forfeit",
        roundNumber: 1,
        coachAMemberId: "coach-01",
        coachBMemberId: "coach-02",
        isBye: false,
        bestOf: 3,
        status: "forfeit",
        forfeitType: "anti_skew_forfeit",
        winnerMemberId: "coach-01",
        coachAGamesWon: 2,
        coachBGamesWon: 0,
        games: [
          {
            gameNumber: 1,
            winnerMemberId: "coach-01",
            coachAKos: 6,
            coachBKos: 0,
            coachAIndirectKos: 0,
            coachBIndirectKos: 0,
          },
        ],
      },
    ];

    const res = computeStandings({
      coaches,
      matches,
      scoringModel: "play_pokemon_3_1_0",
      tiebreakerCascade: ["game_diff", "ko_diff"],
      threeWayH2hMiniLeague: true,
      swissOwpExcludeByes: true,
      indirectKoAttribution: true,
    });

    const winner = res.rows.find((r) => r.memberId === "coach-01")!;
    expect(winner.matchPoints).toBe(3);
    expect(winner.gameDiff).toBe(1); // capped from +2 to +1
    expect(winner.effectiveKoDiff).toBe(2); // capped from +6 to +2
  });
});

describe("QA-TXN-01..03: Decoupled In-Memory Trade Fairness Engine", () => {
  it("evaluates balanced vs lopsided multi-asset trades deterministically without external solvers", () => {
    const incin = makeAsset({
      speciesId: "sp-incin",
      nameEn: "Incineroar",
      pointCost: 16,
      typePrimary: "Fire",
      typeSecondary: "Dark",
      baseStats: { hp: 95, atk: 115, def: 90, spa: 80, spd: 90, spe: 60 },
    });
    const rilla = makeAsset({
      speciesId: "sp-rilla",
      nameEn: "Rillaboom",
      pointCost: 16,
      typePrimary: "Grass",
      typeSecondary: null,
      baseStats: { hp: 100, atk: 125, def: 90, spa: 60, spd: 70, spe: 85 },
    });
    const torn = makeAsset({
      speciesId: "sp-torn",
      nameEn: "Tornadus",
      pointCost: 14,
      typePrimary: "Flying",
      typeSecondary: null,
      baseStats: { hp: 79, atk: 115, def: 70, spa: 125, spd: 80, spe: 111 },
    });
    const megaZard = makeAsset({
      speciesId: "sp-zard",
      nameEn: "Charizard-Mega-Y",
      pointCost: 20,
      isMega: true,
      tierLabel: "S",
      typePrimary: "Fire",
      typeSecondary: "Flying",
      baseStats: { hp: 78, atk: 104, def: 78, spa: 159, spd: 115, spe: 100 },
    });
    const filler = makeAsset({
      speciesId: "sp-fill",
      nameEn: "Pelipper",
      pointCost: 6,
      tierLabel: "D",
      typePrimary: "Water",
      typeSecondary: "Flying",
      baseStats: { hp: 60, atk: 50, def: 100, spa: 95, spd: 70, spe: 65 },
      usageRate: 0.05,
      avgCostPaid: 6,
    });

    const balanced = evaluateTradeFairness({
      proposerRoster: [incin, torn],
      recipientRoster: [rilla],
      proposerGives: [incin],
      recipientGives: [rilla],
    });
    expect(balanced.fairnessIndex).toBeGreaterThanOrEqual(75);
    expect(balanced.verdict).toBe("balanced");

    const lopsided = evaluateTradeFairness({
      proposerRoster: [megaZard, torn],
      recipientRoster: [filler, rilla],
      proposerGives: [megaZard],
      recipientGives: [filler],
    });
    expect(lopsided.fairnessIndex).toBeLessThan(50);
    expect(lopsided.verdict).toBe("lopsided");
    expect(lopsided.warnings.length).toBeGreaterThanOrEqual(2);
  });
});
