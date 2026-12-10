import { describe, expect, it } from "vitest";
import {
  buildRosterEmbed,
  buildScheduleEmbed,
  buildStandingsEmbed,
  clearSandboxWebhookLogs,
  dispatchDiscordWebhook,
  generateEd25519TestKeyPair,
  getSandboxWebhookLogs,
  signDiscordPayload,
  verifyDiscordSignature,
} from "@/lib/integrations/discord-bot";
import {
  exportDraftBoardCsv,
  exportStandingsCsv,
  parseDraftBoardCsvImport,
  parseRfc4180Csv,
} from "@/lib/integrations/sheets-csv";
import {
  computePresetContentHash,
  isValidPresetLifecycleTransition,
} from "@/lib/governance/preset-boards";
import {
  SAMPLE_FUTURE_REGULATION_JSON,
  adminRegulationUploadSchema,
} from "@/lib/governance/format-registry";
import type { StandingsRow } from "@/lib/engine/tiebreakers";

describe("Serverless Discord Ed25519 & Broadcast Embeds", () => {
  it("verifies valid Web Crypto Ed25519 signatures and rejects tampered payloads/headers", async () => {
    const { publicKeyHex, privateKey } = await generateEd25519TestKeyPair();
    const rawBody = JSON.stringify({ type: 1 });
    const timestamp = "1764720000";
    const sig = await signDiscordPayload(rawBody, timestamp, privateKey);

    expect(
      await verifyDiscordSignature({
        rawBody,
        signatureHex: sig,
        timestamp,
        publicKeyHex,
      })
    ).toBe(true);

    // Tampered body
    expect(
      await verifyDiscordSignature({
        rawBody: JSON.stringify({ type: 2 }),
        signatureHex: sig,
        timestamp,
        publicKeyHex,
      })
    ).toBe(false);

    // Tampered timestamp
    expect(
      await verifyDiscordSignature({
        rawBody,
        signatureHex: sig,
        timestamp: "1764720001",
        publicKeyHex,
      })
    ).toBe(false);

    // Invalid hex
    expect(
      await verifyDiscordSignature({
        rawBody,
        signatureHex: "not-hex",
        timestamp,
        publicKeyHex,
      })
    ).toBe(false);
  });

  it("formats /roster, /standings, and /schedule Arena Broadcast embeds and logs sandbox webhooks", async () => {
    const rosterEmbed = buildRosterEmbed({
      leagueName: "Champions Cup",
      teamName: "Crimson Vanguard",
      species: [{ nameEn: "Incineroar", pointCost: 16, tierLabel: "S" }],
    });
    expect(rosterEmbed.description).toContain("Incineroar");

    const standingsEmbed = buildStandingsEmbed({
      leagueName: "Champions Cup",
      rows: [
        {
          rank: 1,
          teamName: "Crimson Vanguard",
          wins: 5,
          losses: 0,
          matchPoints: 15,
          effectiveKoDiff: 12,
        },
      ],
    });
    expect(standingsEmbed.description).toContain("#01");

    const scheduleEmbed = buildScheduleEmbed({
      leagueName: "Champions Cup",
      roundLabel: "Week 1",
      matches: [
        {
          coachAName: "Crimson Vanguard",
          coachBName: "Beta Tailwind",
          status: "scheduled",
        },
      ],
    });
    expect(scheduleEmbed.description).toContain("Beta Tailwind");

    clearSandboxWebhookLogs();
    const res = await dispatchDiscordWebhook(
      "draft:pick",
      {
        leagueName: "Champions Cup",
        headline: "Round 1 Pick #1",
        summary: "Crimson Vanguard selected Incineroar (16 PTS).",
      },
      { sandboxOverride: true }
    );
    expect(res.sandboxed).toBe(true);
    expect(res.delivered).toBe(false);
    expect(getSandboxWebhookLogs()).toHaveLength(1);
  });
});

