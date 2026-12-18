/**
 * OKLCH -> sRGB -> WCAG 2 contrast ratio.
 *
 * Used by the token contrast check (contrast.test.ts) and later by the theme
 * engine that turns a merchant's brand color into an accessible accent.
 * Formulas: OKLab by Björn Ottosson; relative luminance and contrast ratio
 * from WCAG 2.2.
 */

export interface Oklch {
  /** Lightness, 0 to 1. */
  l: number;
  /** Chroma, 0 to about 0.4. */
  c: number;
  /** Hue in degrees. */
  h: number;
}

/** Linear-light sRGB, each channel nominally 0 to 1. */
export interface LinearRgb {
  r: number;
  g: number;
  b: number;
}

const OKLCH_RE =
  /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*[\d.]+%?\s*)?\)$/i;

/** Parses `oklch(L C H)` (L as 0-1 or a percentage; alpha is ignored). */
export function parseOklch(input: string): Oklch {
  const match = OKLCH_RE.exec(input.trim());
  if (!match) throw new SyntaxError(`Not an oklch() color: ${input}`);
  const [, l, percent, c, h] = match;
  const lightness = Number(l) / (percent ? 100 : 1);
  return { l: lightness, c: Number(c), h: Number(h) };
}

/** OKLCH to linear sRGB (may fall outside 0-1 when out of gamut). */
export function oklchToLinearRgb({ l, c, h }: Oklch): LinearRgb {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l_ ** 3;
  const m3 = m_ ** 3;
  const s3 = s_ ** 3;

  return {
    r: 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    g: -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    b: -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  };
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Gamma-encodes one linear channel to an sRGB value 0-1. */
function encode(x: number): number {
  const v = clamp01(x);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

/** OKLCH to gamma-encoded sRGB in 0-255, clipped to the gamut. */
export function oklchToSrgb(color: Oklch | string): [number, number, number] {
  const oklch = typeof color === 'string' ? parseOklch(color) : color;
  const { r, g, b } = oklchToLinearRgb(oklch);
  return [encode(r), encode(g), encode(b)].map((v) => Math.round(v * 255)) as [
    number,
    number,
    number,
  ];
}

/** WCAG relative luminance of an OKLCH color, after clipping to sRGB. */
export function relativeLuminance(color: Oklch | string): number {
  // Round-trip through 8-bit sRGB so the result matches what browsers paint
  // and what other WCAG checkers report for the same color.
  const [r8, g8, b8] = oklchToSrgb(color);
  const decode = (c8: number): number => {
    const c = c8 / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * decode(r8) + 0.7152 * decode(g8) + 0.0722 * decode(b8);
}

/** WCAG 2 contrast ratio between two colors, 1 to 21. */
export function contrastRatio(foreground: Oklch | string, background: Oklch | string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/** Formats an OKLCH value back to CSS, rounded for readability. */
export function formatOklch({ l, c, h }: Oklch): string {
  const round = (x: number, d: number): number => Number(x.toFixed(d));
  return `oklch(${round(l, 3)} ${round(c, 3)} ${round(h, 1)})`;
}
