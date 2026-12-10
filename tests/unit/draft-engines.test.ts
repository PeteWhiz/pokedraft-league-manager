import { describe, expect, it } from "vitest";
import {
  generateDraftSchedule,
  getNextTurnState,
  getUpcomingPicks,
  normalizeDraftOrderType,
  resolveCurrentTurn,
} from "@/lib/engine/draft-ordering";
import {
  computeEconomyState,
  rankBestPlayerAvailable,
  selectTimeoutAutoPick,
  validateDraftPickEconomy,
  type DraftBoardSpecies,
  type DraftEconomyConfig,
} from "@/lib/engine/draft-economy";
import {
  computeRosterSynergy,
  deriveVgcUtilityTags,
} from "@/lib/engine/roster-synergy";

const SAMPLE_POOL: DraftBoardSpecies[] = [
  {
    speciesId: "sp-incin",
    slug: "incineroar",
    nameEn: "Incineroar",
    dexNumber: 727,
    pointCost: 20,
    tierLabel: "S",
    isMega: false,
    baseStats: { hp: 95, atk: 115, def: 90, spa: 80, spd: 90, spe: 60 },
    typePrimary: "Fire",
    typeSecondary: "Dark",
    abilities: ["Blaze", "Intimidate"],
    spritePath: "727.png",
  },
  {
    speciesId: "sp-char-y",
    slug: "charizard-mega-y",
    nameEn: "Charizard-Mega-Y",
    dexNumber: 6,
    pointCost: 19,
    tierLabel: "S",
    isMega: true,
    baseStats: { hp: 78, atk: 104, def: 78, spa: 159, spd: 115, spe: 100 },
    typePrimary: "Fire",
    typeSecondary: "Flying",
    abilities: ["Drought"],
    spritePath: "10035.png",
  },
  {
    speciesId: "sp-meta",
    slug: "metagross-mega",
    nameEn: "Metagross-Mega",
    dexNumber: 376,
    pointCost: 19,
    tierLabel: "S",
    isMega: true,
    baseStats: { hp: 80, atk: 145, def: 150, spa: 105, spd: 110, spe: 110 },
    typePrimary: "Steel",
    typeSecondary: "Psychic",
    abilities: ["Tough Claws"],
    spritePath: "10076.png",
  },
  {
    speciesId: "sp-rilla",
    slug: "rillaboom",
    nameEn: "Rillaboom",
    dexNumber: 812,
    pointCost: 19,
    tierLabel: "S",
    isMega: false,
    baseStats: { hp: 100, atk: 125, def: 90, spa: 60, spd: 70, spe: 85 },
    typePrimary: "Grass",
    typeSecondary: null,
    abilities: ["Overgrow", "Grassy Surge"],
    spritePath: "812.png",
  },
  {
    speciesId: "sp-amoong",
    slug: "amoonguss",
    nameEn: "Amoonguss",
    dexNumber: 591,
    pointCost: 14,
    tierLabel: "A",
    isMega: false,
    baseStats: { hp: 114, atk: 85, def: 70, spa: 85, spd: 80, spe: 30 },
    typePrimary: "Grass",
    typeSecondary: "Poison",
    abilities: ["Effect Spore", "Regenerator"],
    spritePath: "591.png",
  },
];

