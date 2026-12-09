import type { AppLocale } from "./routing";

export interface LocalizableCompetitiveEntity {
  slug: string;
  name_en: string;
  localized_names?: Partial<Record<AppLocale, string>>;
}

/**
 * Resolves a competitive Pokémon entity name (species, move, ability, held item)
 * according to PDLM localization rules (.agents/rules/03-pdlm-engines-and-i18n.md):
 *
 * - `pt-BR` Rule: All UI chrome renders in natural Brazilian Portuguese, while
 *   Pokémon species, moves, abilities, and held items ALWAYS resolve to their
 *   official English VGC names (`name_en`).
 * - `en`: Resolves `name_en`.
 * - All other official competitive locales: Uses `localized_names[locale]` when
 *   present, falling back to `name_en`.
 */
export function resolveCompetitiveEntityName(
  entity: LocalizableCompetitiveEntity,
  locale: AppLocale
): string {
  if (locale === "en" || locale === "pt-BR") {
    return entity.name_en;
  }
  const localized = entity.localized_names?.[locale];
  if (typeof localized === "string" && localized.trim().length > 0) {
    return localized;
  }
  return entity.name_en;
}
