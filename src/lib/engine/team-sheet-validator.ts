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
  /** Exact drafted form resolved from the authoritative roster. */
  rosterSpeciesSlug?: string;
  gender: "M" | "F" | null;
  item: string | null;
  ability: string | null;
  level: number;
  teraType: string | null;
  gigantamax: boolean;
  dynamaxLevel?: number;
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
    | "INVALID_MOVESET"
    | "MALFORMED_SET"
    | "INVALID_STAT_SPREAD"
    | "ILLEGAL_SPECIES"
    | "RESTRICTED_CAP_EXCEEDED"
    | "ILLEGAL_ABILITY"
    | "WRONG_MEGA_STONE";
  slotIndex: number | null;
  speciesName: string | null;
  message: string;
}

/** Registry data is optional in pure/offline callers. The app supplies the
 * explicit league regulation pool, plus its partial public catalog. */
export interface TeamSheetItemRef {
  nameEn: string;
  slug: string;
  isMegaStone: boolean;
  linkedSpeciesSlug: string | null;
}

export interface TeamSheetValidationNotice {
  code: "UNVERIFIED_ITEM" | "UNVERIFIED_MOVE" | "UNVERIFIED_ABILITY";
  slotIndex: number;
  speciesName: string;
  message: string;
}

export interface TeamSheetValidationOptions {
  activeRoster: readonly RosterSpeciesRef[];
  regulationName?: string;
  legalSpeciesIds?: readonly string[];
  restrictedSpeciesIds?: readonly string[];
  maxRestrictedPerTeam?: number;
  knownItems?: readonly TeamSheetItemRef[];
  knownMoves?: readonly string[];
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
  notices: TeamSheetValidationNotice[];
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

const NATURES = new Set([
  "Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile",
  "Relaxed", "Impish", "Lax", "Timid", "Hasty", "Serious", "Jolly", "Naive",
  "Modest", "Mild", "Quiet", "Bashful", "Rash", "Calm", "Gentle", "Sassy",
  "Careful", "Quirky",
].map((nature) => nature.toLowerCase()));

// Showdown identifiers omit punctuation (e.g. King's Rock / Kings Rock).
function showdownId(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/♀/g, "f").replace(/♂/g, "m").replace(/[^a-z0-9]/g, "");
}

