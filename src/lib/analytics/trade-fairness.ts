/**
 * Standalone Decoupled Trade Fairness Engine.
 *
 * Non-Negotiable Law 5:
 * Strictly decoupled from external linear programming solvers.
 * Executes synchronously in-memory on roster heuristics and mv_species_analytics.
 * Zero I/O, zero network calls, zero `Date.now()`.
 */

import type { DraftBoardSpecies } from "@/lib/engine/draft-economy";
import { computeRosterSynergy, POKEMON_TYPES } from "@/lib/engine/roster-synergy";

export interface TradeAssetInput {
  /** Actual roster-row identity when the source provides it (even for duplicate species). */
  rosterId?: string;
  speciesId: string;
  nameEn: string;
  pointCost: number;
  tierLabel: string | null;
  isMega: boolean;
  typePrimary: string;
  typeSecondary: string | null;
  baseStats: {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
  };
  abilities: string[];
  /** Complete public regulation-specific coverage of relevant legal moves, if available. Never infer from name or speed. */
  knownMoves?: readonly string[];
  /** False when the catalog stats/types could not be loaded; skip roster assessments. */
  catalogDataAvailable?: boolean;
  /** Observed four-of-six selection rate (not draft count, popularity, or win rate). */
  usageRate?: number;
  avgCostPaid?: number;
  draftCount?: number;
}

export interface TradeFairnessBreakdown {
  proposerOutgoingPoints: number;
  proposerIncomingPoints: number;
  pointValueDelta: number;
  proposerAvgSpeedShift: number;
  recipientAvgSpeedShift: number;
  proposerUncoveredWeaknessDelta: number;
  recipientUncoveredWeaknessDelta: number;
  metaUsageDelta: number | null;
  proposerVgc: VgcRosterChange | null;
  recipientVgc: VgcRosterChange | null;
}

export interface VgcRosterChange {
  lostRoles: string[];
  gainedRoles: string[];
  lostPairModes: string[];
  gainedPairModes: string[];
}

export interface TradeFairnessReport {
  fairnessIndex: number; // Advisory heuristic, not a probability or verdict of trade legality.
  verdict: "balanced" | "skewed" | "lopsided";
  favoredSide: "even" | "proposer" | "recipient";
  breakdown: TradeFairnessBreakdown;
  warnings: string[];
  assumptions: string[];
}

const TIER_WEIGHT: Record<string, number> = {
  S: 20,
  A: 15,
  B: 10,
  C: 6,
  D: 3,
};

/**
 * Use actual match selection counts, not arbitrary draft_count/10 saturation.
 * A small sample is inconclusive. Missing/invalid observations stay unknown.
 * The MV counts appearances across both sides in each regulation (bring six, pick four).
 */
export function observedSelectionRate(row: {
  games_brought_six?: number | string | null;
  games_brought_four?: number | string | null;
} | null | undefined): number | undefined {
  if (row?.games_brought_six == null || row.games_brought_four == null) return undefined;
  const six = Number(row.games_brought_six);
  const four = Number(row.games_brought_four);
  if (!Number.isSafeInteger(six) || !Number.isSafeInteger(four) || six < 10 || four < 0 || four > six) {
    return undefined;
  }
  return four / six;
}

export function hasTradeCatalogEvidence(catalog: {
  type_primary?: unknown;
  type_secondary?: unknown;
  base_stats?: unknown;
  abilities?: unknown;
} | null | undefined): boolean {
  if (!catalog) return false;
  const validType = (value: unknown) => typeof value === "string"
    && (POKEMON_TYPES as readonly string[]).includes(value);
  const stats = catalog.base_stats && typeof catalog.base_stats === "object"
    ? catalog.base_stats as Record<string, unknown> : {};
  return validType(catalog.type_primary)
    && (catalog.type_secondary === null || validType(catalog.type_secondary))
    && typeof stats.spe === "number" && Number.isFinite(stats.spe) && stats.spe > 0
    && Array.isArray(catalog.abilities) && catalog.abilities.length > 0
    && catalog.abilities.every((ability) => typeof ability === "string" && ability.trim() !== "");
}

