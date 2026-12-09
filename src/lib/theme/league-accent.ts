/**
 * WCAG AA (4.5:1) Contrast Clamping Helper for Custom League White-Label Accents.
 *
 * Per Arena Broadcast UI standards (.agents/rules/02-arena-broadcast-ui.md):
 * - Broadcast Dark primary canvas: #0B0D12
 * - Broadcast Light primary surface: #FFFFFF
 * - `--league-accent` MUST meet >= 4.5:1 contrast against the active theme surface
 *   and is restricted exclusively to:
 *   1. Header Banner bottom border stripe (3px height)
 *   2. Left-Rail navigation active indicator bar
 *   3. Playoff bracket connector lines
 */

export const BROADCAST_DARK_CANVAS = "#0B0D12" as const;
export const BROADCAST_LIGHT_SURFACE = "#FFFFFF" as const;
export const DEFAULT_LEAGUE_ACCENT = "#D92D3A" as const;
export const WCAG_AA_MIN_CONTRAST = 4.5 as const;

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface HslColor {
  h: number;
  s: number;
  l: number;
}

export interface LeagueAccentPair {
  dark: string;
  light: string;
  darkContrast: number;
  lightContrast: number;
}

const HEX_PATTERN = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHex(input: string): string {
  const trimmed = input.trim();
  const match = HEX_PATTERN.exec(trimmed);
  if (!match) {
    return DEFAULT_LEAGUE_ACCENT;
  }
  const raw = match[1];
  const expanded =
    raw.length === 3
      ? raw
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : raw;
  return `#${expanded.toUpperCase()}`;
}

export function hexToRgb(hex: string): RgbColor {
  const normalized = normalizeHex(hex).slice(1);
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const clampByte = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)));
  const toHex = (value: number) =>
    clampByte(value).toString(16).padStart(2, "0").toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) {
    return { h: 0, s: 0, l };
  }

  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / delta + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / delta + 2;
  } else {
    h = (rn - gn) / delta + 4;
  }
  return { h: h / 6, s, l };
}

function hslToRgb({ h, s, l }: HslColor): RgbColor {
  if (s === 0) {
    const gray = Math.round(l * 255);
    return { r: gray, g: gray, b: gray };
  }

  const hue2rgb = (p: number, q: number, tInput: number) => {
    let t = tInput;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, h) * 255),
    b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  };
}

/**
 * WCAG 2.1 relative luminance calculation.
 */
export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linearize = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.03928
      ? srgb / 12.92
      : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)
  );
}

/**
 * WCAG 2.1 contrast ratio between two hex colors (range 1.0 to 21.0).
 */
export function getContrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = getRelativeLuminance(foregroundHex);
  const l2 = getRelativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Clamps a hex color while preserving hue and saturation so that it achieves
 * at least `minContrast` (default 4.5:1 WCAG AA) against the target theme surface.
 */
export function clampLeagueAccent(
  hexColor: string,
  mode: "dark" | "light",
  minContrast: number = WCAG_AA_MIN_CONTRAST
): string {
  const normalized = normalizeHex(hexColor);
  const background =
    mode === "dark" ? BROADCAST_DARK_CANVAS : BROADCAST_LIGHT_SURFACE;

  if (getContrastRatio(normalized, background) >= minContrast) {
    return normalized;
  }

  const hsl = rgbToHsl(hexToRgb(normalized));
  const needsLighter = mode === "dark";

  // Binary search lightness toward white (for dark mode) or black (for light mode)
  let low = needsLighter ? hsl.l : 0;
  let high = needsLighter ? 1 : hsl.l;
  let bestHex = needsLighter ? "#FFFFFF" : "#000000";

  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    const candidate = rgbToHex(hslToRgb({ h: hsl.h, s: hsl.s, l: mid }));
    const ratio = getContrastRatio(candidate, background);

    if (ratio >= minContrast) {
      bestHex = candidate;
      if (needsLighter) {
        high = mid; // stay as close to original lightness as possible
      } else {
        low = mid;
      }
    } else if (needsLighter) {
      low = mid;
    } else {
      high = mid;
    }
  }

  return bestHex;
}

/**
 * Resolves a WCAG AA compliant pair of `--league-accent` values for both
 * Broadcast Dark (#0B0D12) and Broadcast Light (#FFFFFF) themes.
 */
export function resolveLeagueAccentPair(hexColor: string): LeagueAccentPair {
  const dark = clampLeagueAccent(hexColor, "dark", WCAG_AA_MIN_CONTRAST);
  const light = clampLeagueAccent(hexColor, "light", WCAG_AA_MIN_CONTRAST);
  return {
    dark,
    light,
    darkContrast: getContrastRatio(dark, BROADCAST_DARK_CANVAS),
    lightContrast: getContrastRatio(light, BROADCAST_LIGHT_SURFACE),
  };
}