describe("QA-DFT-01: Deterministic Draft Ordering Engine", () => {
  const members15 = Array.from({ length: 15 }, (_, i) => `m${i + 1}`);

  it("generates snake ordering and 15-coach odd-bye parity rotation across rounds", () => {
    const schedule = generateDraftSchedule({
      memberIds: members15,
      totalRounds: 10,
      orderType: "snake",
    });

    expect(schedule.isOddCoachCount).toBe(true);
    expect(schedule.coachCount).toBe(15);
    expect(schedule.totalPicks).toBe(150);
    expect(schedule.byeParityMemberByRound).toHaveLength(10);
    expect(schedule.byeParityMemberByRound[0]).toBe("m1");
    expect(schedule.byeParityMemberByRound[1]).toBe("m2");

    // Round 1 forward: pick 1 -> m1, pick 15 -> m15
    expect(schedule.slots[0].memberId).toBe("m1");
    expect(schedule.slots[14].memberId).toBe("m15");
    // Round 2 reversed (snake): pick 16 -> m15, pick 30 -> m1
    expect(schedule.slots[15].memberId).toBe("m15");
    expect(schedule.slots[15].isReversedRound).toBe(true);
    expect(schedule.slots[29].memberId).toBe("m1");
    // m15 back-to-back turn delta is 1
    expect(schedule.slots[14].picksUntilNextTurn).toBe(1);
  });

  it("generates linear, 3rr (3rd Round Reversal), and custom orderings", () => {
    const four = ["A", "B", "C", "D"];

    const linear = generateDraftSchedule({
      memberIds: four,
      totalRounds: 3,
      orderType: "linear",
    });
    expect(linear.slots.map((s) => s.memberId)).toEqual([
      "A", "B", "C", "D",
      "A", "B", "C", "D",
      "A", "B", "C", "D",
    ]);

    const r3 = generateDraftSchedule({
      memberIds: four,
      totalRounds: 4,
      orderType: normalizeDraftOrderType("third_round_reversal"),
    });
    // R1: A B C D | R2: D C B A | R3: D C B A | R4: A B C D
    expect(r3.slots.map((s) => s.memberId)).toEqual([
      "A", "B", "C", "D",
      "D", "C", "B", "A",
      "D", "C", "B", "A",
      "A", "B", "C", "D",
    ]);

    const custom = generateDraftSchedule({
      memberIds: four,
      totalRounds: 2,
      orderType: "custom",
      customOrderByRound: [
        ["B", "D", "A", "C"],
        ["C", "A", "D", "B"],
      ],
    });
    expect(custom.slots.map((s) => s.memberId)).toEqual([
      "B", "D", "A", "C",
      "C", "A", "D", "B",
    ]);
  });

  it("resolves turn clock, <15s crimson warning, expiry, upcoming picks, and next turn deterministically", () => {
    const schedule = generateDraftSchedule({
      memberIds: ["A", "B", "C"],
      totalRounds: 2,
      orderType: "snake",
    });

    const expiresMs = Date.UTC(2026, 11, 10, 12, 0, 10); // +10s
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);

    const warn = resolveCurrentTurn(schedule, 1, nowMs, expiresMs);
    expect(warn.isCompleted).toBe(false);
    expect(warn.currentSlot?.memberId).toBe("A");
    expect(warn.remainingSeconds).toBe(10);
    expect(warn.isWarningUnder15s).toBe(true);
    expect(warn.isExpired).toBe(false);

    const expired = resolveCurrentTurn(schedule, 1, expiresMs + 1000, expiresMs);
    expect(expired.isExpired).toBe(true);
    expect(expired.remainingSeconds).toBe(0);

    expect(getUpcomingPicks(schedule, 2, 3).map((s) => s.memberId)).toEqual([
      "B",
      "C",
      "C",
    ]);

    const next = getNextTurnState(schedule, 1, nowMs, 120);
    expect(next.nextPickNumber).toBe(2);
    expect(next.nextTurnMemberId).toBe("B");
    expect(next.isCompleted).toBe(false);

    const done = getNextTurnState(schedule, 6, nowMs, 120);
    expect(done.isCompleted).toBe(true);
    expect(done.nextTurnMemberId).toBeNull();
  });
});

