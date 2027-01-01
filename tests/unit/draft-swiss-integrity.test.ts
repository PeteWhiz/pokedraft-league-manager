import { describe, expect, it } from "vitest";
import { generateDraftSchedule } from "@/lib/engine/draft-ordering";
import { generateSwissRound } from "@/lib/engine/season-generator";
import type { CompletedMatchRecord } from "@/lib/engine/scoring-models";
import type { SeasonCoach } from "@/lib/engine/tiebreakers";

const memberIds = ["A", "B", "C", "D"];
const custom = (rounds?: readonly (readonly string[])[]) =>
  generateDraftSchedule({ memberIds, totalRounds: 2, orderType: "custom", customOrderByRound: rounds });

describe("Custom draft order integrity", () => {
  it("accepts exact permutations and preserves their order", () => {
    expect(custom([["B", "A", "D", "C"], ["C", "D", "B", "A"]]).slots.map((s) => s.memberId))
      .toEqual(["B", "A", "D", "C", "C", "D", "B", "A"]);
  });
  it("preserves the existing implicit custom order when no matrix is provided", () => {
    expect(custom().slots.map((s) => s.memberId)).toEqual([...memberIds, ...memberIds]);
  });
  it.each([
    { rounds: [["A", "A", "C", "D"], memberIds] },
    { rounds: [["A", "B", "C", "X"], memberIds] },
    { rounds: [["A", "B", "C"], memberIds] },
    { rounds: [["A", "B", "C", "D", "D"], memberIds] },
    { rounds: [memberIds] },
    { rounds: [memberIds, memberIds, memberIds] },
    { rounds: [memberIds, ["A", "B", "B", "C"]] },
  ])("rejects invalid matrices even in later rounds: $rounds", ({ rounds }) => {
    expect(() => custom(rounds)).toThrow(/Custom draft order/);
  });
  it("rejects sparse/omitted entries rather than silently assigning a ghost pick", () => {
    const sparse = new Array<string>(4);
    sparse[0] = "A"; sparse[1] = "B"; sparse[3] = "D";
    expect(() => custom([memberIds, sparse])).toThrow(/exactly once/);
  });
  it("rejects duplicate registered coach IDs even if matrix is not supplied", () => {
    expect(() => generateDraftSchedule({ memberIds: ["A", "A"], totalRounds: 1, orderType: "snake" }))
      .toThrow(/unique/);
  });
});

const coaches = (ids: string[]): SeasonCoach[] => ids.map((memberId, seed) => ({
  memberId, seed, teamName: memberId,
}));
const history = (a: string, b: string | null, roundNumber: number): CompletedMatchRecord => ({
  matchId: `${roundNumber}-${a}-${b}`,
  roundNumber,
  coachAMemberId: a,
  coachBMemberId: b,
  isBye: b === null,
  bestOf: 3,
  status: b === null ? "bye" : "completed",
  winnerMemberId: a,
  coachAGamesWon: 2,
  coachBGamesWon: 0,
  games: [],
});

