// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrastRatio, oklchToSrgb, parseOklch } from './contrast.js';
import { parseTokens, type TokenSet } from './tokens.js';

const css = readFileSync(fileURLToPath(new URL('../tokens.css', import.meta.url)), 'utf8');
const tokens = parseTokens(css);

const AA_TEXT = 4.5;

/** [foreground, background, why] — every pair must reach 4.5:1 in both modes. */
const textPairs: Array<[string, string, string]> = [
  ['text-primary', 'bg', 'body text on the page'],
  ['text-primary', 'surface', 'body text in panels'],
  ['text-primary', 'surface-sunken', 'body text in the sidebar'],
  ['text-secondary', 'bg', 'labels on the page'],
  ['text-secondary', 'surface', 'labels in panels'],
  ['text-secondary', 'surface-sunken', 'sidebar navigation'],
  ['text-muted', 'surface', 'hints and placeholders in panels'],
  ['accent', 'bg', 'links on the page'],
  ['accent', 'surface', 'links in panels'],
  ['on-accent', 'accent', 'primary button label'],
  ['on-accent', 'accent-hover', 'primary button label on hover'],
  ['on-danger', 'danger', 'destructive button label'],
  ['text-primary', 'surface-raised', 'text in menus and dialogs'],
  ['text-primary', 'accent-subtle', 'selected navigation item'],
  ['success', 'success-subtle', 'success badge'],
  ['warning', 'warning-subtle', 'warning badge'],
  ['danger', 'danger-subtle', 'danger badge'],
  ['info', 'info-subtle', 'info badge'],
  ['accent', 'accent-subtle', 'accent badge'],
  ['text-secondary', 'neutral-subtle', 'neutral badge'],
  ['success', 'surface', 'positive change in a KPI'],
  ['danger', 'surface', 'negative change and field errors'],
  ['warning', 'surface', 'warning counts in panels'],
];

function ratio(set: TokenSet, fg: string, bg: string): number {
  const f = set[fg];
  const b = set[bg];
  if (!f || !b) throw new Error(`Missing token ${f ? bg : fg}`);
  return contrastRatio(f, b);
}

describe('oklch conversion', () => {
  it('maps white and black to the sRGB extremes', () => {
    expect(oklchToSrgb('oklch(1 0 0)')).toEqual([255, 255, 255]);
    expect(oklchToSrgb('oklch(0 0 0)')).toEqual([0, 0, 0]);
    expect(contrastRatio('oklch(1 0 0)', 'oklch(0 0 0)')).toBeCloseTo(21, 5);
  });

  it('matches a known color (CSS Color 4 example: oklch(0.628 0.2577 29.23) is #ff0000)', () => {
    expect(oklchToSrgb('oklch(0.628 0.2577 29.23)')).toEqual([255, 0, 0]);
  });

  it('parses percentages and alpha', () => {
    expect(parseOklch('oklch(50% 0.1 210 / 0.5)')).toEqual({ l: 0.5, c: 0.1, h: 210 });
  });
});

describe('tokens.css', () => {
  it('repeats the same dark values under prefers-color-scheme: dark', () => {
    expect(tokens.systemDark).toEqual(tokens.dark);
  });

  it('defines every light color token in dark mode too', () => {
    const lightColors = Object.keys(tokens.light).filter((k) =>
      tokens.light[k]?.startsWith('oklch('),
    );
    for (const name of lightColors) expect(tokens.dark, name).toHaveProperty(name);
  });

  it('starts from the section 10 accent and near-white/near-black button labels', () => {
    expect(tokens.light.accent).toBe('oklch(0.5 0.1 210)');
    expect(tokens.dark.accent).toBe('oklch(0.72 0.11 210)');
    expect(contrastRatio(tokens.light['on-accent']!, 'oklch(1 0 0)')).toBeLessThan(1.05);
    expect(contrastRatio(tokens.dark['on-accent']!, 'oklch(0 0 0)')).toBeLessThan(1.5);
  });
});

describe.each([
  ['light', tokens.light],
  ['dark', tokens.dark],
] as const)('WCAG AA text contrast, %s mode', (_mode, set) => {
  it.each(textPairs)('%s on %s (%s) reaches 4.5:1', (fg, bg) => {
    expect(ratio(set, fg, bg)).toBeGreaterThanOrEqual(AA_TEXT);
  });
});
