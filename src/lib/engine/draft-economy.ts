/**
 * Pure Deterministic Draft Economy & Auto-Pick BPA Engine.
 * Zero I/O, zero network calls, zero `Date.now()`.
 *
 * Supports:
 * - `point_budget`: Point budget cap (default 100 pts) with optional minimum reserve per remaining slot.
 * - `tier_slot`: Tier-slot allocation matrix (e.g. S/A/B/C/D quotas).
 * - `open`: Zero-cost free pick up to roster max.
 * - `auction`: Live auction budget validation with min-bid reserve enforcement.
 */

export type DraftEconomyMode = "point_budget" | "tier_slot" | "open" | "auction";

export interface DraftBoardSpecies {
  speciesId: string;
  slug: string;
  nameEn: string;
  dexNumber: number;
  pointCost: number;
  tierLabel: string;
  isMega: boolean;
  baseStats: {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
  };
  typePrimary: string;
  typeSecondary: string | null;
  abilities: string[];
  spritePath: string | null;
}

export interface DraftedPickSummary {
  speciesId: string;
  costPaid: number;
  tierSlot: string | null;
  isMega: boolean;
}

export interface DraftEconomyConfig {
  economyMode: DraftEconomyMode;
  pointBudgetCap: number;
  minRosterSize: number;
  maxRosterSize: number;
  captainSlotCap: number;
  tierLimits?: Record<string, number>;
  minSpeciesCost?: number;
}

export interface DraftEconomyState {
  economyMode: DraftEconomyMode;
  totalBudget: number;
  spentBudget: number;
  remainingBudget: number;
  draftedCount: number;
  remainingRosterSlots: number;
  megaSlotsUsed: number;
  remainingMegaSlots: number;
  tierCounts: Record<string, number>;
  remainingTierSlots: Record<string, number>;
  maxBidAllowed: number;
}

export interface EconomyValidationResult {
  valid: boolean;
  effectiveCost: number;
  effectiveTierSlot: string | null;
  reason?: string;
}

export interface TimeoutAutoPickResult {
  selected: DraftBoardSpecies | null;
  source: "queue" | "bpa" | "none";
  costPaid: number;
  tierSlot: string | null;
}

export function getBaseStatTotal(species: DraftBoardSpecies): number {
  const s = species.baseStats;
  return s.hp + s.atk + s.def + s.spa + s.spd + s.spe;
}

export function computeEconomyState(
  config: DraftEconomyConfig,
  draftedPicks: readonly DraftedPickSummary[]
): DraftEconomyState {
  const spentBudget = draftedPicks.reduce((sum, p) => sum + p.costPaid, 0);
  const remainingBudget = Math.max(0, config.pointBudgetCap - spentBudget);
  const draftedCount = draftedPicks.length;
  const remainingRosterSlots = Math.max(0, config.maxRosterSize - draftedCount);
  const megaSlotsUsed = draftedPicks.filter((p) => p.isMega).length;
  const remainingMegaSlots = Math.max(0, config.captainSlotCap - megaSlotsUsed);

  const tierCounts: Record<string, number> = {};
  for (const pick of draftedPicks) {
    if (pick.tierSlot) {
      tierCounts[pick.tierSlot] = (tierCounts[pick.tierSlot] ?? 0) + 1;
    }
  }

  const remainingTierSlots: Record<string, number> = {};
  if (config.tierLimits) {
    for (const [tier, limit] of Object.entries(config.tierLimits)) {
      remainingTierSlots[tier] = Math.max(0, limit - (tierCounts[tier] ?? 0));
    }
  }

  const minCost = config.minSpeciesCost ?? 1;
  const slotsNeededAfterThis = Math.max(0, config.minRosterSize - draftedCount - 1);
  const maxBidAllowed =
    config.economyMode === "auction"
      ? Math.max(0, remainingBudget - slotsNeededAfterThis * minCost)
      : remainingBudget;

  return {
    economyMode: config.economyMode,
    totalBudget: config.pointBudgetCap,
    spentBudget,
    remainingBudget,
    draftedCount,
    remainingRosterSlots,
    megaSlotsUsed,
    remainingMegaSlots,
    tierCounts,
    remainingTierSlots,
    maxBidAllowed,
  };
}

