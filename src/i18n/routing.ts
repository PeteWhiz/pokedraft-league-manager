import { defineRouting } from "next-intl/routing";

export const SUPPORTED_LOCALES = [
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
] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const LOCALE_LABELS: Record<AppLocale, string> = {
  en: "English",
  ja: "日本語",
  de: "Deutsch",
  "es-ES": "Español (ES)",
  "es-419": "Español (LATAM)",
  fr: "Français",
  it: "Italiano",
  ko: "한국어",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  "pt-BR": "Português (BR)",
};

export const routing = defineRouting({
  locales: SUPPORTED_LOCALES,
  defaultLocale: "en",
  localePrefix: "always",
});

export function isSupportedLocale(value: string): value is AppLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}