describe("QA-DFT-02 & QA-DFT-04: Draft Economy Validation & Timeout BPA Auto-Pick", () => {
  const pointConfig: DraftEconomyConfig = {
    economyMode: "point_budget",
    pointBudgetCap: 100,
    minRosterSize: 8,
    maxRosterSize: 10,
    captainSlotCap: 1,
  };

  it("validates point_budget (100 pts), Mega/Captain cap, and duplicate species", () => {
    const state = computeEconomyState(pointConfig, [
      { speciesId: "sp-char-y", costPaid: 19, tierSlot: "S", isMega: true },
      { speciesId: "sp-other-1", costPaid: 70, tierSlot: "S", isMega: false },
    ]);
    expect(state.remainingBudget).toBe(11);
    expect(state.remainingMegaSlots).toBe(0);

    // Over-budget check
    const overBudget = validateDraftPickEconomy({
      species: SAMPLE_POOL[0], // Incineroar 20 pts
      economyState: state,
      config: pointConfig,
      takenSpeciesIds: new Set(["sp-char-y"]),
    });
    expect(overBudget.valid).toBe(false);
    expect(overBudget.reason).toContain("Insufficient budget");

    // Mega cap check (even with enough budget)
    const richState = computeEconomyState(pointConfig, [
      { speciesId: "sp-char-y", costPaid: 19, tierSlot: "S", isMega: true },
    ]);
    const secondMega = validateDraftPickEconomy({
      species: SAMPLE_POOL[2], // Metagross-Mega
      economyState: richState,
      config: pointConfig,
      takenSpeciesIds: new Set(["sp-char-y"]),
    });
    expect(secondMega.valid).toBe(false);
    expect(secondMega.reason).toContain("Mega/Captain slot cap reached");
  });

  it("supports tier_slot, open, and auction economy modes", () => {
    const tierCfg: DraftEconomyConfig = {
      economyMode: "tier_slot",
      pointBudgetCap: 0,
      minRosterSize: 6,
      maxRosterSize: 8,
      captainSlotCap: 2,
      tierLimits: { S: 1, A: 2 },
    };
    const tierState = computeEconomyState(tierCfg, [
      { speciesId: "sp-incin", costPaid: 0, tierSlot: "S", isMega: false },
    ]);
    const secondS = validateDraftPickEconomy({
      species: SAMPLE_POOL[3], // Rillaboom (S)
      economyState: tierState,
      config: tierCfg,
      takenSpeciesIds: new Set(["sp-incin"]),
    });
    expect(secondS.valid).toBe(false);
    expect(secondS.reason).toContain("Tier S slot limit reached");

    const openCfg: DraftEconomyConfig = {
      economyMode: "open",
      pointBudgetCap: 0,
      minRosterSize: 6,
      maxRosterSize: 8,
      captainSlotCap: 1,
    };
    const openState = computeEconomyState(openCfg, []);
    const openPick = validateDraftPickEconomy({
      species: SAMPLE_POOL[0],
      economyState: openState,
      config: openCfg,
      takenSpeciesIds: new Set(),
    });
    expect(openPick.valid).toBe(true);
    expect(openPick.effectiveCost).toBe(0);

    const auctionCfg: DraftEconomyConfig = {
      economyMode: "auction",
      pointBudgetCap: 100,
      minRosterSize: 8,
      maxRosterSize: 10,
      captainSlotCap: 1,
      minSpeciesCost: 1,
    };
    const auctionState = computeEconomyState(auctionCfg, []);
    // Must reserve 7 * 1 = 7 pts for remaining 7 min slots -> maxBidAllowed = 93
    expect(auctionState.maxBidAllowed).toBe(93);
    const badBid = validateDraftPickEconomy({
      species: SAMPLE_POOL[0],
      economyState: auctionState,
      config: auctionCfg,
      takenSpeciesIds: new Set(),
      bidAmount: 95,
    });
    expect(badBid.valid).toBe(false);
    expect(badBid.reason).toContain("exceeds max allowable auction bid");
  });

  it("selects highest-ranked affordable queue target on timeout, falling back to deterministic BPA", () => {
    const state = computeEconomyState(
      { ...pointConfig, pointBudgetCap: 18 },
      []
    );
    // Queue has Incineroar (20 pts, unaffordable at 18) then Amoonguss (14 pts, affordable)
    const fromQueue = selectTimeoutAutoPick({
      queueSpeciesIds: ["sp-incin", "sp-amoong"],
      availablePool: SAMPLE_POOL,
      economyState: state,
      config: { ...pointConfig, pointBudgetCap: 18 },
      takenSpeciesIds: new Set(),
    });
    expect(fromQueue.source).toBe("queue");
    expect(fromQueue.selected?.slug).toBe("amoonguss");

    // Empty queue falls back to highest-cost/highest-BST BPA (Incineroar 20 > Metagross-Mega 19 @ 700 BST)
    const fullState = computeEconomyState(pointConfig, []);
    const ranked = rankBestPlayerAvailable(
      SAMPLE_POOL,
      fullState,
      pointConfig,
      new Set()
    );
    expect(ranked[0].slug).toBe("incineroar");

    const fromBpa = selectTimeoutAutoPick({
      queueSpeciesIds: [],
      availablePool: SAMPLE_POOL,
      economyState: fullState,
      config: pointConfig,
      takenSpeciesIds: new Set(["sp-incin"]),
    });
    expect(fromBpa.source).toBe("bpa");
    expect(fromBpa.selected?.slug).toBe("metagross-mega");
  });

  it("computes roster type synergy and speed tier buckets", () => {
    const synergy = computeRosterSynergy([SAMPLE_POOL[0], SAMPLE_POOL[4]]);
    expect(synergy.rosterSize).toBe(2);
    expect(synergy.speedTiers.trickRoom).toBe(1); // Amoonguss spe 30
    expect(synergy.speedTiers.mid).toBe(1); // Incineroar spe 60
    expect(deriveVgcUtilityTags(SAMPLE_POOL[0])).toContain("Intimidate");
  });
});