export function validateDraftPickEconomy(params: {
  species: DraftBoardSpecies;
  economyState: DraftEconomyState;
  config: DraftEconomyConfig;
  takenSpeciesIds: ReadonlySet<string>;
  bidAmount?: number;
}): EconomyValidationResult {
  const { species, economyState, config, takenSpeciesIds, bidAmount } = params;

  if (takenSpeciesIds.has(species.speciesId)) {
    return {
      valid: false,
      effectiveCost: 0,
      effectiveTierSlot: null,
      reason: `${species.nameEn} has already been drafted.`,
    };
  }

  if (economyState.remainingRosterSlots <= 0) {
    return {
      valid: false,
      effectiveCost: 0,
      effectiveTierSlot: null,
      reason: `Roster cap reached (${config.maxRosterSize} species).`,
    };
  }

  if (species.isMega && economyState.remainingMegaSlots <= 0) {
    return {
      valid: false,
      effectiveCost: 0,
      effectiveTierSlot: null,
      reason: `Mega/Captain slot cap reached (${config.captainSlotCap}).`,
    };
  }

  if (config.economyMode === "open") {
    return {
      valid: true,
      effectiveCost: 0,
      effectiveTierSlot: species.tierLabel || null,
    };
  }

  if (config.economyMode === "point_budget") {
    const cost = Math.max(0, species.pointCost);
    if (cost > economyState.remainingBudget) {
      return {
        valid: false,
        effectiveCost: cost,
        effectiveTierSlot: species.tierLabel || null,
        reason: `Insufficient budget: ${species.nameEn} costs ${cost} PTS, only ${economyState.remainingBudget} PTS remaining.`,
      };
    }
    return {
      valid: true,
      effectiveCost: cost,
      effectiveTierSlot: species.tierLabel || null,
    };
  }

  if (config.economyMode === "tier_slot") {
    const tier = species.tierLabel || "C";
    const limits = config.tierLimits ?? { S: 2, A: 3, B: 3, C: 2, D: 2 };
    const used = economyState.tierCounts[tier] ?? 0;
    const limit = limits[tier] ?? 0;
    if (used >= limit) {
      return {
        valid: false,
        effectiveCost: 0,
        effectiveTierSlot: tier,
        reason: `Tier ${tier} slot limit reached (${used}/${limit}).`,
      };
    }
    return {
      valid: true,
      effectiveCost: 0,
      effectiveTierSlot: tier,
    };
  }

  // Auction mode
  const effectiveBid = bidAmount ?? Math.max(config.minSpeciesCost ?? 1, species.pointCost);
  if (effectiveBid < (config.minSpeciesCost ?? 1)) {
    return {
      valid: false,
      effectiveCost: effectiveBid,
      effectiveTierSlot: species.tierLabel || null,
      reason: `Bid ${effectiveBid} is below minimum bid (${config.minSpeciesCost ?? 1}).`,
    };
  }
  if (effectiveBid > economyState.maxBidAllowed) {
    return {
      valid: false,
      effectiveCost: effectiveBid,
      effectiveTierSlot: species.tierLabel || null,
      reason: `Bid ${effectiveBid} exceeds max allowable auction bid (${economyState.maxBidAllowed} PTS) while preserving minimum roster slots.`,
    };
  }

  return {
    valid: true,
    effectiveCost: effectiveBid,
    effectiveTierSlot: species.tierLabel || null,
  };
}

export function rankBestPlayerAvailable(
  availablePool: readonly DraftBoardSpecies[],
  economyState: DraftEconomyState,
  config: DraftEconomyConfig,
  takenSpeciesIds: ReadonlySet<string>
): DraftBoardSpecies[] {
  const candidates = availablePool.filter((species) => {
    const check = validateDraftPickEconomy({
      species,
      economyState,
      config,
      takenSpeciesIds,
    });
    return check.valid;
  });

  return candidates.sort((a, b) => {
    if (b.pointCost !== a.pointCost) return b.pointCost - a.pointCost;
    const bstDiff = getBaseStatTotal(b) - getBaseStatTotal(a);
    if (bstDiff !== 0) return bstDiff;
    if (b.baseStats.spe !== a.baseStats.spe) {
      return b.baseStats.spe - a.baseStats.spe;
    }
    if (a.dexNumber !== b.dexNumber) return a.dexNumber - b.dexNumber;
    return a.slug.localeCompare(b.slug);
  });
}

export function selectTimeoutAutoPick(params: {
  queueSpeciesIds: readonly string[];
  availablePool: readonly DraftBoardSpecies[];
  economyState: DraftEconomyState;
  config: DraftEconomyConfig;
  takenSpeciesIds: ReadonlySet<string>;
}): TimeoutAutoPickResult {
  const {
    queueSpeciesIds,
    availablePool,
    economyState,
    config,
    takenSpeciesIds,
  } = params;

  const byId = new Map<string, DraftBoardSpecies>();
  for (const sp of availablePool) {
    byId.set(sp.speciesId, sp);
  }

  // 1. Check active coach's private queue in strict rank order
  for (const queuedId of queueSpeciesIds) {
    const candidate = byId.get(queuedId);
    if (!candidate) continue;
    const validation = validateDraftPickEconomy({
      species: candidate,
      economyState,
      config,
      takenSpeciesIds,
    });
    if (validation.valid) {
      return {
        selected: candidate,
        source: "queue",
        costPaid: validation.effectiveCost,
        tierSlot: validation.effectiveTierSlot,
      };
    }
  }

  // 2. Fallback to deterministic Best Player Available (BPA)
  const bpaRanked = rankBestPlayerAvailable(
    availablePool,
    economyState,
    config,
    takenSpeciesIds
  );

  if (bpaRanked.length > 0) {
    const best = bpaRanked[0];
    const validation = validateDraftPickEconomy({
      species: best,
      economyState,
      config,
      takenSpeciesIds,
    });
    return {
      selected: best,
      source: "bpa",
      costPaid: validation.effectiveCost,
      tierSlot: validation.effectiveTierSlot,
    };
  }

  return {
    selected: null,
    source: "none",
    costPaid: 0,
    tierSlot: null,
  };
}
