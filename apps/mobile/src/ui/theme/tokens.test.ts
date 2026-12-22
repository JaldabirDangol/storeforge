// Node's fs, without adding Node types to a React Native project.
const fs = jest.requireActual<{ readFileSync(path: string, encoding: 'utf8'): string }>('fs');
import { parseOklch, toRnColor } from './color';
import { storeAccent } from './store-theme';
import { darkColors, lightColors, typography, type ColorTokens } from './tokens';

/** The web token each app token mirrors (packages/ui/src/tokens.css). */
const SOURCE: Partial<Record<keyof ColorTokens, string>> = {
  bg: 'bg',
  surface: 'surface',
  surfaceSunken: 'surface-sunken',
  surfaceRaised: 'surface-raised',
  border: 'border',
  borderStrong: 'border-strong',
  textPrimary: 'text-primary',
  textSecondary: 'text-secondary',
  textMuted: 'text-muted',
  accent: 'accent',
  accentHover: 'accent-hover',
  accentSubtle: 'accent-subtle',
  onAccent: 'on-accent',
  success: 'success',
  successSubtle: 'success-subtle',
  warning: 'warning',
  warningSubtle: 'warning-subtle',
  danger: 'danger',
  dangerHover: 'danger-hover',
  dangerSubtle: 'danger-subtle',
  onDanger: 'on-danger',
  info: 'info',
  infoSubtle: 'info-subtle',
  neutralSubtle: 'neutral-subtle',
  overlay: 'overlay',
  skeleton: 'skeleton',
};

function webTokens(): { light: Record<string, string>; dark: Record<string, string> } {
  const here = expect.getState().testPath ?? '';
  const repo = here.slice(0, here.lastIndexOf('/apps/mobile/'));
  const css = fs
    .readFileSync(`${repo}/packages/ui/src/tokens.css`, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const block = (selector: string) => {
    const open = css.indexOf('{', css.indexOf(selector));
    const out: Record<string, string> = {};
    for (const m of css
      .slice(open + 1, css.indexOf('}', open))
      .matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
      out[m[1]!] = m[2]!.trim().replace(/\s+/g, ' ');
    }
    return out;
  };
  return { light: block(':root {'), dark: block("[data-theme='dark'] {") };
}

describe('colour tokens', () => {
  const web = webTokens();
  it.each(Object.entries(SOURCE))('%s matches the web token in light and dark', (name, css) => {
    expect(lightColors[name as keyof ColorTokens]).toBe(toRnColor(web.light[css!]));
    expect(darkColors[name as keyof ColorTokens]).toBe(
      toRnColor(web.dark[css!] ?? web.light[css!]),
    );
  });

  it('keeps body text at 16 and nothing below 12', () => {
    expect(typography.body.fontSize).toBe(16);
    for (const style of Object.values(typography))
      expect(style.fontSize).toBeGreaterThanOrEqual(12);
  });
});

describe('colour parsing', () => {
  it('parses oklch with and without alpha', () => {
    expect(parseOklch('oklch(0.5 0.1 210)')).toEqual({ l: 0.5, c: 0.1, h: 210, alpha: 1 });
    expect(parseOklch('oklch(50% 0.1 210deg / 0.4)')).toEqual({
      l: 0.5,
      c: 0.1,
      h: 210,
      alpha: 0.4,
    });
    expect(toRnColor('oklch(1 0 0)')).toBe('#ffffff');
    expect(toRnColor('oklch(0 0 0)')).toBe('#000000');
    expect(toRnColor('#ABCDEF')).toBe('#abcdef');
    expect(toRnColor('red; background: url(x)')).toBeNull();
  });
});

describe('storeAccent', () => {
  const theme = {
    brand: 'oklch(0.7 0.2 30)',
    onBrand: 'oklch(0.17 0.01 250)',
    light: {
      accent: 'oklch(0.5 0.16 30)',
      accentHover: 'oklch(0.45 0.16 30)',
      accentSubtle: 'oklch(0.95 0.025 30)',
      onAccent: 'oklch(1 0 0)',
      contrast: 5.1,
      adjusted: true,
    },
    dark: {
      accent: 'oklch(0.72 0.16 30)',
      accentHover: 'oklch(0.77 0.16 30)',
      accentSubtle: 'oklch(0.28 0.045 30)',
      onAccent: 'oklch(0.17 0.01 250)',
      contrast: 6.2,
      adjusted: true,
    },
  };

  it('applies the API accent for the scheme', () => {
    const light = storeAccent(theme, 'light');
    expect(light.accent).toBe(toRnColor(theme.light.accent));
    expect(light.onAccent).toBe('#ffffff');
    expect(storeAccent(theme, 'dark').accent).toBe(toRnColor(theme.dark.accent));
  });

  it('keeps the platform accent when there is no theme or an unreadable pair', () => {
    expect(storeAccent(null, 'light')).toEqual({});
    const broken = { ...theme, light: { ...theme.light, onAccent: 'nope' } };
    expect(storeAccent(broken, 'light').accent).toBeUndefined();
  });
});
