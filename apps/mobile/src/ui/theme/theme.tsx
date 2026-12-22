/**
 * Theme: light or dark from the system, the store's accent from the storefront endpoint, and the
 * reduced-motion preference. Every component reads it through `useTheme()`.
 *
 * @example
 * const { colors, spacing, typography } = useTheme();
 * <View style={{ backgroundColor: colors.surface, padding: spacing[4] }} />
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { Easing } from 'react-native-reanimated';
import type { ThemeTokens } from '../../api/types';
import { useReducedMotionPreference } from './reduced-motion';
import { storeAccent, type Scheme } from './store-theme';
import {
  darkColors,
  duration,
  easing,
  elevation,
  iconSize,
  lightColors,
  pressScale,
  radii,
  spacing,
  touch,
  typography,
  type ColorTokens,
} from './tokens';

export interface Theme {
  scheme: Scheme;
  colors: ColorTokens;
  typography: typeof typography;
  spacing: typeof spacing;
  radii: typeof radii;
  iconSize: typeof iconSize;
  touch: typeof touch;
  elevation: (typeof elevation)['light'];
  motion: {
    /** True when the system asks for reduced motion: fade instead of move, no shimmer. */
    reduced: boolean;
    duration: typeof duration;
    /** Reanimated easing functions built from the bézier tokens. */
    easing: { out: EasingFn; in: EasingFn; inOut: EasingFn };
    pressScale: number;
  };
}

type EasingFn = ReturnType<typeof Easing.bezier>;

const easingFns = {
  out: Easing.bezier(...easing.out),
  in: Easing.bezier(...easing.in),
  inOut: Easing.bezier(...easing.inOut),
};

export function buildTheme(
  scheme: Scheme,
  storeTheme: ThemeTokens | null | undefined,
  reduced: boolean,
): Theme {
  const base = scheme === 'dark' ? darkColors : lightColors;
  return {
    scheme,
    colors: { ...base, ...storeAccent(storeTheme, scheme) },
    typography,
    spacing,
    radii,
    iconSize,
    touch,
    elevation: elevation[scheme],
    motion: { reduced, duration, easing: easingFns, pressScale: reduced ? 1 : pressScale },
  };
}

const ThemeContext = createContext<Theme>(buildTheme('light', null, false));

export interface ThemeProviderProps {
  /** `theme` from `GET /store/storefront`; null keeps the platform accent. */
  storeTheme?: ThemeTokens | null;
  /** Forces a scheme (tests, previews); by default the system's. */
  scheme?: Scheme;
  children: ReactNode;
}

export function ThemeProvider({ storeTheme, scheme: forced, children }: ThemeProviderProps) {
  const system = useColorScheme();
  const reduced = useReducedMotionPreference();
  const scheme: Scheme = forced ?? (system === 'dark' ? 'dark' : 'light');
  const theme = useMemo(
    () => buildTheme(scheme, storeTheme, reduced),
    [scheme, storeTheme, reduced],
  );
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
