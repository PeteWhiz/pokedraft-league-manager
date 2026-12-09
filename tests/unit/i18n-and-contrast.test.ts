import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SUPPORTED_LOCALES, type AppLocale } from "@/i18n/routing";
import { resolveCompetitiveEntityName } from "@/i18n/entity-localization";
import {
  BROADCAST_DARK_CANVAS,
  BROADCAST_LIGHT_SURFACE,
  WCAG_AA_MIN_CONTRAST,
  clampLeagueAccent,
  getContrastRatio,
  resolveLeagueAccentPair,
} from "@/lib/theme/league-accent";

const MESSAGES_DIR = path.resolve(process.cwd(), "messages");

type MessageTree = { [key: string]: string | MessageTree };

function loadMessages(locale: AppLocale): MessageTree {
  const filePath = path.join(MESSAGES_DIR, `${locale}.json`);
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw) as MessageTree;
}

function flattenKeys(tree: MessageTree, prefix = ""): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      result[fullKey] = value;
    } else if (value && typeof value === "object") {
      Object.assign(result, flattenKeys(value, fullKey));
    }
  }
  return result;
}

describe("QA-I18N-01: 11-Locale Key Parity", () => {
  const enFlat = flattenKeys(loadMessages("en"));
  const enKeys = Object.keys(enFlat).sort();

  it("supports all 11 official competitive locales", () => {
    expect(SUPPORTED_LOCALES).toHaveLength(11);
    expect([...SUPPORTED_LOCALES]).toEqual([
      "en",
      "ja",
      "de",
      "es-ES",
      "es-419",
      "fr",
      "it",
      "ko",
      "zh-Hans",
      "zh-Hant",
      "pt-BR",
    ]);
  });

  for (const locale of SUPPORTED_LOCALES) {
    it(`maintains 100% key parity and non-empty values for locale "${locale}"`, () => {
      const flat = flattenKeys(loadMessages(locale));
      const keys = Object.keys(flat).sort();

      expect(keys).toEqual(enKeys);

      for (const key of keys) {
        expect(flat[key].trim().length, `Empty value for ${locale}:${key}`).toBeGreaterThan(0);
      }
    });
  }
});

describe("QA-I18N-02: pt-BR Portuguese UI Chrome + Official English VGC Entities", () => {
  const enMessages = loadMessages("en");
  const ptBrMessages = loadMessages("pt-BR");

  it("renders pt-BR UI chrome in natural Brazilian Portuguese", () => {
    const ptDashboard = ptBrMessages.dashboard as Record<string, string>;
    const enDashboard = enMessages.dashboard as Record<string, string>;
    const ptNav = ptBrMessages.nav as Record<string, string>;
    const ptAuth = ptBrMessages.auth as Record<string, string>;

    expect(ptDashboard.title).not.toBe(enDashboard.title);
    expect(ptDashboard.title).toContain("Arena");
    expect(ptNav.overview).toBe("Visão Geral");
    expect(ptNav.standings).toBe("Classificação");
    expect(ptNav.governance).toBe("Governança");
    expect(ptAuth.googleCta).toBe("Continuar com Google");
  });

  it("preserves exact official English VGC names for all entity keys in pt-BR", () => {
    const enEntities = enMessages.entities as Record<string, string>;
    const ptEntities = ptBrMessages.entities as Record<string, string>;

    expect(ptEntities).toEqual(enEntities);
  });

  it("resolves competitive species, moves, abilities, and items in English for pt-BR while localizing ja/de/fr", () => {
    const incineroar = {
      slug: "incineroar",
      name_en: "Incineroar",
      localized_names: {
        ja: "ガオガエン",
        de: "Fuegro",
        fr: "Félinferno",
        "pt-BR": "ShouldNeverBeUsedInPtBr",
      },
    };

    const fakeOut = {
      slug: "fake-out",
      name_en: "Fake Out",
      localized_names: {
        ja: "ねこだまし",
        de: "Mogelhieb",
        fr: "Bluff",
        "pt-BR": "Surpresa",
      },
    };

    expect(resolveCompetitiveEntityName(incineroar, "pt-BR")).toBe("Incineroar");
    expect(resolveCompetitiveEntityName(fakeOut, "pt-BR")).toBe("Fake Out");
    expect(resolveCompetitiveEntityName(incineroar, "ja")).toBe("ガオガエン");
    expect(resolveCompetitiveEntityName(incineroar, "de")).toBe("Fuegro");
    expect(resolveCompetitiveEntityName(fakeOut, "fr")).toBe("Bluff");
  });
});

describe("QA-UI-02: WCAG AA (4.5:1) Clamping for Custom --league-accent", () => {
  const testHexes = [
    "#000000",
    "#111111",
    "#FFFFFF",
    "#F8FAFC",
    "#FFFF00",
    "#00FF00",
    "#D92D3A",
    "#2563EB",
    "#E5A93B",
    "#7C3AED",
    "invalid-color",
  ];

  for (const hex of testHexes) {
    it(`clamps "${hex}" to >= 4.5:1 contrast against both Broadcast Dark (#0B0D12) and Light (#FFFFFF)`, () => {
      const darkClamped = clampLeagueAccent(hex, "dark");
      const lightClamped = clampLeagueAccent(hex, "light");
      const pair = resolveLeagueAccentPair(hex);

      const darkRatio = getContrastRatio(darkClamped, BROADCAST_DARK_CANVAS);
      const lightRatio = getContrastRatio(lightClamped, BROADCAST_LIGHT_SURFACE);

      expect(darkRatio).toBeGreaterThanOrEqual(WCAG_AA_MIN_CONTRAST);
      expect(lightRatio).toBeGreaterThanOrEqual(WCAG_AA_MIN_CONTRAST);
      expect(pair.darkContrast).toBeGreaterThanOrEqual(WCAG_AA_MIN_CONTRAST);
      expect(pair.lightContrast).toBeGreaterThanOrEqual(WCAG_AA_MIN_CONTRAST);
    });
  }
});
