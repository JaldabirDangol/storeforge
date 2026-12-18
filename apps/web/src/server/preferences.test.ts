// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseTheme, readCookie } from './preferences';

describe('preferences', () => {
  it('reads one cookie out of a header', () => {
    expect(readCookie('a=1; sf_theme=dark; b=2', 'sf_theme')).toBe('dark');
    expect(readCookie('a=1', 'sf_theme')).toBeUndefined();
  });

  it('falls back to the system theme for anything unknown', () => {
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('purple')).toBe('system');
    expect(parseTheme(undefined)).toBe('system');
  });
});
