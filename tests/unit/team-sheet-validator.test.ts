import { describe, expect, it } from "vitest";
import {
  calculateLevel50Speed,
  computeCombinedSpeedTiers,
  formatOpenTeamSheet,
  parsePokepaste,
  validateTeamSheet,
  type RosterSpeciesRef,
} from "@/lib/engine/team-sheet-validator";
import {
  buildGoogleCalendarUrl,
  findMutualOverlaps,
  generateMatchIcs,
} from "@/lib/integrations/calendar-ics";

const ROSTER_A: RosterSpeciesRef[] = [
  {
    speciesId: "sp-1",
    slug: "incineroar",
    nameEn: "Incineroar",
    dexNumber: 727,
    baseSpeciesSlug: null,
    isMega: false,
    baseStats: { hp: 95, atk: 115, def: 90, spa: 80, spd: 90, spe: 60 },
    abilities: ["Intimidate"],
    typePrimary: "Fire",
    typeSecondary: "Dark",
  },
  {
    speciesId: "sp-2",
    slug: "amoonguss",
    nameEn: "Amoonguss",
    dexNumber: 591,
    baseSpeciesSlug: null,
    isMega: false,
    baseStats: { hp: 114, atk: 85, def: 70, spa: 85, spd: 80, spe: 30 },
    abilities: ["Regenerator"],
    typePrimary: "Grass",
    typeSecondary: "Poison",
  },
  {
    speciesId: "sp-3",
    slug: "tornadus-incarnate",
    nameEn: "Tornadus",
    dexNumber: 641,
    baseSpeciesSlug: null,
    isMega: false,
    baseStats: { hp: 79, atk: 115, def: 70, spa: 125, spd: 80, spe: 111 },
    abilities: ["Prankster"],
    typePrimary: "Flying",
    typeSecondary: null,
  },
  {
    speciesId: "sp-4",
    slug: "urshifu-rapid-strike",
    nameEn: "Urshifu-Rapid-Strike",
    dexNumber: 892,
    baseSpeciesSlug: null,
    isMega: false,
    baseStats: { hp: 100, atk: 130, def: 100, spa: 63, spd: 60, spe: 97 },
    abilities: ["Unseen Fist"],
    typePrimary: "Fighting",
    typeSecondary: "Water",
  },
  {
    speciesId: "sp-5",
    slug: "gholdengo",
    nameEn: "Gholdengo",
    dexNumber: 1000,
    baseSpeciesSlug: null,
    isMega: false,
    baseStats: { hp: 87, atk: 60, def: 95, spa: 133, spd: 91, spe: 84 },
    abilities: ["Good as Gold"],
    typePrimary: "Steel",
    typeSecondary: "Ghost",
  },
  {
    speciesId: "sp-6",
    slug: "charizard-mega-y",
    nameEn: "Charizard-Mega-Y",
    dexNumber: 6,
    baseSpeciesSlug: "charizard",
    isMega: true,
    baseStats: { hp: 78, atk: 104, def: 78, spa: 159, spd: 115, spe: 100 },
    abilities: ["Drought"],
    typePrimary: "Fire",
    typeSecondary: "Flying",
  },
];

const VALID_PASTE_A = `
Incineroar @ Safety Goggles
Ability: Intimidate
Level: 50
EVs: 252 HP / 4 Atk / 252 Spe
Jolly Nature
- Fake Out
- Flare Blitz
- Parting Shot
- Protect

Amoonguss @ Rocky Helmet
Ability: Regenerator
Level: 50
EVs: 252 HP / 252 Def / 4 SpD
Relaxed Nature
IVs: 0 Spe
- Spore
- Rage Powder
- Pollen Puff
- Protect

Tornadus @ Covert Cloak
Ability: Prankster
Level: 50
EVs: 4 HP / 252 SpA / 252 Spe
Timid Nature
- Bleakwind Storm
- Tailwind
- Protect

Urshifu-Rapid-Strike @ Choice Scarf
Ability: Unseen Fist
Level: 50
EVs: 4 HP / 252 Atk / 252 Spe
Jolly Nature
- Surging Strikes
- Close Combat

Gholdengo @ Life Orb
Ability: Good as Gold
Level: 50
EVs: 4 HP / 252 SpA / 252 Spe
Timid Nature
- Make It Rain
- Protect

Charizard-Mega-Y @ Charizardite Y
Ability: Drought
Level: 50
EVs: 4 HP / 252 SpA / 252 Spe
Timid Nature
- Heat Wave
- Protect
`.trim();