function parseStatLine(
  raw: string,
  base: StatSpread
): { spread: StatSpread; malformed: boolean } {
  const next = { ...base };
  const seen = new Set<keyof StatSpread>();
  let malformed = false;
  for (const part of raw.split("/")) {
    const match = /^\s*(\d+)\s+(HP|Atk|Def|SpA|SpD|Spe)\s*$/i.exec(part);
    if (!match) {
      malformed = true;
      continue;
    }
    const val = Number.parseInt(match[1], 10);
    const key = STAT_KEY_MAP[match[2].toLowerCase()];
    if (!key || !Number.isSafeInteger(val) || seen.has(key)) {
      malformed = true;
      continue;
    }
    seen.add(key);
    next[key] = val;
  }
  return { spread: next, malformed };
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

function parsePokepasteWithDiagnostics(rawText: string): {
  sets: ParsedPokemonSet[];
  errors: TeamSheetValidationError[];
} {
  const normalized = rawText.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  const errors: TeamSheetValidationError[] = [];
  if (!normalized) {
    return { sets: [], errors };
  }

  const blocks = normalized
    .split(/\n(?:[ \t]*\n)+/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);

  const sets = blocks.map((block, idx) => {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const header = parseHeaderLine(lines[0] ?? "");
    let ability: string | null = null;
    let level = 50;
    let teraType: string | null = null;
    let gigantamax = false;
    let dynamaxLevel: number | undefined;
    let evs: StatSpread = { ...DEFAULT_EVS };
    let ivs: StatSpread = { ...DEFAULT_IVS };
    let nature = "Serious";
    const moves: string[] = [];
    const seenFields = new Set<string>();
    const issue = (message: string, code: TeamSheetValidationError["code"] = "MALFORMED_SET") => {
      errors.push({ code, slotIndex: idx + 1, speciesName: header.speciesName, message });
    };
    const setField = (key: string) => {
      if (seenFields.has(key)) issue(`Duplicate ${key} line in ${header.speciesName}'s set.`);
      seenFields.add(key);
    };
    if (!header.speciesName) issue("Missing Pokémon species in the set header.");
    if (lines[0]?.includes("@") && !header.item) issue("Missing held item after @.");

    for (let i = 1; i < lines.length; i += 1) {
      const line = lines[i];
      const fieldMatch = /^([a-z][a-z ]*):\s*(.*)$/i.exec(line);
      if (fieldMatch) {
        const key = fieldMatch[1].trim().toLowerCase();
        const value = fieldMatch[2].trim();
        setField(key);
        switch (key) {
          case "ability":
            ability = value || null;
            if (!ability) issue("Ability cannot be blank.");
            break;
          case "level":
            if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
              issue(`Invalid level "${value}".`, "LEVEL_CAP_VIOLATION");
            } else {
              level = Number(value);
            }
            break;
          case "tera type":
            teraType = value || null;
            if (!teraType) issue("Tera Type cannot be blank.");
            break;
          case "gigantamax":
            if (!/^(yes|no)$/i.test(value)) issue("Gigantamax must be Yes or No.");
            gigantamax ||= value.toLowerCase() === "yes";
            break;
          case "dynamax level":
            if (!/^\d+$/.test(value) || Number(value) > 10) {
              issue("Dynamax Level must be an integer between 0 and 10.");
            }
            // A nonzero Dynamax level is distinct from Gigantamax.
            if (/^\d+$/.test(value) && Number(value) <= 10) dynamaxLevel = Number(value);
            break;
          case "evs":
          case "ivs": {
            const parsed = parseStatLine(value, key === "evs" ? evs : ivs);
            if (parsed.malformed) issue(`Invalid or duplicate stat in ${key.toUpperCase()} line.`, "INVALID_STAT_SPREAD");
            if (key === "evs") evs = parsed.spread;
            else ivs = parsed.spread;
            break;
          }
          // Showdown may include these cosmetic metadata lines. They do not
          // affect PDLM's check and will not enter the stat-free OTS export.
          case "shiny":
          case "happiness":
          case "pokeball":
            break;
          default:
            issue(`Unsupported Showdown field "${fieldMatch[1]}".`);
        }
      } else if (/\bNature$/i.test(line)) {
        setField("nature");
        nature = line.replace(/\s+Nature$/i, "").trim();
        if (!NATURES.has(nature.toLowerCase())) issue(`Unknown nature "${nature}".`);
      } else if (line.startsWith("-")) {
        const moveName = line.slice(1).trim();
        if (moveName) moves.push(moveName);
        else issue("A move line cannot be blank.", "INVALID_MOVESET");
      } else {
        issue(`Unrecognized Showdown set line "${line}".`);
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
      ...(dynamaxLevel !== undefined ? { dynamaxLevel } : {}),
      evs,
      ivs,
      nature,
      moves,
    };
  });
  return { sets, errors };
}

export function parsePokepaste(rawText: string): ParsedPokemonSet[] {
  return parsePokepasteWithDiagnostics(rawText).sets;
}

/** OTS contains the public battle information, never private stat spreads,
 * natures, or arbitrary pasted text. This is an export, not a replacement for
 * the full import used by PDLM's existing combined speed-tier display. */
export function formatOpenTeamSheet(sets: readonly ParsedPokemonSet[]): string {
  return sets.map((set) => [
    `${set.speciesName}${set.item ? ` @ ${set.item}` : ""}`,
    ...(set.ability ? [`Ability: ${set.ability}`] : []),
    ...(set.teraType ? [`Tera Type: ${set.teraType}`] : []),
    ...(set.gigantamax ? ["Gigantamax: Yes"] : []),
    ...(Array.isArray(set.moves) ? set.moves.map((move) => `- ${move}`) : []),
  ].join("\n")).join("\n\n");
}

function matchRosterSpecies(
  speciesName: string,
  roster: readonly RosterSpeciesRef[]
): RosterSpeciesRef | null {
  const targetSlug = showdownId(speciesName);
  for (const ref of roster) {
    if (
      showdownId(ref.slug) === targetSlug ||
      showdownId(ref.nameEn) === targetSlug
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
    ...Array.from(DEFAULT_QUARANTINED_ITEMS, showdownId),
    ...(options.quarantinedItemNames ?? []).map(showdownId),
  ]);
  const quarantinedMoves = new Set(
    (options.quarantinedMoveNames ?? []).map(showdownId)
  );

  const parsed = parsePokepasteWithDiagnostics(rawPokepaste);
  const parsedSets = parsed.sets;
  const errors = [...parsed.errors];
  const notices: TeamSheetValidationNotice[] = [];
  const legalSpeciesIds = options.legalSpeciesIds === undefined ? null : new Set(options.legalSpeciesIds);
  const restrictedSpeciesIds = new Set(options.restrictedSpeciesIds ?? []);
  const knownItems = options.knownItems === undefined ? null : new Map(
    options.knownItems.flatMap((item) => [[showdownId(item.nameEn), item] as const, [showdownId(item.slug), item] as const])
  );
  const knownMoves = options.knownMoves === undefined ? null : new Set(options.knownMoves.map(showdownId));
  const regulationLabel = options.regulationName ?? "the league's regulation";

  if (parsedSets.length === 0) {
    errors.push({
      code: "EMPTY_PASTE",
      slotIndex: null,
      speciesName: null,
      message: "Team sheet Pokepaste is empty.",
    });
    return { valid: false, parsedSets, errors, notices };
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
  let restrictedCount = 0;

  for (const set of parsedSets) {
    const normalizedItem = set.item ? showdownId(set.item) : "";
    const itemRef = knownItems?.get(normalizedItem);
    let rosterMatch = matchRosterSpecies(set.speciesName, options.activeRoster);
    // Showdown can export a base form holding its Mega Stone. Resolve only
    // when the registry identifies the exact Mega form owned by this coach.
    const megaByItem = itemRef?.isMegaStone && itemRef.linkedSpeciesSlug
      ? options.activeRoster.find((ref) =>
          ref.isMega && ref.slug === itemRef.linkedSpeciesSlug &&
          !!ref.baseSpeciesSlug && showdownId(ref.baseSpeciesSlug) === showdownId(set.speciesName)
        )
      : undefined;
    if (megaByItem) rosterMatch = megaByItem;
    const issue = (code: TeamSheetValidationError["code"], message: string) =>
      errors.push({ code, slotIndex: set.slotIndex, speciesName: set.speciesName, message });
    const notice = (code: TeamSheetValidationNotice["code"], message: string) =>
      notices.push({ code, slotIndex: set.slotIndex, speciesName: set.speciesName, message });

    if (!rosterMatch) {
      issue("OFF_ROSTER_SPECIES", `${set.speciesName} is not on your active drafted roster.`);
    } else {
      set.rosterSpeciesSlug = rosterMatch.slug;
      if (legalSpeciesIds && !legalSpeciesIds.has(rosterMatch.speciesId)) {
        issue("ILLEGAL_SPECIES", `${set.speciesName} is not in the legal species pool for ${regulationLabel}.`);
      }
      if (restrictedSpeciesIds.has(rosterMatch.speciesId)) restrictedCount += 1;
      if (speciesClause) {
        // Both the Pokédex number and base slug catch base/form duplicates.
        const keys = [`dex:${rosterMatch.dexNumber}`, `base:${showdownId(rosterMatch.baseSpeciesSlug ?? rosterMatch.slug)}`];
        if (keys.some((key) => seenSpeciesKeys.has(key))) {
          issue("SPECIES_CLAUSE_VIOLATION", `Species Clause violation: duplicate species base for ${set.speciesName}.`);
        }
        keys.forEach((key) => seenSpeciesKeys.add(key));
      }

      if (rosterMatch.isMega) {
        megaCount += 1;
        if (!enabledGimmicks.has("mega_evolution")) {
          issue("QUARANTINED_LEGACY_GIMMICK", `Mega Evolution is not enabled for ${regulationLabel}.`);
        }
        if (knownItems && [...knownItems.values()].some((item) =>
          item.isMegaStone && item.linkedSpeciesSlug === rosterMatch?.slug
        ) && itemRef?.linkedSpeciesSlug !== rosterMatch.slug) {
          issue("WRONG_MEGA_STONE", `${set.speciesName} must hold its registered Mega Stone.`);
        }
      }

      if (itemRef?.isMegaStone && itemRef.linkedSpeciesSlug && itemRef.linkedSpeciesSlug !== rosterMatch.slug) {
        issue("WRONG_MEGA_STONE", `${set.item} does not match the selected drafted form.`);
      }

      if (!set.ability) {
        issue("ILLEGAL_ABILITY", `${set.speciesName} must specify an ability for the OTS.`);
      } else if (megaByItem || rosterMatch.abilities.length === 0) {
        // Mega catalog abilities describe the evolved form, not an imported
        // base forme. An empty list similarly conveys no legality evidence.
        notice("UNVERIFIED_ABILITY", `Ability "${set.ability}" could not be checked for ${set.speciesName}.`);
      } else if (!rosterMatch.abilities.some((ability) => showdownId(ability) === showdownId(set.ability!))) {
        issue("ILLEGAL_ABILITY", `Ability "${set.ability}" is not listed for ${set.speciesName} in the species catalog.`);
      }
    }

    const evValues = Object.values(set.evs);
    if (evValues.some((value) => value < 0 || value > 252) ||
        evValues.reduce((total, value) => total + value, 0) > 510) {
      issue("INVALID_STAT_SPREAD", `${set.speciesName} has an invalid EV spread (max 252 per stat, 510 total).`);
    }
    if (Object.values(set.ivs).some((value) => value < 0 || value > 31)) {
      issue("INVALID_STAT_SPREAD", `${set.speciesName} has an invalid IV spread (0–31 per stat).`);
    }

    // Item Clause + Quarantined Items (Z-Crystals)
    if (set.item) {
      if (knownItems && !itemRef) {
        notice("UNVERIFIED_ITEM", `Item "${set.item}" is not in the public item catalog and could not be checked.`);
      }
      if (quarantinedItems.has(normalizedItem)) {
        errors.push({
          code: "ILLEGAL_ITEM",
          slotIndex: set.slotIndex,
          speciesName: set.speciesName,
          message: `Item "${set.item}" is quarantined under ${regulationLabel}.`,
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
        message: `Terastallization (Tera Type: ${set.teraType}) is quarantined in ${regulationLabel}.`,
      });
    }

    if ((set.gigantamax || (set.dynamaxLevel ?? 0) > 0) && !enabledGimmicks.has("dynamax")) {
      errors.push({
        code: "QUARANTINED_LEGACY_GIMMICK",
        slotIndex: set.slotIndex,
        speciesName: set.speciesName,
        message: `Gigantamax / Dynamax is quarantined in ${regulationLabel}.`,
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
      const normMove = showdownId(move);
      if (knownMoves && !knownMoves.has(normMove)) {
        notice("UNVERIFIED_MOVE", `Move "${move}" is not in the public move catalog and could not be checked.`);
      }
      if (quarantinedMoves.has(normMove)) {
        errors.push({
          code: "ILLEGAL_MOVE",
          slotIndex: set.slotIndex,
          speciesName: set.speciesName,
          message: `Move "${move}" is not legal in ${regulationLabel}.`,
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

  if (options.maxRestrictedPerTeam !== undefined && restrictedCount > options.maxRestrictedPerTeam) {
    errors.push({
      code: "RESTRICTED_CAP_EXCEEDED",
      slotIndex: null,
      speciesName: null,
      message: `Team sheet includes ${restrictedCount} restricted Pokémon, exceeding the regulation cap of ${options.maxRestrictedPerTeam}.`,
    });
  }

  return {
    valid: errors.length === 0,
    parsedSets,
    errors,
    notices,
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
  const resolveBaseSpe = (set: ParsedPokemonSet): number => {
    const ref = (set.rosterSpeciesSlug ? params.speciesByName.get(set.rosterSpeciesSlug) : undefined) ?? params.speciesByName.get(normalizeIdentifier(set.speciesName));
    return ref?.baseStats.spe ?? 80;
  };

  const entries: SpeedTierEntry[] = [
    ...params.teamA.map((set) =>
      buildSpeedTierEntry({
        set,
        side: "A",
        coachLabel: params.coachALabel,
        baseSpeed: resolveBaseSpe(set),
      })
    ),
    ...params.teamB.map((set) =>
      buildSpeedTierEntry({
        set,
        side: "B",
        coachLabel: params.coachBLabel,
        baseSpeed: resolveBaseSpe(set),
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