function effectiveAssetValue(asset: TradeAssetInput): number {
  const basePoint = asset.pointCost > 0
    ? asset.pointCost
    : asset.tierLabel
      ? (TIER_WEIGHT[asset.tierLabel.toUpperCase()] ?? 8)
      : 8;
  const megaPremium = asset.isMega ? 2 : 0;
  const analyticsAdj =
    asset.avgCostPaid && Number.isFinite(asset.avgCostPaid) && asset.avgCostPaid > 0
      && (asset.draftCount === undefined || asset.draftCount > 0)
      ? (asset.avgCostPaid - basePoint) * 0.2
      : 0;
  return Math.max(1, basePoint + megaPremium + analyticsAdj);
}

function toSynergySpecies(asset: TradeAssetInput): DraftBoardSpecies {
  return {
    speciesId: asset.speciesId,
    slug: asset.nameEn.toLowerCase().replace(/\s+/g, "-"),
    nameEn: asset.nameEn,
    dexNumber: 0,
    pointCost: asset.pointCost,
    tierLabel: asset.tierLabel ?? "B",
    isMega: asset.isMega,
    typePrimary: asset.typePrimary,
    typeSecondary: asset.typeSecondary,
    baseStats: asset.baseStats,
    abilities: asset.abilities,
    spritePath: null,
  };
}

function avgSpeed(assets: readonly TradeAssetInput[]): number {
  if (assets.length === 0) return 0;
  return (
    assets.reduce((acc, a) => acc + a.baseStats.spe, 0) / assets.length
  );
}

function computeAfterRoster(
  current: readonly TradeAssetInput[],
  gives: readonly TradeAssetInput[],
  receives: readonly TradeAssetInput[]
): TradeAssetInput[] {
  const key = (asset: TradeAssetInput) => asset.rosterId !== undefined
    ? `roster:${asset.rosterId}` : `species:${asset.speciesId}`;
  const pending = new Map<string, number>();
  for (const give of gives) {
    const id = key(give);
    pending.set(id, (pending.get(id) ?? 0) + 1);
  }
  const kept = current.filter((item) => {
    const id = key(item);
    const count = pending.get(id) ?? 0;
    if (count === 0) return true;
    pending.set(id, count - 1);
    return false;
  });
  return [...kept, ...receives];
}

// These are catalog-backed *potential* roles, not the ability or moves selected in a match.
// A known move list is optional: the current catalog has a move table but no species learnsets.
const ROLE_ABILITIES: Readonly<Record<string, readonly string[]>> = {
  Intimidate: ["Intimidate"],
  Prankster: ["Prankster"],
  "Priority protection": ["Armor Tail", "Queenly Majesty", "Dazzling"],
  "Rain setter": ["Drizzle"],
  "Sun setter": ["Drought", "Orichalcum Pulse"],
  "Sand setter": ["Sand Stream"],
  "Snow setter": ["Snow Warning"],
  "Terrain setter": ["Grassy Surge", "Electric Surge", "Psychic Surge", "Misty Surge", "Hadron Engine"],
};
const ROLE_MOVES: Readonly<Record<string, readonly string[]>> = {
  "Fake Out": ["Fake Out"],
  Tailwind: ["Tailwind"],
  "Trick Room": ["Trick Room"],
  "Speed reduction": ["Icy Wind", "Electroweb", "Thunder Wave", "String Shot"],
  Redirection: ["Follow Me", "Rage Powder"],
  "Spread protection": ["Wide Guard"],
};

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const hasOption = (options: readonly string[], wanted: readonly string[]) =>
  wanted.some((option) => options.some((actual) => normalize(option) === normalize(actual)));
const hasAbility = (mon: TradeAssetInput, ...names: string[]) => hasOption(mon.abilities, names);
const hasMove = (mon: TradeAssetInput, ...names: string[]) => hasOption(mon.knownMoves ?? [], names);

