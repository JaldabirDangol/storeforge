// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast.js';
import {
  MAX_CHROMA,
  deriveStoreAccent,
  describeStoreTheme,
  hexToOklch,
  storeThemeCss,
} from './store-theme.js';

describe('hexToOklch', () => {
  it('converts sRGB hex to OKLCH', () => {
    const white = hexToOklch('#fff');
    expect(white?.l).toBeCloseTo(1, 3);
    expect(white?.c).toBeCloseTo(0, 3);
    const red = hexToOklch('#ff0000');
    expect(red?.l).toBeCloseTo(0.628, 2);
    expect(red?.c).toBeCloseTo(0.258, 2);
    expect(red?.h).toBeCloseTo(29.2, 0);
  });

  it('rejects anything that is not a hex colour', () => {
    expect(hexToOklch('red')).toBeNull();
    expect(hexToOklch('#12345')).toBeNull();
    expect(hexToOklch('};body{display:none')).toBeNull();
  });
});

describe('deriveStoreAccent', () => {
  const brands = ['#7a2e1f', '#ffd400', '#00ff66', '#1d4ed8', '#000000', '#ffffff', '#c2185b'];

  it.each(brands)('gives %s an accent that passes 4.5:1 in both themes', (hex) => {
    const accent = deriveStoreAccent(hex);
    expect(accent).not.toBeNull();
    if (!accent) return;
    for (const family of [accent.light, accent.dark]) {
      expect(contrastRatio(family.onAccent, family.accent)).toBeGreaterThanOrEqual(4.5);
      expect(family.accent.c).toBeLessThanOrEqual(MAX_CHROMA);
    }
  });

  it('keeps the brand hue and makes hover darker in light, lighter in dark', () => {
    const accent = deriveStoreAccent('#7a2e1f');
    const hue = hexToOklch('#7a2e1f')?.h ?? 0;
    expect(accent?.light.accent.h).toBeCloseTo(hue, 0);
    expect(accent?.light.accentHover.l).toBeLessThan(accent?.light.accent.l ?? 0);
    expect(accent?.dark.accentHover.l).toBeGreaterThan(accent?.dark.accent.l ?? 1);
  });
});

describe('storeThemeCss', () => {
  it('emits only computed oklch values for light, dark and system dark', () => {
    const css = storeThemeCss('#7a2e1f');
    expect(css).toMatch(/^\[data-store-theme\]\{--brand:oklch\(/);
    expect(css).toContain("[data-theme='dark'] [data-store-theme]{--accent:oklch(");
    expect(css).toContain('@media (prefers-color-scheme: dark)');
    expect(css).not.toMatch(/#7a2e1f/);
  });

  it('returns nothing for a missing or invalid colour', () => {
    expect(storeThemeCss(null)).toBe('');
    expect(storeThemeCss('</style><script>')).toBe('');
  });
});

describe('describeStoreTheme', () => {
  it.each(['#7a2e1f', '#ffd400', '#00ff66', '#000000', '#ffffff', '#1d4ed8'])(
    'publishes a passing label contrast for both themes of %s',
    (hex) => {
      const theme = describeStoreTheme(hex);
      expect(theme).not.toBeNull();
      for (const set of [theme?.light, theme?.dark]) {
        expect(set?.contrast).toBeGreaterThanOrEqual(4.5);
        expect(set?.accent).toMatch(/^oklch\(/);
      }
    },
  );

  it('marks the accent as adjusted when the brand colour could not be used as it is', () => {
    expect(describeStoreTheme('#ffd400')?.light.adjusted).toBe(true);
    expect(describeStoreTheme('#ffd400')?.brand).toMatch(/^oklch\(/);
  });

  it('is deterministic, carries only oklch strings and rejects non-hex input', () => {
    expect(describeStoreTheme('#7a2e1f')).toEqual(describeStoreTheme('#7A2E1F'));
    expect(JSON.stringify(describeStoreTheme('#7a2e1f'))).not.toMatch(/#|<|;/);
    expect(describeStoreTheme('};x{')).toBeNull();
  });
});