describe("RFC 4180 CSV & Google Sheets Two-Way Pipeline", () => {
  it("round-trips draft board and standings CSV cleanly and surfaces strict row-level Zod errors", () => {
    const csv = exportDraftBoardCsv([
      {
        species_slug: "incineroar",
        name_en: "Incineroar",
        point_cost: 16,
        tier_label: "S",
        is_mega: false,
        utility_tags: ["Intimidate", "Pivot"],
      },
      {
        species_slug: "charizard-mega-y",
        name_en: "Charizard-Mega-Y",
        point_cost: 20,
        tier_label: "S",
        is_mega: true,
        utility_tags: ["Drought"],
      },
    ]);

    const parsedMatrix = parseRfc4180Csv(csv);
    expect(parsedMatrix).toHaveLength(3);

    const validImport = parseDraftBoardCsvImport(
      csv,
      new Set(["incineroar", "charizard-mega-y"])
    );
    expect(validImport.ok).toBe(true);
    expect(validImport.rows).toHaveLength(2);
    expect(validImport.errors).toHaveLength(0);

    const badCsv = [
      "species_slug,point_cost,tier_label,utility_tags",
      "incineroar,-5,Z,Intimidate",
      "incineroar,16,S,Duplicate",
      "illegal-mon,10,B,",
    ].join("\r\n");

    const invalidImport = parseDraftBoardCsvImport(
      badCsv,
      new Set(["incineroar"])
    );
    expect(invalidImport.ok).toBe(false);
    expect(invalidImport.errors.length).toBeGreaterThanOrEqual(2);

    const dummyStandings: StandingsRow[] = [
      {
        rank: 1,
        memberId: "m1",
        teamName: 'Crimson "Vanguard", Alpha',
        seed: 1,
        conference: null,
        division: null,
        matchesPlayed: 2,
        nonByeMatchesPlayed: 2,
        wins: 2,
        losses: 0,
        ties: 0,
        byes: 0,
        matchPoints: 6,
        gamesWon: 4,
        gamesLost: 1,
        gameDiff: 3,
        directKosFor: 12,
        directKosAgainst: 6,
        indirectKosFor: 1,
        indirectKosAgainst: 0,
        effectiveKoDiff: 7,
        winPctExcludingByes: 1,
        owp: 0.5,
        oowp: 0.5,
        h2hMiniLeagueScore: null,
        needsPlayIn: false,
        clinchBadge: "x",
        tiebreakerLog: [],
      },
    ];
    const standingsCsv = exportStandingsCsv(dummyStandings);
    const reparsed = parseRfc4180Csv(standingsCsv);
    expect(reparsed[1][1]).toBe('Crimson "Vanguard", Alpha');
  });
});

describe("QA-PRE-01 & QA-REG-01..03: Preset Lifecycle & Admin Format Registry Validation", () => {
  it("enforces 3-stage preset transitions and computes deterministic SHA-256 content_hash", () => {
    expect(isValidPresetLifecycleTransition("draft", "published")).toBe(true);
    expect(isValidPresetLifecycleTransition("published", "archived")).toBe(true);
    expect(isValidPresetLifecycleTransition("published", "draft")).toBe(false);
    expect(isValidPresetLifecycleTransition("archived", "published")).toBe(false);

    const h1 = computePresetContentHash({
      regulationCode: "champions_reg_md",
      economyModel: "point_budget",
      defaultBudget: 100,
      entries: [
        { species_id: "30000000-0000-0000-0000-000000000002", point_cost: 15, tier_label: "A", is_banned: false },
        { species_id: "30000000-0000-0000-0000-000000000001", point_cost: 16, tier_label: "S", is_banned: false },
      ],
    });
    const h2 = computePresetContentHash({
      regulationCode: "champions_reg_md",
      economyModel: "point_budget",
      defaultBudget: 100,
      entries: [
        { species_id: "30000000-0000-0000-0000-000000000001", point_cost: 16, tier_label: "S", is_banned: false },
        { species_id: "30000000-0000-0000-0000-000000000002", point_cost: 15, tier_label: "A", is_banned: false },
      ],
    });

    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });

  it("validates Admin Format Registry JSON uploads and rejects invalid date windows", () => {
    const valid = adminRegulationUploadSchema.safeParse(
      SAMPLE_FUTURE_REGULATION_JSON
    );
    expect(valid.success).toBe(true);

    const invalidDateWindow = adminRegulationUploadSchema.safeParse({
      ...SAMPLE_FUTURE_REGULATION_JSON,
      starts_at: "2027-06-03T23:59:59Z",
      ends_at: "2027-03-04T00:00:00Z",
    });
    expect(invalidDateWindow.success).toBe(false);
  });
});