describe("QA-TS-01..04: Pure Pokepaste OTS Validator", () => {
  it("parses and validates a 6-Pokémon Regulation Set M-D Pokepaste cleanly", () => {
    const sets = parsePokepaste(VALID_PASTE_A);
    expect(sets).toHaveLength(6);
    expect(sets[0].speciesName).toBe("Incineroar");
    expect(sets[0].item).toBe("Safety Goggles");
    expect(sets[1].ivs.spe).toBe(0);
    expect(sets[5].speciesName).toBe("Charizard-Mega-Y");

    const res = validateTeamSheet(VALID_PASTE_A, {
      activeRoster: ROSTER_A,
      expectedSquadSize: 6,
      levelCap: 50,
      level50AutoAdjust: true,
      speciesClause: true,
      itemClause: true,
      captainSlotCap: 1,
      enabledGimmickSlugs: ["mega_evolution"],
    });
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it("rejects off-roster species (QA-TS-02)", () => {
    const offRosterPaste = VALID_PASTE_A.replace("Gholdengo @ Life Orb", "Flutter Mane @ Booster Energy");
    const res = validateTeamSheet(offRosterPaste, {
      activeRoster: ROSTER_A,
    });
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "OFF_ROSTER_SPECIES")).toBe(true);
  });

  it("enforces Species Clause and Item Clause (QA-TS-03)", () => {
    const dupItem = VALID_PASTE_A.replace("Life Orb", "Safety Goggles");
    const itemRes = validateTeamSheet(dupItem, {
      activeRoster: ROSTER_A,
    });
    expect(itemRes.valid).toBe(false);
    expect(itemRes.errors.some((e) => e.code === "ITEM_CLAUSE_VIOLATION")).toBe(true);

    const dupSpecies = VALID_PASTE_A.replace("Gholdengo @ Life Orb", "Incineroar @ Life Orb");
    const spRes = validateTeamSheet(dupSpecies, {
      activeRoster: ROSTER_A,
    });
    expect(spRes.valid).toBe(false);
    expect(spRes.errors.some((e) => e.code === "SPECIES_CLAUSE_VIOLATION")).toBe(true);
  });

  it("blocks quarantined legacy gimmicks (Terastallization, Dynamax, Z-Moves) (QA-TS-04)", () => {
    const teraPaste = VALID_PASTE_A.replace("Level: 50\nEVs: 252 HP / 4 Atk / 252 Spe", "Level: 50\nTera Type: Ghost\nEVs: 252 HP / 4 Atk / 252 Spe");
    const teraRes = validateTeamSheet(teraPaste, { activeRoster: ROSTER_A });
    expect(teraRes.valid).toBe(false);
    expect(teraRes.errors.some((e) => e.code === "QUARANTINED_LEGACY_GIMMICK")).toBe(true);

    const dmaxPaste = VALID_PASTE_A.replace("Level: 50\nEVs: 252 HP / 4 Atk / 252 Spe", "Level: 50\nGigantamax: Yes\nEVs: 252 HP / 4 Atk / 252 Spe");
    const dmaxRes = validateTeamSheet(dmaxPaste, { activeRoster: ROSTER_A });
    expect(dmaxRes.valid).toBe(false);
    expect(dmaxRes.errors.some((e) => e.code === "QUARANTINED_LEGACY_GIMMICK")).toBe(true);

    const zPaste = VALID_PASTE_A.replace("Life Orb", "Normalium Z");
    const zRes = validateTeamSheet(zPaste, { activeRoster: ROSTER_A });
    expect(zRes.valid).toBe(false);
    expect(zRes.errors.some((e) => e.code === "ILLEGAL_ITEM")).toBe(true);
  });

  it("rejects squad size != 6 and checks Level 50 auto-adjust", () => {
    const fiveMon = VALID_PASTE_A.split("\n\n").slice(0, 5).join("\n\n");
    const res = validateTeamSheet(fiveMon, { activeRoster: ROSTER_A });
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "INVALID_SQUAD_SIZE")).toBe(true);

    const lvl100 = VALID_PASTE_A.replace("Level: 50", "Level: 100");
    const strictLvl = validateTeamSheet(lvl100, {
      activeRoster: ROSTER_A,
      level50AutoAdjust: false,
    });
    expect(strictLvl.valid).toBe(false);
    expect(strictLvl.errors.some((e) => e.code === "LEVEL_CAP_VIOLATION")).toBe(true);

    const autoLvl = validateTeamSheet(lvl100, {
      activeRoster: ROSTER_A,
      level50AutoAdjust: true,
    });
    expect(autoLvl.valid).toBe(true);
    expect(autoLvl.parsedSets[0].level).toBe(50);
  });
});

