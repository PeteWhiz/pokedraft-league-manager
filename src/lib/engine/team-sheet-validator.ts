/**
 * Pure Deterministic Pokepaste / Showdown Open Team Sheet (OTS) Validator
 * and Combined Head-to-Head Speed-Tier Calculator.
 *
 * Zero I/O, zero network calls, zero `Date.now()`.
 * Enforces Pokémon Champions Regulation Set M-D ruleset compliance
 * and legacy gimmick quarantine.
 */

export interface StatSpread {
  hp: number;
  atk: number;
  def: number;
  spa: number;
  spd: number;
  spe: number;
}

export interface ParsedPokemonSet {
  slotIndex: number;
  nickname: string | null;
  speciesName: string;
  gender: "M" | "F" | null;
  item: string | null;
  ability: string | null;
  level: number;
  teraType: string | null;
  gigantamax: boolean;
  evs: StatSpread;
  ivs: StatSpread;
  nature: string;
  moves: string[];
}

export interface RosterSpeciesRef {
  speciesId: string;
  slug: string;
  nameEn: string;
  dexNumber: number;
  baseSpeciesSlug: string | null;
  isMega: boolean;
  baseStats: StatSpread;
  abilities: string[];
  typePrimary: string;
  typeSecondary: string | null;
}

export interface TeamSheetValidationError {
  code:
    | "EMPTY_PASTE"
    | "INVALID_SQUAD_SIZE"
    | "OFF_ROSTER_SPECIES"
    | "SPECIES_CLAUSE_VIOLATION"
    | "ITEM_CLAUSE_VIOLATION"
    | "LEVEL_CAP_VIOLATION"
    | "QUARANTINED_LEGACY_GIMMICK"
    | "ILLEGAL_ITEM"
    | "ILLEGAL_MOVE"
    | "MEGA_CAP_EXCEEDED"
    | "INVALID_MOVESET";
  slotIndex: number | null;
  speciesName: string | null;
  message: string;
}

export interface TeamSheetValidationOptions {
  activeRoster: readonly RosterSpeciesRef[];
  expectedSquadSize?: number;
  levelCap?: number;
  level50AutoAdjust?: boolean;
  speciesClause?: boolean;
  itemClause?: boolean;
  captainSlotCap?: number;
  enabledGimmickSlugs?: readonly string[];
  quarantinedItemNames?: readonly string[];
  quarantinedMoveNames?: readonly string[];
}

export interface TeamSheetValidationResult {
  valid: boolean;
  parsedSets: ParsedPokemonSet[];
  errors: TeamSheetValidationError[];
}

export interface SpeedTierEntry {
  coachLabel: string;
  side: "A" | "B";
  speciesName: string;
  item: string | null;
  ability: string | null;
  nature: string;
  speedEv: number;
  speedIv: number;
  baseSpeed: number;
  speedNatureModifier: "+" | "0" | "-";
  actualSpeed: number;
  maxPlusSpeSpeed: number;
  choiceScarfSpeed: number;
  tailwindSpeed: number;
  abilityBoosterSpeed: number | null;
  abilityBoosterLabel: string | null;
}

export interface CombinedSpeedTierReport {
  normalOrder: SpeedTierEntry[];
  trickRoomOrder: SpeedTierEntry[];
}

const DEFAULT_EVS: StatSpread = {
  hp: 0,
  atk: 0,
  def: 0,
  spa: 0,
  spd: 0,
  spe: 0,
};

const DEFAULT_IVS: StatSpread = {
  hp: 31,
  atk: 31,
  def: 31,
  spa: 31,
  spd: 31,
  spe: 31,
};

const POSITIVE_SPEED_NATURES = new Set([
  "timid",
  "jolly",
  "hasty",
  "naive",
]);

const NEGATIVE_SPEED_NATURES = new Set([
  "brave",
  "relaxed",
  "quiet",
  "sassy",
]);