function rosterVgcOptions(roster: readonly TradeAssetInput[]) {
  const roles = new Set<string>();
  for (const [role, abilities] of Object.entries(ROLE_ABILITIES)) {
    if (roster.some((mon) => hasOption(mon.abilities, abilities))) roles.add(role);
  }
  for (const [role, moves] of Object.entries(ROLE_MOVES)) {
    if (roster.some((mon) => hasOption(mon.knownMoves ?? [], moves))) roles.add(role);
  }
  // A pair mode needs two distinct species. These are possible pairings, not guaranteed
  // combined strategies or claims about actual selected moves/abilities.
  const pairModes = new Set<string>();
  const pairExists = (
    left: (mon: TradeAssetInput) => boolean,
    right: (mon: TradeAssetInput) => boolean,
  ) => roster.some((a) => left(a) && roster.some((b) => a.speciesId !== b.speciesId && right(b)));
  for (const [label, setters, beneficiaries] of [
    ["Rain + Swift Swim", ["Drizzle"], ["Swift Swim"]],
    ["Sun + Chlorophyll", ["Drought", "Orichalcum Pulse"], ["Chlorophyll"]],
    ["Sand + Sand Rush", ["Sand Stream"], ["Sand Rush"]],
    ["Snow + Slush Rush", ["Snow Warning"], ["Slush Rush"]],
  ] as const) {
    if (pairExists((mon) => hasAbility(mon, ...setters), (mon) => hasAbility(mon, ...beneficiaries))) {
      pairModes.add(label);
    }
  }
  if (pairExists((mon) => hasMove(mon, "Trick Room"), (mon) => mon.baseStats.spe <= 55)) {
    pairModes.add("Trick Room + slow partner");
  }
  if (pairExists((mon) => hasMove(mon, "Fake Out"), (mon) => hasMove(mon, "Tailwind", "Trick Room"))) {
    pairModes.add("Fake Out + speed-control partner");
  }
  return { roles, pairModes };
}

function compareVgc(before: readonly TradeAssetInput[], after: readonly TradeAssetInput[]): VgcRosterChange {
  const old = rosterVgcOptions(before);
  const next = rosterVgcOptions(after);
  const difference = (a: Set<string>, b: Set<string>) => [...a].filter((value) => !b.has(value));
  return {
    lostRoles: difference(old.roles, next.roles),
    gainedRoles: difference(next.roles, old.roles),
    lostPairModes: difference(old.pairModes, next.pairModes),
    gainedPairModes: difference(next.pairModes, old.pairModes),
  };
}

function knownRate(asset: TradeAssetInput) {
  return asset.usageRate !== undefined && Number.isFinite(asset.usageRate)
    && asset.usageRate >= 0 && asset.usageRate <= 1;
}

const averageSelectionRate = (assets: readonly TradeAssetInput[]) =>
  assets.every(knownRate)
    ? assets.reduce((sum, asset) => sum + asset.usageRate!, 0) / assets.length
    : null;

/**
 * Synchronous, zero-LP-solver heuristic evaluation of a proposed multi-asset trade.
 */