describe("Showdown import and regulation registry checks", () => {
  const roster = ROSTER_A;
  const charizardite = {
    slug: "charizardite-y", nameEn: "Charizardite Y",
    isMegaStone: true, linkedSpeciesSlug: "charizard-mega-y",
  };
  const opts = {
    activeRoster: roster,
    legalSpeciesIds: roster.map((ref) => ref.speciesId),
    regulationName: "Pilot regulation",
  };

  it("supports BOM, CRLF and blank spacer lines, plus nicknames and genders", () => {
    const paste = "\uFEFF" + VALID_PASTE_A
      .replace("Incineroar @", "Cat (Incineroar) (M) @")
      .replaceAll("\n\n", "\n  \n")
      .replaceAll("\n", "\r\n");
    const result = validateTeamSheet(paste, opts);
    expect(result.valid).toBe(true);
    expect(result.parsedSets[0]).toMatchObject({
      speciesName: "Incineroar", nickname: "Cat", gender: "M",
    });
  });

  it.each([
    ["EVs: 252 HP / 4 Atk / 252 Spe", "EVs: 253 HP / 4 Atk / 252 Spe", "INVALID_STAT_SPREAD"],
    ["EVs: 252 HP / 4 Atk / 252 Spe", "EVs: 252 HP / 252 Atk / 252 Spe", "INVALID_STAT_SPREAD"],
    ["EVs: 252 HP / 4 Atk / 252 Spe", "EVs: 252 HP / 4 HP / 252 Spe", "INVALID_STAT_SPREAD"],
    ["IVs: 0 Spe", "IVs: 32 Spe", "INVALID_STAT_SPREAD"],
    ["IVs: 0 Spe", "IVs: abc Spe", "INVALID_STAT_SPREAD"],
    ["Level: 50", "Level: 50junk", "LEVEL_CAP_VIOLATION"],
    ["Ability: Intimidate", "Ability: Intimidate\nAbility: Blaze", "MALFORMED_SET"],
    ["Ability: Intimidate", "Ability: Pressure", "ILLEGAL_ABILITY"],
    ["Jolly Nature", "Fictional Nature", "MALFORMED_SET"],
    ["- Protect", "- Protect\n- protect", "INVALID_MOVESET"],
    ["Level: 50", "Level: 50\nDynamax Level: 10\nGigantamax: No", "QUARANTINED_LEGACY_GIMMICK"],
  ])("rejects invalid input %s -> %s", (from, to, code) => {
    const result = validateTeamSheet(VALID_PASTE_A.replace(from, to), opts);
    expect(result.valid).toBe(false);
    expect(result.errors.some((error) => error.code === code)).toBe(true);
  });

  it("does not infer regulation legality from drafted roster membership", () => {
    const result = validateTeamSheet(VALID_PASTE_A, {
      ...opts,
      legalSpeciesIds: opts.legalSpeciesIds.filter((id) => id !== "sp-5"),
      restrictedSpeciesIds: ["sp-3", "sp-4"],
      maxRestrictedPerTeam: 1,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(["ILLEGAL_SPECIES", "RESTRICTED_CAP_EXCEEDED"])
    );
  });

  it("enforces species clause across base and mega forms with different slugs", () => {
    const base = { ...roster[5], speciesId: "base", slug: "charizard", nameEn: "Charizard", isMega: false, baseSpeciesSlug: null };
    const paste = VALID_PASTE_A.split("\n\n").slice(0, 5).join("\n\n") +
      "\n\nCharizard @ Focus Sash\nAbility: Drought\n- Protect" +
      "\n\nCharizard-Mega-Y @ Charizardite Y\nAbility: Drought\n- Protect";
    const result = validateTeamSheet(paste, {
      ...opts,
      activeRoster: [...roster, base],
      legalSpeciesIds: [...opts.legalSpeciesIds, "base"],
      expectedSquadSize: 7,
    });
    expect(result.errors.some((entry) => entry.code === "SPECIES_CLAUSE_VIOLATION")).toBe(true);
  });

  it("resolves imported base form holding the exact registered Mega Stone", () => {
    const paste = VALID_PASTE_A.replace("Charizard-Mega-Y", "Charizard").replace("Ability: Drought", "Ability: Blaze");
    const result = validateTeamSheet(paste, { ...opts, knownItems: [charizardite] });
    expect(result.valid).toBe(true);
    expect(result.parsedSets[5].rosterSpeciesSlug).toBe("charizard-mega-y");
    expect(result.notices.some((notice) => notice.code === "UNVERIFIED_ABILITY")).toBe(true);

    const ladder = computeCombinedSpeedTiers({
      coachALabel: "A", teamA: result.parsedSets, coachBLabel: "B", teamB: [],
      speciesByName: new Map(roster.map((ref) => [ref.slug, ref])),
    });
    expect(ladder.normalOrder.find((row) => row.speciesName === "Charizard")?.baseSpeed).toBe(100);

    const mismatched = validateTeamSheet(VALID_PASTE_A.replace("Charizardite Y", "Focus Sash"), {
      ...opts, knownItems: [charizardite],
    });
    expect(mismatched.errors.some((error) => error.code === "WRONG_MEGA_STONE")).toBe(true);
    const disabled = validateTeamSheet(VALID_PASTE_A, { ...opts, enabledGimmickSlugs: [] });
    expect(disabled.errors.some((error) => error.code === "QUARANTINED_LEGACY_GIMMICK")).toBe(true);
  });

  it("reports unknown items and moves as unverified, not as confirmed legal or illegal", () => {
    const result = validateTeamSheet(VALID_PASTE_A, {
      ...opts, knownItems: [charizardite], knownMoves: ["Protect", "Fake Out"],
    });
    expect(result.valid).toBe(true);
    expect(result.notices).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "UNVERIFIED_ITEM", speciesName: "Incineroar" }),
      expect.objectContaining({ code: "UNVERIFIED_MOVE", speciesName: "Amoonguss" }),
    ]));
    const blocked = validateTeamSheet(VALID_PASTE_A, { ...opts, quarantinedMoveNames: ["Fake Out"] });
    expect(blocked.errors.some((error) => error.code === "ILLEGAL_MOVE")).toBe(true);
  });

  it("checks punctuation-equivalent duplicate held items and moves", () => {
    const paste = VALID_PASTE_A.replace("Safety Goggles", "King's Rock").replace("Rocky Helmet", "Kings Rock");
    const result = validateTeamSheet(paste, opts);
    expect(result.errors.some((error) => error.code === "ITEM_CLAUSE_VIOLATION")).toBe(true);
    const duplicate = VALID_PASTE_A.replace("Fake Out", "FakeOut").replace("Parting Shot", "Fake Out");
    expect(validateTeamSheet(duplicate, opts).errors.some((error) => error.code === "INVALID_MOVESET")).toBe(true);
  });

  it("exports only the stat-free OTS from the parsed sets", () => {
    const result = validateTeamSheet(VALID_PASTE_A.replace("Incineroar @", "Secret Cat (Incineroar) @"), opts);
    const ots = formatOpenTeamSheet(result.parsedSets);
    expect(ots).toContain("Incineroar @ Safety Goggles\nAbility: Intimidate\n- Fake Out");
    expect(ots).toContain("Charizard-Mega-Y @ Charizardite Y");
    expect(ots).not.toMatch(/Secret Cat|EVs:|IVs:|Nature|Level:/);
    expect(parsePokepaste(ots)).toHaveLength(6);
  });
});