const DEFAULT_QUARANTINED_ITEMS = new Set([
  "normalium z",
  "firium z",
  "waterium z",
  "electrium z",
  "grassium z",
  "icium z",
  "fightinium z",
  "poisonium z",
  "groundium z",
  "flyinium z",
  "psychium z",
  "buginium z",
  "rockium z",
  "ghostium z",
  "dragonium z",
  "darkinium z",
  "steelium z",
  "fairium z",
]);

const STAT_KEY_MAP: Record<string, keyof StatSpread> = {
  hp: "hp",
  atk: "atk",
  def: "def",
  spa: "spa",
  spd: "spd",
  spe: "spe",
};

function normalizeIdentifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function parseStatLine(raw: string, base: StatSpread): StatSpread {
  const next = { ...base };
  for (const part of raw.split("/")) {
    const match = /^\s*(\d+)\s+(HP|Atk|Def|SpA|SpD|Spe)\s*$/i.exec(part);
    if (!match) continue;
    const val = Number.parseInt(match[1], 10);
    const key = STAT_KEY_MAP[match[2].toLowerCase()];
    if (key && Number.isFinite(val)) {
      next[key] = val;
    }
  }
  return next;
}

function parseHeaderLine(line: string): {
  nickname: string | null;
  speciesName: string;
  gender: "M" | "F" | null;
  item: string | null;
} {
  const atIndex = line.indexOf("@");
  const leftPart = (atIndex >= 0 ? line.slice(0, atIndex) : line).trim();
  const item = atIndex >= 0 ? line.slice(atIndex + 1).trim() || null : null;

  let working = leftPart;
  let gender: "M" | "F" | null = null;
  const genderMatch = /\s+\((M|F)\)\s*$/.exec(working);
  if (genderMatch) {
    gender = genderMatch[1] as "M" | "F";
    working = working.slice(0, genderMatch.index).trim();
  }

  let nickname: string | null = null;
  let speciesName = working;

  // Match "Nickname (Species)" when parentheses wrap the species name
  const nickMatch = /^(.+?)\s+\(([^()]+)\)$/.exec(working);
  if (nickMatch) {
    nickname = nickMatch[1].trim();
    speciesName = nickMatch[2].trim();
  }

  return { nickname, speciesName, gender, item };
}

export function parsePokepaste(rawText: string): ParsedPokemonSet[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return [];
  }

  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);

  return blocks.map((block, idx) => {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const header = parseHeaderLine(lines[0] ?? "");
    let ability: string | null = null;
    let level = 50;
    let teraType: string | null = null;
    let gigantamax = false;
    let evs: StatSpread = { ...DEFAULT_EVS };
    let ivs: StatSpread = { ...DEFAULT_IVS };
    let nature = "Serious";
    const moves: string[] = [];

    for (let i = 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.startsWith("Ability:")) {
        ability = line.slice("Ability:".length).trim() || null;
      } else if (line.startsWith("Level:")) {
        const parsedLvl = Number.parseInt(line.slice("Level:".length).trim(), 10);
        if (Number.isFinite(parsedLvl)) {
          level = parsedLvl;
        }
      } else if (line.startsWith("Tera Type:")) {
        teraType = line.slice("Tera Type:".length).trim() || null;
      } else if (line.startsWith("Gigantamax:")) {
        gigantamax = line.slice("Gigantamax:".length).trim().toLowerCase() === "yes";
      } else if (line.startsWith("EVs:")) {
        evs = parseStatLine(line.slice("EVs:".length), evs);
      } else if (line.startsWith("IVs:")) {
        ivs = parseStatLine(line.slice("IVs:".length), ivs);
      } else if (/\bNature$/i.test(line)) {
        nature = line.replace(/\s+Nature$/i, "").trim();
      } else if (line.startsWith("-")) {
        const moveName = line.slice(1).trim();
        if (moveName.length > 0) {
          moves.push(moveName);
        }
      }
    }

    return {
      slotIndex: idx + 1,
      nickname: header.nickname,
      speciesName: header.speciesName,
      gender: header.gender,
      item: header.item,
      ability,
      level,
      teraType,
      gigantamax,
      evs,
      ivs,
      nature,
      moves,
    };
  });
}

