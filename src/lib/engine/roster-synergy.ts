/**
 * Pure Deterministic Roster Synergy, Type Coverage & Speed-Tier Engine.
 * Zero I/O, zero network calls, zero `Date.now()`.
 */

import type { DraftBoardSpecies } from "./draft-economy";

export const POKEMON_TYPES = [
  "Normal",
  "Fire",
  "Water",
  "Electric",
  "Grass",
  "Ice",
  "Fighting",
  "Poison",
  "Ground",
  "Flying",
  "Psychic",
  "Bug",
  "Rock",
  "Ghost",
  "Dragon",
  "Dark",
  "Steel",
  "Fairy",
] as const;

export type PokemonType = (typeof POKEMON_TYPES)[number];

// AttackingType -> DefendingType -> multiplier (only non-1x stored)
const TYPE_CHART: Record<PokemonType, Partial<Record<PokemonType, number>>> = {
  Normal: { Rock: 0.5, Ghost: 0, Steel: 0.5 },
  Fire: { Fire: 0.5, Water: 0.5, Grass: 2, Ice: 2, Bug: 2, Rock: 0.5, Dragon: 0.5, Steel: 2 },
  Water: { Fire: 2, Water: 0.5, Grass: 0.5, Ground: 2, Rock: 2, Dragon: 0.5 },
  Electric: { Water: 2, Electric: 0.5, Grass: 0.5, Ground: 0, Flying: 2, Dragon: 0.5 },
  Grass: { Fire: 0.5, Water: 2, Grass: 0.5, Poison: 0.5, Ground: 2, Flying: 0.5, Bug: 0.5, Rock: 2, Dragon: 0.5, Steel: 0.5 },
  Ice: { Fire: 0.5, Water: 0.5, Grass: 2, Ice: 0.5, Ground: 2, Flying: 2, Dragon: 2, Steel: 0.5 },
  Fighting: { Normal: 2, Ice: 2, Poison: 0.5, Flying: 0.5, Psychic: 0.5, Bug: 0.5, Rock: 2, Ghost: 0, Dark: 2, Steel: 2, Fairy: 0.5 },
  Poison: { Grass: 2, Poison: 0.5, Ground: 0.5, Rock: 0.5, Ghost: 0.5, Steel: 0, Fairy: 2 },
  Ground: { Fire: 2, Electric: 2, Grass: 0.5, Poison: 2, Flying: 0, Bug: 0.5, Rock: 2, Steel: 2 },
  Flying: { Electric: 0.5, Grass: 2, Fighting: 2, Bug: 2, Rock: 0.5, Steel: 0.5 },
  Psychic: { Fighting: 2, Poison: 2, Psychic: 0.5, Dark: 0, Steel: 0.5 },
  Bug: { Fire: 0.5, Grass: 2, Fighting: 0.5, Poison: 0.5, Flying: 0.5, Psychic: 2, Ghost: 0.5, Dark: 2, Steel: 0.5, Fairy: 0.5 },
  Rock: { Fire: 2, Ice: 2, Fighting: 0.5, Ground: 0.5, Flying: 2, Bug: 2, Steel: 0.5 },
  Ghost: { Normal: 0, Psychic: 2, Ghost: 2, Dark: 0.5 },
  Dragon: { Dragon: 2, Steel: 0.5, Fairy: 0 },
  Dark: { Fighting: 0.5, Psychic: 2, Ghost: 2, Dark: 0.5, Fairy: 0.5 },
  Steel: { Fire: 0.5, Water: 0.5, Electric: 0.5, Ice: 2, Rock: 2, Steel: 0.5, Fairy: 2 },
  Fairy: { Fire: 0.5, Fighting: 2, Poison: 0.5, Dragon: 2, Dark: 2, Steel: 0.5 },
};

export interface TypeDefenseSummary {
  attackType: PokemonType;
  weakCount: number;
  resistCount: number;
  immuneCount: number;
  netScore: number;
}