describe("QA-TS-05 & QA-SCH-01..03: Combined Speed Tier Math & RFC 5545 .ics", () => {
  it("computes Level 50 speeds, Choice Scarf 1.5x, Tailwind 2x, and Trick Room order", () => {
    // Tornadus base 111, 252 Spe EV, 31 IV, Timid (+10%) = floor(floor(222+31+63)*0.5+5)*1.1 = floor(163*1.1) = 179
    expect(calculateLevel50Speed(111, 252, 31, 1.1)).toBe(179);
    // Amoonguss base 30, 0 EV, 0 IV, Relaxed (-10%) = floor((30+5)*0.9) = 31
    expect(calculateLevel50Speed(30, 0, 0, 0.9)).toBe(31);

    const teamA = parsePokepaste(VALID_PASTE_A);
    const map = new Map(ROSTER_A.map((r) => [r.slug, r]));
    map.set("tornadus", ROSTER_A[2]);

    const report = computeCombinedSpeedTiers({
      coachALabel: "Comm A",
      teamA,
      coachBLabel: "Coach B",
      teamB: teamA,
      speciesByName: map,
    });

    expect(report.normalOrder).toHaveLength(12);
    expect(report.normalOrder[0].speciesName).toBe("Tornadus");
    expect(report.normalOrder[0].actualSpeed).toBe(179);
    expect(report.normalOrder[0].tailwindSpeed).toBe(358);

    const urshifuRow = report.normalOrder.find(
      (e) => e.speciesName === "Urshifu-Rapid-Strike"
    );
    expect(urshifuRow?.actualSpeed).toBe(163);
    expect(urshifuRow?.choiceScarfSpeed).toBe(244);

    expect(report.trickRoomOrder[0].speciesName).toBe("Amoonguss");
    expect(report.trickRoomOrder[0].actualSpeed).toBe(31);
  });

  it("detects mutual When2Meet overlaps and generates valid RFC 5545 .ics & Google Calendar URL", () => {
    const s1 = { slotStart: "2026-12-12T18:00:00.000Z", slotEnd: "2026-12-12T18:30:00.000Z" };
    const s2 = { slotStart: "2026-12-12T18:30:00.000Z", slotEnd: "2026-12-12T19:00:00.000Z" };
    const s3 = { slotStart: "2026-12-12T19:00:00.000Z", slotEnd: "2026-12-12T19:30:00.000Z" };

    const overlaps = findMutualOverlaps([s1, s2], [s2, s3]);
    expect(overlaps).toEqual([s2]);

    const ics = generateMatchIcs({
      matchId: "11111111-1111-4111-8111-111111111111",
      leagueName: "Champions League",
      roundLabel: "Week 1",
      coachAName: "Crimson Vanguard",
      coachBName: "Beta Tailwind",
      scheduledStartIso: "2026-12-12T18:30:00.000Z",
      generatedAtIso: "2026-12-10T12:00:00.000Z",
    });

    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART:20261212T183000Z");
    expect(ics).toContain("DTEND:20261212T193000Z");
    expect(ics).toContain("END:VEVENT");
    expect(ics).toContain("END:VCALENDAR");

    const gcalUrl = buildGoogleCalendarUrl({
      matchId: "11111111-1111-4111-8111-111111111111",
      leagueName: "Champions League",
      roundLabel: "Week 1",
      coachAName: "Crimson Vanguard",
      coachBName: "Beta Tailwind",
      scheduledStartIso: "2026-12-12T18:30:00.000Z",
      generatedAtIso: "2026-12-10T12:00:00.000Z",
    });
    expect(gcalUrl).toContain("https://calendar.google.com/calendar/render");
    expect(gcalUrl).toContain("20261212T183000Z%2F20261212T193000Z");
  });
});