function matchRosterSpecies(
  speciesName: string,
  roster: readonly RosterSpeciesRef[]
): RosterSpeciesRef | null {
  const targetSlug = normalizeIdentifier(speciesName);
  for (const ref of roster) {
    if (
      ref.slug === targetSlug ||
      normalizeIdentifier(ref.nameEn) === targetSlug
    ) {
      return ref;
    }
  }
  return null;
}

export function validateTeamSheet(
  rawPokepaste: string,
  options: TeamSheetValidationOptions
): TeamSheetValidationResult {
  const expectedSquadSize = options.expectedSquadSize ?? 6;
  const levelCap = options.levelCap ?? 50;
  const level50AutoAdjust = options.level50AutoAdjust ?? true;
  const speciesClause = options.speciesClause ?? true;
  const itemClause = options.itemClause ?? true;
  const captainSlotCap = options.captainSlotCap ?? 1;
  const enabledGimmicks = new Set(
    options.enabledGimmickSlugs ?? ["mega_evolution"]
  );
  const quarantinedItems = new Set([
    ...DEFAULT_QUARANTINED_ITEMS,
    ...(options.quarantinedItemNames ?? []).map((s) => s.trim().toLowerCase()),
  ]);
  const quarantinedMoves = new Set(
    (options.quarantinedMoveNames ?? []).map((s) => s.trim().toLowerCase())
  );

  const parsedSets = parsePokepaste(rawPokepaste);
  const errors: TeamSheetValidationError[] = [];

  if (parsedSets.length === 0) {
    errors.push({
      code: "EMPTY_PASTE",
      slotIndex: null,
      speciesName: null,
      message: "Team sheet Pokepaste is empty.",
    });
    return { valid: false, parsedSets, errors };
  }

  if (parsedSets.length !== expectedSquadSize) {
    errors.push({
      code: "INVALID_SQUAD_SIZE",
      slotIndex: null,
      speciesName: null,
      message: `Team sheet must contain exactly ${expectedSquadSize} Pokémon (found ${parsedSets.length}).`,
    });
  }

  const seenSpeciesKeys = new Set<string>();
  const seenItems = new Set<string>();
  let megaCount = 0;

  for (const set of parsedSets) {
    const rosterMatch = matchRosterSpecies(set.speciesName, options.activeRoster);
    if (!rosterMatch) {
      errors.push({
        code: "OFF_ROSTER_SPECIES",
        slotIndex: set.slotIndex,
        speciesName: set.speciesName,
        message: `${set.speciesName} is not on your active drafted roster.`,
      });
    } else {
      if (speciesClause) {
        const speciesKey =
          rosterMatch.baseSpeciesSlug ?? String(rosterMatch.dexNumber);
        if (seenSpeciesKeys.has(speciesKey)) {
          errors.push({
            code: "SPECIES_CLAUSE_VIOLATION",
            slotIndex: set.slotIndex,
            speciesName: set.speciesName,
            message: `Species Clause violation: duplicate species base for ${set.speciesName}.`,
          });
        }
        seenSpeciesKeys.add(speciesKey);
      }

      if (rosterMatch.isMega) {
        megaCount += 1;
      }
    }

    // Item Clause + Quarantined Items (Z-Crystals)
    if (set.item) {
      const normalizedItem = set.item.trim().toLowerCase();
      if (quarantinedItems.has(normalizedItem)) {
        errors.push({
          code: "ILLEGAL_ITEM",
          slotIndex: set.slotIndex,
          speciesName: set.speciesName,
          message: `Item "${set.item}" is quarantined under Pokémon Champions Regulation Set M-D.`,
        });
      }
      if (itemClause) {
        if (seenItems.has(normalizedItem)) {
          errors.push({
            code: "ITEM_CLAUSE_VIOLATION",
            slotIndex: set.slotIndex,
            speciesName: set.speciesName,
            message: `Item Clause violation: duplicate held item "${set.item}".`,
          });
        }
        seenItems.add(normalizedItem);
      }
    }

    // Level 50 validation (auto-adjust allows >= 1 and <= 100 and normalizes to 50)
    if (set.level < 1 || set.level > 100) {
      errors.push({
        code: "LEVEL_CAP_VIOLATION",
        slotIndex: set.slotIndex,
        speciesName: set.speciesName,
        message: `${set.speciesName} has invalid level ${set.level}.`,
      });
    } else if (!level50AutoAdjust && set.level > levelCap) {
      errors.push({
        code: "LEVEL_CAP_VIOLATION",
        slotIndex: set.slotIndex,
        speciesName: set.speciesName,
        message: `${set.speciesName} exceeds level cap ${levelCap} (found Level ${set.level}).`,
      });
    } else if (level50AutoAdjust) {
      set.level = levelCap;
    }

    // Legacy Gimmick Quarantine (Terastallization & Dynamax)
    if (set.teraType && !enabledGimmicks.has("terastallization")) {
      errors.push({
        code: "QUARANTINED_LEGACY_GIMMICK",
        slotIndex: set.slotIndex,
        speciesName: set.speciesName,
        message: `Terastallization (Tera Type: ${set.teraType}) is quarantined in Regulation Set M-D.`,
      });
    }

    if (set.gigantamax && !enabledGimmicks.has("dynamax")) {
      errors.push({
        code: "QUARANTINED_LEGACY_GIMMICK",
        slotIndex: set.slotIndex,
        speciesName: set.speciesName,
        message: `Gigantamax / Dynamax is quarantined in Regulation Set M-D.`,
      });
    }

    // Moveset check
    if (set.moves.length === 0 || set.moves.length > 4) {
      errors.push({
        code: "INVALID_MOVESET",
        slotIndex: set.slotIndex,
        speciesName: set.speciesName,
        message: `${set.speciesName} must specify 1 to 4 moves (found ${set.moves.length}).`,
      });
    }

    const seenMoves = new Set<string>();
    for (const move of set.moves) {
      const normMove = move.trim().toLowerCase();
      if (quarantinedMoves.has(normMove)) {
        errors.push({
          code: "ILLEGAL_MOVE",
          slotIndex: set.slotIndex,
          speciesName: set.speciesName,
          message: `Move "${move}" is not legal in Regulation Set M-D.`,
        });
      }
      if (seenMoves.has(normMove)) {
        errors.push({
          code: "INVALID_MOVESET",
          slotIndex: set.slotIndex,
          speciesName: set.speciesName,
          message: `${set.speciesName} lists duplicate move "${move}".`,
        });
      }
      seenMoves.add(normMove);
    }
  }

  if (megaCount > captainSlotCap) {
    errors.push({
      code: "MEGA_CAP_EXCEEDED",
      slotIndex: null,
      speciesName: null,
      message: `Team sheet includes ${megaCount} Mega Evolutions, exceeding the league cap of ${captainSlotCap}.`,
    });
  }

  return {
    valid: errors.length === 0,
    parsedSets,
    errors,
  };
}