describe("Swiss pairing integrity", () => {
  it("tries another eligible bye before accepting an avoidable rematch", () => {
    // C is the lowest ranked and preferred bye. Leaving A,B would force
    // their previous matchup. Giving B the bye makes A,C a first meeting.
    const result = generateSwissRound({ roundNumber: 2, coaches: coaches(["A", "B", "C"]), standings: [], completedMatches: [history("A", "B", 1)] });
    expect(result[0]).toMatchObject({ coachAMemberId: "B", isBye: true, priorByeCount: 0, byeReason: "minimize_rematches" });
    expect(result[1]).toMatchObject({ coachAMemberId: "A", coachBMemberId: "C", isRematch: false, previousMeetingRounds: [] });
  });
  it("does not give a second bye to an ineligible coach merely to avoid a rematch", () => {
    const result = generateSwissRound({ roundNumber: 4, coaches: coaches(["A", "B", "C"]), standings: [], completedMatches: [history("A", "B", 1), history("A", "C", 2), history("A", null, 3)] });
    expect(result[0]).toMatchObject({ coachAMemberId: "C", isBye: true, priorByeCount: 0, byeReason: "rank_preference" });
    expect(result[1]).toMatchObject({ coachAMemberId: "A", coachBMemberId: "B", isRematch: true, previousMeetingRounds: [1], rematchReason: "no_rematch_pairing_for_eligible_byes" });
  });
  it("minimizes forced rematches instead of reverting every player to rank-adjacent matches", () => {
    // Exactly one first meeting (A,C) is left. If taken, B,D must rematch;
    // taking A,B blindly would produce two rematches.
    const prior = [["A", "B"], ["A", "D"], ["B", "C"], ["B", "D"], ["C", "D"]]
      .map(([a, b], i) => history(a, b, i + 1));
    const result = generateSwissRound({ roundNumber: 6, coaches: coaches(memberIds), standings: [], completedMatches: prior });
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ coachAMemberId: "A", coachBMemberId: "C", isRematch: false });
    expect(result[1]).toMatchObject({ coachAMemberId: "B", coachBMemberId: "D", isRematch: true, previousMeetingRounds: [4], rematchReason: "no_rematch_pairing_for_eligible_byes" });
  });
  it("audits every actual rematch including multiple previous meeting rounds", () => {
    const result = generateSwissRound({ roundNumber: 4, coaches: coaches(["A", "B"]), standings: [], completedMatches: [history("B", "A", 3), history("A", "B", 1)] });
    expect(result[0]).toMatchObject({ isRematch: true, previousMeetingRounds: [1, 3], rematchReason: "no_rematch_pairing_for_eligible_byes" });
  });
  it("allocates a second bye only when everyone has at least one", () => {
    const result = generateSwissRound({ roundNumber: 4, coaches: coaches(["A", "B", "C"]), standings: [], completedMatches: [history("A", null, 1), history("B", null, 2), history("C", null, 3)] });
    expect(result[0]).toMatchObject({ coachAMemberId: "C", isBye: true, priorByeCount: 1 });
  });
  it("retains one pairing per coach and deterministic rank preference in a 32-coach first round", () => {
    const ids = Array.from({ length: 32 }, (_, i) => `M${i}`);
    const result = generateSwissRound({ roundNumber: 1, coaches: coaches(ids), standings: [], completedMatches: [] });
    expect(result.flatMap((p) => [p.coachAMemberId, p.coachBMemberId])).toEqual(ids);
    expect(result.every((p) => p.isRematch === false)).toBe(true);
  });
  it("handles an odd cycle with external partners without forcing a rematch", () => {
    const ids = ["A", "B", "C", "D", "E", "F"];
    const allowed = new Set(["A:B", "A:C", "B:C", "A:D", "B:E", "C:F"]);
    const played = ids.flatMap((a, i) => ids.slice(i + 1).filter((b) => !allowed.has(`${a}:${b}`)).map((b) => history(a, b, i + 1)));
    const result = generateSwissRound({ roundNumber: 7, coaches: coaches(ids), standings: [], completedMatches: played });
    expect(result.map((p) => [p.coachAMemberId, p.coachBMemberId, p.isRematch])).toEqual([
      ["A", "D", false], ["B", "E", false], ["C", "F", false],
    ]);
  });
  it("matches a brute-force minimum-rematch oracle for all 1,024 five-coach history graphs", () => {
    const ids = ["A", "B", "C", "D", "E"];
    const allEdges = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b] as const));
    const oracle = (remaining: string[], played: Set<string>): number => {
      if (remaining.length === 0) return 0;
      return Math.min(...remaining.slice(1).map((b, i) => Number(played.has([remaining[0], b].sort().join(":"))) + oracle(remaining.slice(1).filter((_, j) => j !== i), played)));
    };
    for (let mask = 0; mask < 1 << allEdges.length; mask += 1) {
      const playedEdges = allEdges.filter((_, i) => mask & (1 << i));
      const played = new Set(playedEdges.map(([a, b]) => `${a}:${b}`));
      const expected = Math.min(...ids.map((bye) => oracle(ids.filter((id) => id !== bye), played)));
      const result = generateSwissRound({ roundNumber: 11, coaches: coaches(ids), standings: [], completedMatches: playedEdges.map(([a, b], i) => history(a, b, i + 1)) });
      const participants = result.flatMap((p) => p.coachBMemberId ? [p.coachAMemberId, p.coachBMemberId] : [p.coachAMemberId]);
      expect([...participants].sort()).toEqual(ids);
      expect(result.filter((p) => p.isRematch)).toHaveLength(expected);
    }
  });
});
