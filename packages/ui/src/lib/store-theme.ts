/**
 * Store theme engine (tokens.md, "Merchant brand colour"). Runs on the server
 * during the storefront render: the merchant's one brand colour becomes an
 * accent family that passes WCAG AA in light and dark, and the result is
 * emitted as CSS custom properties. Only the accent family changes per store.
 */
import { contrastRatio, formatOklch, type Oklch } from './contrast.js';

/** Proposed chroma limit so buttons never read as neon. */
export const MAX_CHROMA = 0.16;
const WHITE: Oklch = { l: 1, c: 0, h: 0 };
/** Near-black label used on the dark-theme accent (same as dark on-accent). */
const NEAR_BLACK: Oklch = { l: 0.17, c: 0.01, h: 250 };
const AA = 4.5;

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Parses #rgb or #rrggbb to OKLCH. Returns null for anything else. */
export function hexToOklch(input: string): Oklch | null {
  const match = HEX_RE.exec(input.trim());
  if (!match?.[1]) return null;
  let hex = match[1];
  if (hex.length === 3) hex = [...hex].map((ch) => ch + ch).join('');
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const r = channel(0);
  const g = channel(2);
  const b = channel(4);
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363288807 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const c = Math.sqrt(A * A + B * B);
  const h = c < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h };
}

export interface AccentFamily {
  accent: Oklch;
  accentHover: Oklch;
  accentSubtle: Oklch;
  onAccent: Oklch;
}

export interface StoreAccent {
  light: AccentFamily;
  dark: AccentFamily;
  /** The original colour, for banners and the logo mark (never for text). */
  brand: Oklch;
  /** Label colour on the brand colour (white or near-black, whichever reads better). */
  onBrand: Oklch;
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/**
 * Derives the store's accent from its brand colour:
 * 1. keep the hue; 2. clamp chroma to MAX_CHROMA; 3. lower lightness until
 * white text reaches 4.5:1 (light theme); 4. raise lightness until near-black
 * text reaches 4.5:1 (dark theme). Hover is L - 0.05 in light, L + 0.05 in dark.
 */
export function deriveStoreAccent(brandHex: string): StoreAccent | null {
  const brand = hexToOklch(brandHex);
  if (!brand) return null;
  const c = Math.min(brand.c, MAX_CHROMA);
  const h = round(brand.h);

  let lightL = Math.min(round(brand.l), 0.7);
  while (lightL > 0.2 && contrastRatio(WHITE, { l: lightL, c, h }) < AA)
    lightL = round(lightL - 0.01);
  let darkL = Math.max(round(brand.l), 0.55);
  while (darkL < 0.95 && contrastRatio(NEAR_BLACK, { l: darkL, c, h }) < AA)
    darkL = round(darkL + 0.01);
  // The dark hover moves toward more contrast with the near-black label.
  const darkHover = Math.min(round(darkL + 0.05), 0.97);

  const onBrand =
    contrastRatio(WHITE, brand) >= contrastRatio(NEAR_BLACK, brand) ? WHITE : NEAR_BLACK;

  return {
    brand,
    onBrand,
    light: {
      accent: { l: lightL, c, h },
      accentHover: { l: round(Math.max(lightL - 0.05, 0.1)), c, h },
      accentSubtle: { l: 0.95, c: Math.min(c, 0.025), h },
      onAccent: WHITE,
    },
    dark: {
      accent: { l: darkL, c, h },
      accentHover: { l: darkHover, c, h },
      accentSubtle: { l: 0.28, c: Math.min(c, 0.045), h },
      onAccent: NEAR_BLACK,
    },
  };
}

function declarations(family: AccentFamily): string {
  return [
    `--accent:${formatOklch(family.accent)}`,
    `--accent-hover:${formatOklch(family.accentHover)}`,
    `--accent-subtle:${formatOklch(family.accentSubtle)}`,
    `--on-accent:${formatOklch(family.onAccent)}`,
  ].join(';');
}

/**
 * CSS for a storefront scoped to `selector`. Every value is produced by
 * formatOklch from numbers, so no merchant-supplied text reaches the CSS.
 * Returns '' when the brand colour is missing or invalid (platform accent stays).
 */
export function storeThemeCss(
  brandHex: string | null | undefined,
  selector = '[data-store-theme]',
): string {
  if (!brandHex) return '';
  const accent = deriveStoreAccent(brandHex);
  if (!accent) return '';
  const brand = `--brand:${formatOklch(accent.brand)};--on-brand:${formatOklch(accent.onBrand)}`;
  const light = declarations(accent.light);
  const dark = declarations(accent.dark);
  return [
    `${selector}{${brand};${light}}`,
    `[data-theme='dark'] ${selector}{${dark}}`,
    `@media (prefers-color-scheme: dark){:root:not([data-theme='light']) ${selector}{${dark}}}`,
  ].join('\n');
}

/** One theme's accent family as CSS `oklch()` strings, with the contrast of its label. */
export interface ThemeTokenSet {
  accent: string;
  accentHover: string;
  accentSubtle: string;
  onAccent: string;
  /** Contrast ratio of `onAccent` on `accent`, to two decimals; at least 4.5 by construction. */
  contrast: number;
  /** True when the accent differs from the merchant's colour (its lightness or chroma moved). */
  adjusted: boolean;
}

/** The computed theme the storefront endpoint publishes (the data form of `storeThemeCss`). */
export interface StoreThemeTokens {
  /** The merchant's own colour, for banners, borders and the logo mark; never for text. */
  brand: string;
  /** Label colour that reads best on `brand`. */
  onBrand: string;
  light: ThemeTokenSet;
  dark: ThemeTokenSet;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

function tokenSet(family: AccentFamily, brand: Oklch): ThemeTokenSet {
  const contrast = contrastRatio(family.onAccent, family.accent);
  return {
    accent: formatOklch(family.accent),
    accentHover: formatOklch(family.accentHover),
    accentSubtle: formatOklch(family.accentSubtle),
    onAccent: formatOklch(family.onAccent),
    contrast: Math.round(contrast * 100) / 100,
    adjusted: !near(family.accent.l, brand.l) || !near(family.accent.c, brand.c),
  };
}

/**
 * The store theme for a brand colour as plain data: the accent family for light and dark with the
 * measured contrast of each label, plus the original colour kept as the decorative brand colour.
 * Pure and deterministic. Returns null for anything that is not a hex colour.
 */
export function describeStoreTheme(brandHex: string): StoreThemeTokens | null {
  const accent = deriveStoreAccent(brandHex);
  if (!accent) return null;
  return {
    brand: formatOklch(accent.brand),
    onBrand: formatOklch(accent.onBrand),
    light: tokenSet(accent.light, accent.brand),
    dark: tokenSet(accent.dark, accent.brand),
  };
}