export interface SpeedTierBuckets {
  trickRoom: number; // <= 55
  mid: number; // 56 - 95
  fast: number; // 96 - 115
  hyper: number; // >= 116
}

export interface RosterSynergyReport {
  rosterSize: number;
  offensiveStabTypes: PokemonType[];
  defensiveMatrix: TypeDefenseSummary[];
  uncoveredWeaknesses: PokemonType[];
  speedTiers: SpeedTierBuckets;
}

function getEffectiveness(
  attackType: PokemonType,
  defPrimary: string,
  defSecondary: string | null
): number {
  const row = TYPE_CHART[attackType];
  const m1 = row[defPrimary as PokemonType] ?? 1;
  const m2 = defSecondary ? (row[defSecondary as PokemonType] ?? 1) : 1;
  return m1 * m2;
}

export function computeRosterSynergy(
  roster: readonly DraftBoardSpecies[]
): RosterSynergyReport {
  const stabSet = new Set<PokemonType>();
  const speedTiers: SpeedTierBuckets = {
    trickRoom: 0,
    mid: 0,
    fast: 0,
    hyper: 0,
  };

  for (const mon of roster) {
    if ((POKEMON_TYPES as readonly string[]).includes(mon.typePrimary)) {
      stabSet.add(mon.typePrimary as PokemonType);
    }
    if (
      mon.typeSecondary &&
      (POKEMON_TYPES as readonly string[]).includes(mon.typeSecondary)
    ) {
      stabSet.add(mon.typeSecondary as PokemonType);
    }

    const spe = mon.baseStats.spe;
    if (spe <= 55) speedTiers.trickRoom += 1;
    else if (spe <= 95) speedTiers.mid += 1;
    else if (spe <= 115) speedTiers.fast += 1;
    else speedTiers.hyper += 1;
  }

  const defensiveMatrix: TypeDefenseSummary[] = POKEMON_TYPES.map(
    (attackType) => {
      let weakCount = 0;
      let resistCount = 0;
      let immuneCount = 0;

      for (const mon of roster) {
        const mult = getEffectiveness(
          attackType,
          mon.typePrimary,
          mon.typeSecondary
        );
        if (mult === 0) immuneCount += 1;
        else if (mult > 1) weakCount += 1;
        else if (mult < 1) resistCount += 1;
      }

      return {
        attackType,
        weakCount,
        resistCount,
        immuneCount,
        netScore: resistCount + immuneCount * 2 - weakCount,
      };
    }
  );

  const uncoveredWeaknesses = defensiveMatrix
    .filter((entry) => entry.weakCount >= 2 && entry.resistCount + entry.immuneCount === 0)
    .map((entry) => entry.attackType);

  return {
    rosterSize: roster.length,
    offensiveStabTypes: [...stabSet],
    defensiveMatrix,
    uncoveredWeaknesses,
    speedTiers,
  };
}

export function deriveVgcUtilityTags(species: DraftBoardSpecies): string[] {
  const tags: string[] = [];
  if (species.abilities.includes("Intimidate")) {
    tags.push("Intimidate");
  }
  if (species.abilities.includes("Prankster")) {
    tags.push("Prankster");
  }
  if (
    species.abilities.includes("Drizzle") ||
    species.abilities.includes("Drought") ||
    species.abilities.includes("Grassy Surge")
  ) {
    tags.push("Terrain/Weather");
  }
  if (
    species.abilities.includes("Armor Tail") ||
    species.slug === "amoonguss" ||
    species.slug === "incineroar"
  ) {
    tags.push("Redirect/Disrupt");
  }
  if (species.baseStats.spe <= 60) {
    tags.push("TR Option");
  }
  if (species.baseStats.spe >= 100) {
    tags.push("Speed Control");
  }
  if (species.isMega) {
    tags.push("Mega");
  }
  return tags;
}