export function getSpeedNatureMultiplier(nature: string): 1.1 | 1.0 | 0.9 {
  const norm = nature.trim().toLowerCase();
  if (POSITIVE_SPEED_NATURES.has(norm)) return 1.1;
  if (NEGATIVE_SPEED_NATURES.has(norm)) return 0.9;
  return 1.0;
}

export function calculateLevel50Speed(
  baseSpe: number,
  ev: number,
  iv: number,
  natureMult: 1.1 | 1.0 | 0.9
): number {
  const raw = Math.floor(((2 * baseSpe + iv + Math.floor(ev / 4)) * 50) / 100) + 5;
  return Math.floor(raw * natureMult);
}

function buildSpeedTierEntry(params: {
  set: ParsedPokemonSet;
  side: "A" | "B";
  coachLabel: string;
  baseSpeed: number;
}): SpeedTierEntry {
  const { set, side, coachLabel, baseSpeed } = params;
  const natureMult = getSpeedNatureMultiplier(set.nature);
  const actualSpeed = calculateLevel50Speed(
    baseSpeed,
    set.evs.spe,
    set.ivs.spe,
    natureMult
  );
  const maxPlusSpeSpeed = calculateLevel50Speed(baseSpeed, 252, 31, 1.1);
  const choiceScarfSpeed = Math.floor(actualSpeed * 1.5);
  const tailwindSpeed = actualSpeed * 2;

  const normAbility = (set.ability ?? "").trim().toLowerCase();
  const normItem = (set.item ?? "").trim().toLowerCase();

  let abilityBoosterSpeed: number | null = null;
  let abilityBoosterLabel: string | null = null;

  if (
    normAbility === "protosynthesis" ||
    normAbility === "quark drive" ||
    normItem === "booster energy"
  ) {
    abilityBoosterSpeed = Math.floor(actualSpeed * 1.5);
    abilityBoosterLabel = "Booster / Proto (1.5x)";
  } else if (
    normAbility === "swift swim" ||
    normAbility === "chlorophyll" ||
    normAbility === "sand rush" ||
    normAbility === "slush rush" ||
    normAbility === "unburden"
  ) {
    abilityBoosterSpeed = actualSpeed * 2;
    abilityBoosterLabel = `${set.ability} (2x)`;
  }

  return {
    coachLabel,
    side,
    speciesName: set.speciesName,
    item: set.item,
    ability: set.ability,
    nature: set.nature,
    speedEv: set.evs.spe,
    speedIv: set.ivs.spe,
    baseSpeed,
    speedNatureModifier:
      natureMult > 1 ? "+" : natureMult < 1 ? "-" : "0",
    actualSpeed,
    maxPlusSpeSpeed,
    choiceScarfSpeed,
    tailwindSpeed,
    abilityBoosterSpeed,
    abilityBoosterLabel,
  };
}

