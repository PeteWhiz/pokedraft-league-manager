/**
 * Standalone Decoupled Trade Fairness Engine.
 *
 * Non-Negotiable Law 5:
 * Strictly decoupled from external linear programming solvers.
 * Executes synchronously in-memory on roster heuristics and mv_species_analytics.
 * Zero I/O, zero network calls, zero `Date.now()`.
 */

import type { DraftBoardSpecies } from "@/lib/engine/draft-economy";
import { computeRosterSynergy } from "@/lib/engine/roster-synergy";

export interface TradeAssetInput {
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
  usageRate?: number; // 0..1 normalized usage or draft frequency from mv_species_analytics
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
  metaUsageDelta: number;
}

export interface TradeFairnessReport {
  fairnessIndex: number; // 0 (severely lopsided) to 100 (perfectly balanced)
  verdict: "balanced" | "skewed" | "lopsided";
  favoredSide: "even" | "proposer" | "recipient";
  breakdown: TradeFairnessBreakdown;
  warnings: string[];
}

const TIER_WEIGHT: Record<string, number> = {
  S: 20,
  A: 15,
  B: 10,
  C: 6,
  D: 3,
};

function effectiveAssetValue(asset: TradeAssetInput): number {
  const basePoint = asset.pointCost > 0
    ? asset.pointCost
    : asset.tierLabel
      ? (TIER_WEIGHT[asset.tierLabel.toUpperCase()] ?? 8)
      : 8;
  const megaPremium = asset.isMega ? 2 : 0;
  const analyticsAdj =
    asset.avgCostPaid && asset.avgCostPaid > 0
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
  const giveIds = new Set(gives.map((g) => g.speciesId));
  return [...current.filter((item) => !giveIds.has(item.speciesId)), ...receives];
}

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
        metaUsageDelta: 0,
      },
      warnings: ["Select at least one Pokémon from each coach to evaluate trade fairness."],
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

  const propSpeedShift =
    Math.round((avgSpeed(propAfter) - avgSpeed(proposerRoster)) * 10) / 10;
  const recipSpeedShift =
    Math.round((avgSpeed(recipAfter) - avgSpeed(recipientRoster)) * 10) / 10;

  // 3. Defensive Type-Gap Impact via Roster Synergy Engine
  const propSynBefore = computeRosterSynergy(
    proposerRoster.map(toSynergySpecies)
  );
  const propSynAfter = computeRosterSynergy(propAfter.map(toSynergySpecies));
  const recipSynBefore = computeRosterSynergy(
    recipientRoster.map(toSynergySpecies)
  );
  const recipSynAfter = computeRosterSynergy(recipAfter.map(toSynergySpecies));

  const propGapDelta =
    propSynAfter.uncoveredWeaknesses.length -
    propSynBefore.uncoveredWeaknesses.length;
  const recipGapDelta =
    recipSynAfter.uncoveredWeaknesses.length -
    recipSynBefore.uncoveredWeaknesses.length;

  // 4. Meta Usage Delta (mv_species_analytics)
  const propGiveUsage = proposerGives.reduce(
    (s, a) => s + (a.usageRate ?? 0.25),
    0
  );
  const recipGiveUsage = recipientGives.reduce(
    (s, a) => s + (a.usageRate ?? 0.25),
    0
  );
  const metaUsageDelta =
    Math.round((recipGiveUsage - propGiveUsage) * 1000) / 1000;

  // Compute Fairness Penalties
  const valuePenalty = Math.min(60, (absPointDelta / maxSideValue) * 75);
  const speedAsymmetry = Math.abs(propSpeedShift - recipSpeedShift);
  const speedPenalty = Math.min(14, speedAsymmetry * 0.45);
  const gapHarm = Math.max(0, propGapDelta) + Math.max(0, recipGapDelta);
  const defensePenalty = Math.min(16, gapHarm * 6);
  const usagePenalty = Math.min(10, Math.abs(metaUsageDelta) * 12);

  const fairnessIndex = Math.max(
    0,
    Math.min(
      100,
      Math.round(100 - valuePenalty - speedPenalty - defensePenalty - usagePenalty)
    )
  );

  const verdict: TradeFairnessReport["verdict"] =
    fairnessIndex >= 75
      ? "balanced"
      : fairnessIndex >= 50
        ? "skewed"
        : "lopsided";

  const favoredSide: TradeFairnessReport["favoredSide"] =
    Math.abs(signedValueDelta) < 2 && Math.abs(metaUsageDelta) < 0.2
      ? "even"
      : signedValueDelta >= 0
        ? "proposer"
        : "recipient";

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
  if (speedAsymmetry >= 12) {
    warnings.push(
      `Significant Speed-tier asymmetry (${Math.abs(propSpeedShift - recipSpeedShift).toFixed(1)} base Spe swing).`
    );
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
    },
    warnings,
  };
}