export function evaluateTradeFairness(params: {
  proposerRoster: readonly TradeAssetInput[];
  recipientRoster: readonly TradeAssetInput[];
  proposerGives: readonly TradeAssetInput[];
  recipientGives: readonly TradeAssetInput[];
}): TradeFairnessReport {
  const { proposerRoster, recipientRoster, proposerGives, recipientGives } = params;
  const assumptions = [
    "Advisory only: points, catalog options and aggregate match selection are not proof of trade fairness, legality or win probability.",
    "Listed abilities and verified move access describe potential configurations, not selected sets or private team sheets.",
    "Weights are heuristic and uncalibrated; average Speed is reported descriptively, not rewarded as intrinsic strength.",
  ];

  if (proposerGives.length === 0 || recipientGives.length === 0) {
    return {
      fairnessIndex: 0,
      verdict: "lopsided",
      favoredSide: "even",
      breakdown: {
        proposerOutgoingPoints: 0,
        proposerIncomingPoints: 0,
        pointValueDelta: 0,
        proposerAvgSpeedShift: 0,
        recipientAvgSpeedShift: 0,
        proposerUncoveredWeaknessDelta: 0,
        recipientUncoveredWeaknessDelta: 0,
        metaUsageDelta: null,
        proposerVgc: null,
        recipientVgc: null,
      },
      warnings: ["Select at least one Pokémon from each coach to evaluate trade fairness."],
      assumptions,
    };
  }

  // 1. Point & Tier Value Delta (with mild package-consolidation discount for 2-for-1s)
  const rawPropGiveVal = proposerGives.reduce(
    (sum, a) => sum + effectiveAssetValue(a),
    0
  );
  const rawRecipGiveVal = recipientGives.reduce(
    (sum, a) => sum + effectiveAssetValue(a),
    0
  );

  // If sending multiple assets for 1 star, extra slots incur a small dilution discount
  const consolidationAdjProp =
    proposerGives.length > recipientGives.length
      ? (proposerGives.length - recipientGives.length) * 1.5
      : 0;
  const consolidationAdjRecip =
    recipientGives.length > proposerGives.length
      ? (recipientGives.length - proposerGives.length) * 1.5
      : 0;

  const adjustedPropGive = Math.max(1, rawPropGiveVal - consolidationAdjProp);
  const adjustedRecipGive = Math.max(1, rawRecipGiveVal - consolidationAdjRecip);

  // Positive delta = Proposer receives MORE value than they give (favors Proposer)
  const signedValueDelta =
    Math.round((adjustedRecipGive - adjustedPropGive) * 100) / 100;
  const absPointDelta = Math.abs(signedValueDelta);
  const maxSideValue = Math.max(adjustedPropGive, adjustedRecipGive, 1);

  // 2. Speed-Tier Shift across both teams
  const propAfter = computeAfterRoster(
    proposerRoster,
    proposerGives,
    recipientGives
  );
  const recipAfter = computeAfterRoster(
    recipientRoster,
    recipientGives,
    proposerGives
  );

  const assessedRosters = [...proposerRoster, ...recipientRoster, ...proposerGives, ...recipientGives];
  const completeCatalog = assessedRosters.every((asset) => asset.catalogDataAvailable !== false);
  const completeMoves = assessedRosters.every((asset) => asset.knownMoves !== undefined);
  if (!completeCatalog) {
    assumptions.push("Incomplete species catalog: type, speed and roster-role adjustments are omitted.");
  }
  if (!completeMoves) {
    assumptions.push("Regulation-specific learnsets are unavailable or incomplete; unverified Fake Out, Tailwind and Trick Room options are not scored.");
  }

  const propSpeedShift = completeCatalog
    ? Math.round((avgSpeed(propAfter) - avgSpeed(proposerRoster)) * 10) / 10
    : 0;
  const recipSpeedShift = completeCatalog
    ? Math.round((avgSpeed(recipAfter) - avgSpeed(recipientRoster)) * 10) / 10
    : 0;

  // Defensive coverage and speed bucket availability, not average speed as intrinsic strength.
  const propSynBefore = completeCatalog ? computeRosterSynergy(proposerRoster.map(toSynergySpecies)) : null;
  const propSynAfter = completeCatalog ? computeRosterSynergy(propAfter.map(toSynergySpecies)) : null;
  const recipSynBefore = completeCatalog ? computeRosterSynergy(recipientRoster.map(toSynergySpecies)) : null;
  const recipSynAfter = completeCatalog ? computeRosterSynergy(recipAfter.map(toSynergySpecies)) : null;
  const propGapDelta = propSynBefore && propSynAfter
    ? propSynAfter.uncoveredWeaknesses.length - propSynBefore.uncoveredWeaknesses.length
    : 0;
  const recipGapDelta = recipSynBefore && recipSynAfter
    ? recipSynAfter.uncoveredWeaknesses.length - recipSynBefore.uncoveredWeaknesses.length
    : 0;

  // When move coverage is incomplete, compare only ability-based roles; otherwise dropping
  // a known setter for an unverified mon can falsely claim the role is lost.
  const comparable = (roster: readonly TradeAssetInput[]) => completeMoves
    ? roster
    : roster.map((mon) => ({ ...mon, knownMoves: undefined }));
  const propVgc = completeCatalog ? compareVgc(comparable(proposerRoster), comparable(propAfter)) : null;
  const recipVgc = completeCatalog ? compareVgc(comparable(recipientRoster), comparable(recipAfter)) : null;

  // Compare per-asset averages (not total share, which penalizes unequal package sizes twice).
  // A missing observation on either side disables this term instead of filling in fabricated 0.25.
  const propGiveUsage = averageSelectionRate(proposerGives);
  const recipGiveUsage = averageSelectionRate(recipientGives);
  const metaUsageDelta = propGiveUsage !== null && recipGiveUsage !== null
    ? Math.round((recipGiveUsage - propGiveUsage) * 1000) / 1000
    : null;
  if (metaUsageDelta === null) {
    assumptions.push("Insufficient four-of-six match observations; historical selection is not scored.");
  } else {
    assumptions.push("Historical selection is the share of appearances among the submitted six that were picked in the four, not global ladder usage.");
  }

  const valuePenalty = Math.min(60, (absPointDelta / maxSideValue) * 75);
  const lostSpeedBuckets = (before: typeof propSynBefore, after: typeof propSynAfter) => {
    if (!before || !after) return 0;
    return (["trickRoom", "fast", "hyper"] as const)
      .filter((bucket) => before.speedTiers[bucket] > 0 && after.speedTiers[bucket] === 0).length;
  };
  const speedPenalty = Math.min(6, 2 * (
    lostSpeedBuckets(propSynBefore, propSynAfter) + lostSpeedBuckets(recipSynBefore, recipSynAfter)
  ));
  const gapHarm = Math.max(0, propGapDelta) + Math.max(0, recipGapDelta);
  const defensePenalty = Math.min(16, gapHarm * 6);
  const usagePenalty = Math.min(10, Math.abs(metaUsageDelta ?? 0) * 12);
  const vgcPenalty = Math.min(12, [propVgc, recipVgc].reduce(
    (sum, change) => sum + (change ? change.lostRoles.length * 2 + change.lostPairModes.length * 3 : 0),
    0,
  ));

  const fairnessIndex = Math.max(
    0,
    Math.min(
      100,
      Math.round(100 - valuePenalty - speedPenalty - defensePenalty - usagePenalty - vgcPenalty)
    )
  );

  const verdict: TradeFairnessReport["verdict"] =
    fairnessIndex >= 75
      ? "balanced"
      : fairnessIndex >= 50
        ? "skewed"
        : "lopsided";

  // Only point and historical selection signals provide a directional comparison.
  // Conflicting signals mean no clear favored side, not a forced outcome by point sign.
  const valueDirection = absPointDelta >= 2 ? Math.sign(signedValueDelta) : 0;
  const usageDirection = metaUsageDelta !== null && Math.abs(metaUsageDelta) >= 0.2
    ? Math.sign(metaUsageDelta) : 0;
  const conflict = valueDirection !== 0 && usageDirection !== 0 && valueDirection !== usageDirection;
  const direction = conflict ? 0 : valueDirection || usageDirection;
  const favoredSide: TradeFairnessReport["favoredSide"] =
    direction > 0 ? "proposer" : direction < 0 ? "recipient" : "even";

  const warnings: string[] = [];
  if (absPointDelta >= 5) {
    warnings.push(
      `Point/tier valuation gap of ${absPointDelta.toFixed(1)} pts (${
        signedValueDelta > 0 ? "favors Proposer" : "favors Recipient"
      }).`
    );
  }
  const propMegaOut = proposerGives.some((a) => a.isMega);
  const recipMegaOut = recipientGives.some((a) => a.isMega);
  if (propMegaOut !== recipMegaOut && absPointDelta >= 4) {
    warnings.push(
      "Asymmetric Mega slot transfer detected without compensating value."
    );
  }
  if (propGapDelta > 0) {
    warnings.push(
      `Proposer gains +${propGapDelta} uncovered defensive type weakness(es).`
    );
  }
  if (recipGapDelta > 0) {
    warnings.push(
      `Recipient gains +${recipGapDelta} uncovered defensive type weakness(es).`
    );
  }
  if (speedPenalty > 0) {
    warnings.push("One or both rosters lose a base-Speed bucket option. Lower average speed is not intrinsically worse in VGC.");
  }
  if (conflict) warnings.push("Point value and historical selection favor opposite sides; no clear directional advantage.");
  for (const [side, change] of [["Proposer", propVgc], ["Recipient", recipVgc]] as const) {
    if (!change) continue;
    if (change.lostRoles.length) warnings.push(`${side} may lose the last catalog-backed option for: ${change.lostRoles.join(", ")}.`);
    if (change.lostPairModes.length) warnings.push(`${side} loses potential pair modes: ${change.lostPairModes.join(", ")}.`);
  }

  return {
    fairnessIndex,
    verdict,
    favoredSide,
    breakdown: {
      proposerOutgoingPoints: proposerGives.reduce((s, a) => s + a.pointCost, 0),
      proposerIncomingPoints: recipientGives.reduce((s, a) => s + a.pointCost, 0),
      pointValueDelta: signedValueDelta,
      proposerAvgSpeedShift: propSpeedShift,
      recipientAvgSpeedShift: recipSpeedShift,
      proposerUncoveredWeaknessDelta: propGapDelta,
      recipientUncoveredWeaknessDelta: recipGapDelta,
      metaUsageDelta,
      proposerVgc: propVgc,
      recipientVgc: recipVgc,
    },
    warnings,
    assumptions,
  };
}