export function computeCombinedSpeedTiers(params: {
  coachALabel: string;
  teamA: readonly ParsedPokemonSet[];
  coachBLabel: string;
  teamB: readonly ParsedPokemonSet[];
  speciesByName: ReadonlyMap<string, RosterSpeciesRef>;
}): CombinedSpeedTierReport {
  const resolveBaseSpe = (speciesName: string): number => {
    const ref = params.speciesByName.get(normalizeIdentifier(speciesName));
    return ref?.baseStats.spe ?? 80;
  };

  const entries: SpeedTierEntry[] = [
    ...params.teamA.map((set) =>
      buildSpeedTierEntry({
        set,
        side: "A",
        coachLabel: params.coachALabel,
        baseSpeed: resolveBaseSpe(set.speciesName),
      })
    ),
    ...params.teamB.map((set) =>
      buildSpeedTierEntry({
        set,
        side: "B",
        coachLabel: params.coachBLabel,
        baseSpeed: resolveBaseSpe(set.speciesName),
      })
    ),
  ];

  const normalOrder = [...entries].sort((a, b) => {
    if (b.actualSpeed !== a.actualSpeed) return b.actualSpeed - a.actualSpeed;
    if (b.baseSpeed !== a.baseSpeed) return b.baseSpeed - a.baseSpeed;
    return a.speciesName.localeCompare(b.speciesName);
  });

  const trickRoomOrder = [...entries].sort((a, b) => {
    if (a.actualSpeed !== b.actualSpeed) return a.actualSpeed - b.actualSpeed;
    if (a.baseSpeed !== b.baseSpeed) return a.baseSpeed - b.baseSpeed;
    return a.speciesName.localeCompare(b.speciesName);
  });

  return { normalOrder, trickRoomOrder };
}
