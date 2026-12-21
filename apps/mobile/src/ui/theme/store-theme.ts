/**
 * The store's accent from `GET /store/storefront` -> `theme`. The server's theme engine has
 * already computed accessible values for light and dark (4.5:1 for the label on the accent); the
 * app only converts those strings for React Native and never derives colours of its own. A
 * missing or unreadable value keeps the platform token.
 */
import type { ThemeTokens } from '../../api/types';
import { toRnColor } from './color';
import type { ColorTokens } from './tokens';

export type Scheme = 'light' | 'dark';

export function storeAccent(
  theme: ThemeTokens | null | undefined,
  scheme: Scheme,
): Partial<ColorTokens> {
  if (!theme) return {};
  const set = scheme === 'dark' ? theme.dark : theme.light;
  const out: Partial<ColorTokens> = {};
  const pairs: [keyof ColorTokens, string | undefined][] = [
    ['accent', set?.accent],
    ['accentHover', set?.accentHover],
    ['accentSubtle', set?.accentSubtle],
    ['onAccent', set?.onAccent],
    ['brand', theme.brand],
    ['onBrand', theme.onBrand],
  ];
  for (const [name, value] of pairs) {
    const color = toRnColor(value);
    if (color) out[name] = color;
  }
  // The label must come with its accent: a half-applied pair could fail contrast.
  if (!out.accent || !out.onAccent) {
    delete out.accent;
    delete out.onAccent;
    delete out.accentHover;
  }
  if (!out.brand || !out.onBrand) {
    delete out.brand;
    delete out.onBrand;
  }
  return out;
}
