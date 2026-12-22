/**
 * Colour parsing for React Native, which has no `oklch()`.
 *
 * The API publishes the store's accent tokens as CSS `oklch(L C H)` strings (computed on the
 * server by the theme engine, `describeStoreTheme`). The app does no colour maths of its own: it
 * only turns those exact values into the `#rrggbb` / `rgba()` strings React Native can draw. The
 * conversion is the standard OKLab -> linear sRGB -> sRGB one, with out-of-gamut channels clipped.
 */

const OKLCH_RE =
  /^oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+%?)\s*)?\)$/i;
const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export interface Oklch {
  l: number;
  c: number;
  h: number;
  alpha: number;
}

function number(value: string, percentScale: number): number {
  return value.endsWith('%') ? (parseFloat(value) / 100) * percentScale : parseFloat(value);
}

/** Parses `oklch(L C H)` or `oklch(L C H / A)`. Returns null for anything else. */
export function parseOklch(input: string): Oklch | null {
  const match = OKLCH_RE.exec(input.trim());
  if (!match) return null;
  const [, l, c, h, a] = match;
  if (l === undefined || c === undefined || h === undefined) return null;
  const parsed = {
    l: number(l, 1),
    c: parseFloat(c),
    h: parseFloat(h),
    alpha: a === undefined ? 1 : number(a, 1),
  };
  if (Object.values(parsed).some((v) => !Number.isFinite(v))) return null;
  return parsed;
}

function toSrgbChannel(linear: number): number {
  const v = linear <= 0.0031308 ? 12.92 * linear : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
}

function hex2(n: number): string {
  return n.toString(16).padStart(2, '0');
}

/** `oklch()` to `#rrggbb`, or `rgba(r, g, b, a)` when it has an alpha below 1. */
export function oklchToRn({ l, c, h, alpha }: Oklch): string {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr);
  const b = c * Math.sin(hr);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const L = l_ ** 3;
  const M = m_ ** 3;
  const S = s_ ** 3;
  const r = toSrgbChannel(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S);
  const g = toSrgbChannel(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S);
  const bl = toSrgbChannel(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S);
  if (alpha < 1) return `rgba(${r}, ${g}, ${bl}, ${Math.round(alpha * 1000) / 1000})`;
  return `#${hex2(r)}${hex2(g)}${hex2(bl)}`;
}

/**
 * A colour string from the API in a form React Native draws: `oklch()` is converted, `#hex` is
 * kept; anything else is null so the caller falls back to the default token.
 */
export function toRnColor(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (HEX_RE.test(trimmed)) return trimmed.toLowerCase();
  const parsed = parseOklch(trimmed);
  return parsed ? oklchToRn(parsed) : null;
}
