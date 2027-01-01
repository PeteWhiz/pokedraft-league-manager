import { describe, expect, it } from "vitest";
import {
  evaluateTradeFairness,
  hasTradeCatalogEvidence,
  observedSelectionRate,
  type TradeAssetInput,
} from "@/lib/analytics/trade-fairness";

function asset(speciesId: string, overrides: Partial<TradeAssetInput> = {}): TradeAssetInput {
  return {
    speciesId,
    nameEn: speciesId,
    pointCost: 10,
    tierLabel: "B",
    isMega: false,
    typePrimary: "Normal",
    typeSecondary: null,
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 80 },
    abilities: [],
    ...overrides,
  };
}

const neutral = asset("neutral");
function compare(proposerRoster: TradeAssetInput[], recipientRoster: TradeAssetInput[],
  proposerGives: TradeAssetInput[], recipientGives: TradeAssetInput[]) {
  return evaluateTradeFairness({ proposerRoster, recipientRoster, proposerGives, recipientGives });
}

describe("VGC advisory trade fairness", () => {
  it("recognizes lost ability-based options and distinct weather partner modes", () => {
    const setter = asset("setter", { abilities: ["drizzle", " INTIMIDATE "] });
    const swimmer = asset("swimmer", { abilities: ["Swift-Swim"] });
    const report = compare([setter, swimmer], [neutral], [setter], [neutral]);
    expect(report.breakdown.proposerVgc?.lostRoles).toContain("Intimidate");
    expect(report.breakdown.proposerVgc?.lostRoles).toContain("Rain setter");
    expect(report.breakdown.proposerVgc?.lostPairModes).toEqual(["Rain + Swift Swim"]);
    expect(report.breakdown.recipientVgc?.gainedRoles).toContain("Rain setter");
    expect(report.breakdown.recipientVgc?.gainedPairModes).toEqual([]);
    expect(report.assumptions.join(" ")).toContain("potential configurations");
  });

  it("does not penalize losing a last role if another provider remains", () => {
    const intimidate1 = asset("first", { abilities: ["Intimidate"] });
    const intimidate2 = asset("second", { abilities: ["Intimidate"] });
    const report = compare([intimidate1, intimidate2], [neutral], [intimidate1], [neutral]);
    expect(report.breakdown.proposerVgc?.lostRoles).not.toContain("Intimidate");
  });

  it("does not invent Fake Out, Tailwind or Trick Room from name, ability or base speed", () => {
    const fast = asset("Incineroar", {
      abilities: ["Prankster"],
      baseStats: { ...neutral.baseStats, spe: 116 },
    });
    const slow = asset("slow", { baseStats: { ...neutral.baseStats, spe: 35 } });
    const report = compare([fast, slow], [neutral], [fast], [neutral]);
    expect(report.breakdown.proposerVgc?.lostRoles).toEqual(["Prankster"]);
    expect(report.breakdown.proposerVgc?.lostPairModes).toEqual([]);
    expect(report.assumptions.join(" ")).toContain("learnsets are unavailable or incomplete");
  });

  it("recognizes verified move access and Trick Room/Fake Out pairing options only with complete evidence", () => {
    const setter = asset("setter", { knownMoves: ["Trick Room"] });
    const slow = asset("slow", { knownMoves: ["Fake Out"], baseStats: { ...neutral.baseStats, spe: 35 } });
    const other = asset("other", { knownMoves: ["Protect"] });
    const report = compare([setter, slow], [other], [setter], [other]);
    expect(report.breakdown.proposerVgc?.lostRoles).toEqual(["Trick Room"]);
    expect(report.breakdown.proposerVgc?.lostPairModes).toEqual([
      "Trick Room + slow partner", "Fake Out + speed-control partner",
    ]);
    expect(report.breakdown.recipientVgc?.gainedRoles).toEqual(["Trick Room"]);

    const unknown = compare([setter, slow], [neutral], [setter], [neutral]);
    expect(unknown.breakdown.proposerVgc?.lostRoles).not.toContain("Trick Room");
    expect(unknown.breakdown.proposerVgc?.lostPairModes).toEqual([]);
    expect(unknown.assumptions.join(" ")).toContain("learnsets are unavailable or incomplete");
  });

  it("does not count one Pokémon as a doubles pair all by itself", () => {
    const hybrid = asset("hybrid", {
      knownMoves: ["Trick Room", "Fake Out"],
      baseStats: { ...neutral.baseStats, spe: 35 },
      abilities: ["Drizzle", "Swift Swim"],
    });
    const other = asset("other", { knownMoves: [] });
    const report = compare([hybrid], [other], [hybrid], [other]);
    expect(report.breakdown.proposerVgc?.lostRoles).toContain("Trick Room");
    expect(report.breakdown.proposerVgc?.lostPairModes).toEqual([]);
  });

  it("uses roster-row identity instead of dropping every duplicate species", () => {
    const first = asset("same-species", { rosterId: "first", abilities: ["Intimidate"] });
    const second = asset("same-species", { rosterId: "second", abilities: ["Intimidate"] });
    const report = compare([first, second], [neutral], [first], [neutral]);
    expect(report.breakdown.proposerVgc?.lostRoles).not.toContain("Intimidate");
  });

  it("treats malformed or missing catalog fields as unknown", () => {
    const catalog = { type_primary: "Fire", type_secondary: "Dark",
      base_stats: { spe: 60 }, abilities: ["Intimidate"] };
    expect(hasTradeCatalogEvidence(catalog)).toBe(true);
    expect(hasTradeCatalogEvidence({ ...catalog, type_primary: "Unknown" })).toBe(false);
    expect(hasTradeCatalogEvidence({ ...catalog, base_stats: { spe: "?" } })).toBe(false);
    expect(hasTradeCatalogEvidence({ ...catalog, abilities: [null] })).toBe(false);
    expect(hasTradeCatalogEvidence(undefined)).toBe(false);
  });

  it("omits roster-dependent adjustments when species catalog evidence is incomplete", () => {
    const unknown = asset("unknown", { catalogDataAvailable: false, abilities: ["Intimidate"] });
    const report = compare([unknown], [neutral], [unknown], [neutral]);
    expect(report.breakdown.proposerVgc).toBeNull();
    expect(report.breakdown.recipientVgc).toBeNull();
    expect(report.breakdown.pointValueDelta).toBe(0);
    expect(report.assumptions.join(" ")).toContain("Incomplete species catalog");
  });

  it("computes observed four-of-six selection from actual counts; rejects small or invalid samples", () => {
    expect(observedSelectionRate({ games_brought_six: "20", games_brought_four: "12" })).toBe(0.6);
    expect(observedSelectionRate({ games_brought_six: 10, games_brought_four: 0 })).toBe(0);
    expect(observedSelectionRate({ games_brought_six: 9, games_brought_four: 9 })).toBeUndefined();
    expect(observedSelectionRate({ games_brought_six: 20, games_brought_four: 21 })).toBeUndefined();
    expect(observedSelectionRate({ games_brought_six: 20, games_brought_four: null })).toBeUndefined();
    expect(observedSelectionRate(undefined)).toBeUndefined();
  });

  it("does not invent an observation or historical average for unavailable data", () => {
    const noSample = asset("no-sample", { avgCostPaid: 99, draftCount: 0 });
    const high = asset("high", { usageRate: 0.9 });
    const report = compare([noSample], [high], [noSample], [high]);
    expect(report.breakdown.pointValueDelta).toBe(0);
    expect(report.breakdown.metaUsageDelta).toBeNull();
    expect(report.favoredSide).toBe("even");
    expect(report.assumptions.join(" ")).toContain("Insufficient four-of-six");
  });

  it("attributes a selection-only gap in the correct direction and remains symmetric when swapped", () => {
    const low = asset("low", { usageRate: 0.2 });
    const high = asset("high", { usageRate: 0.8 });
    const forward = compare([low], [high], [low], [high]);
    const reverse = compare([high], [low], [high], [low]);
    expect(forward.favoredSide).toBe("proposer");
    expect(reverse.favoredSide).toBe("recipient");
    expect(forward.breakdown.metaUsageDelta).toBe(0.6);
    expect(reverse.breakdown.metaUsageDelta).toBe(-0.6);
    expect(forward.fairnessIndex).toBe(reverse.fairnessIndex);
  });

  it("does not claim a clear favored side when points and historical selection conflict", () => {
    const highValue = asset("value", { pointCost: 16, usageRate: 0.1 });
    const oftenPicked = asset("selected", { usageRate: 0.9 });
    const report = compare([highValue], [oftenPicked], [highValue], [oftenPicked]);
    expect(report.breakdown.pointValueDelta).toBeLessThan(0);
    expect(report.breakdown.metaUsageDelta).toBeGreaterThan(0);
    expect(report.favoredSide).toBe("even");
    expect(report.warnings.join(" ")).toContain("opposite sides");
  });

  it("does not count package size again as a difference in historical selection", () => {
    const a = asset("a", { usageRate: 0.5 });
    const b = asset("b", { usageRate: 0.5 });
    const c = asset("c", { usageRate: 0.5, pointCost: 20 });
    const report = compare([a, b], [c], [a, b], [c]);
    expect(report.breakdown.metaUsageDelta).toBe(0);
  });
});
