/**
 * Design tokens for the shopper app: the web tokens (packages/ui/src/tokens.css,
 * docs/design/tokens.md) translated for React Native. Colour values are the web's OKLCH tokens
 * converted to sRGB (each one carries its source in a comment; tokens.test.ts checks them). Only
 * the accent family changes per store, at runtime, from `GET /store/storefront` -> `theme`.
 */
import { Platform } from 'react-native';

export interface ColorTokens {
  bg: string;
  surface: string;
  surfaceSunken: string;
  surfaceRaised: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  /** Pressed fill of primary buttons. */
  accentHover: string;
  accentSubtle: string;
  onAccent: string;
  /** The merchant's own colour, for banners and the logo mark; never for text. */
  brand: string;
  onBrand: string;
  success: string;
  successSubtle: string;
  warning: string;
  warningSubtle: string;
  danger: string;
  dangerHover: string;
  dangerSubtle: string;
  onDanger: string;
  info: string;
  infoSubtle: string;
  neutralSubtle: string;
  overlay: string;
  skeleton: string;
  skeletonHighlight: string;
}

export const lightColors: ColorTokens = {
  bg: '#fbfaf8', // oklch(0.985 0.003 80)
  surface: '#ffffff', // oklch(1 0 0)
  surfaceSunken: '#f5f3f0', // oklch(0.965 0.004 80)
  surfaceRaised: '#ffffff', // oklch(1 0 0)
  border: '#e0deda', // oklch(0.9 0.005 80)
  borderStrong: '#c6c4c0', // oklch(0.82 0.006 80)
  textPrimary: '#171b1f', // oklch(0.22 0.01 250)
  textSecondary: '#51565b', // oklch(0.45 0.01 250)
  textMuted: '#6a6f74', // oklch(0.54 0.01 250)
  accent: '#007283', // oklch(0.5 0.1 210)
  accentHover: '#006374', // oklch(0.45 0.1 210)
  accentSubtle: '#dcf4f8', // oklch(0.95 0.025 210)
  onAccent: '#ffffff', // oklch(1 0 0)
  brand: '#007283', // follows the accent outside a store theme
  onBrand: '#ffffff',
  success: '#287c42', // oklch(0.52 0.12 150)
  successSubtle: '#dff6e2', // oklch(0.95 0.035 150)
  warning: '#9a5b00', // oklch(0.53 0.13 70)
  warningSubtle: '#ffeccd', // oklch(0.95 0.045 80)
  danger: '#ba3630', // oklch(0.53 0.17 27)
  dangerHover: '#a92321', // oklch(0.48 0.17 27)
  dangerSubtle: '#ffe7e4', // oklch(0.95 0.03 27)
  onDanger: '#ffffff', // oklch(1 0 0)
  info: '#316ca5', // oklch(0.52 0.11 250)
  infoSubtle: '#e2f0ff', // oklch(0.95 0.025 250)
  neutralSubtle: '#eceff1', // oklch(0.95 0.004 250)
  overlay: 'rgba(23, 27, 31, 0.4)', // oklch(0.22 0.01 250 / 0.4)
  skeleton: '#f5f3f0', // oklch(0.965 0.004 80)
  skeletonHighlight: '#ffffff',
};

export const darkColors: ColorTokens = {
  bg: '#0d1012', // oklch(0.17 0.006 250)
  surface: '#16191b', // oklch(0.21 0.006 250)
  surfaceSunken: '#090b0e', // oklch(0.15 0.006 250)
  surfaceRaised: '#1f2225', // oklch(0.25 0.007 250)
  border: '#2b2e32', // oklch(0.3 0.008 250)
  borderStrong: '#44484d', // oklch(0.4 0.01 250)
  textPrimary: '#f0f2f4', // oklch(0.96 0.004 250)
  textSecondary: '#aaaeb3', // oklch(0.75 0.008 250)
  textMuted: '#83878b', // oklch(0.62 0.008 250)
  accent: '#39b7cb', // oklch(0.72 0.11 210)
  accentHover: '#4dc7db', // oklch(0.77 0.11 210)
  accentSubtle: '#0c2e34', // oklch(0.28 0.04 210)
  onAccent: '#0c1014', // oklch(0.17 0.01 250)
  brand: '#39b7cb',
  onBrand: '#0c1014',
  success: '#62c37a', // oklch(0.74 0.14 150)
  successSubtle: '#1a2e1e', // oklch(0.28 0.04 150)
  warning: '#e9b452', // oklch(0.8 0.13 80)
  warningSubtle: '#332710', // oklch(0.28 0.04 80)
  danger: '#f47b74', // oklch(0.72 0.15 25)
  dangerHover: '#ff8b83', // oklch(0.77 0.15 25)
  dangerSubtle: '#3e1e1c', // oklch(0.28 0.05 25)
  onDanger: '#0c1014', // oklch(0.17 0.01 250)
  info: '#73b0ee', // oklch(0.74 0.11 250)
  infoSubtle: '#192a3c', // oklch(0.28 0.04 250)
  neutralSubtle: '#222427', // oklch(0.26 0.006 250)
  overlay: 'rgba(2, 3, 5, 0.6)', // oklch(0.1 0.006 250 / 0.6)
  skeleton: '#1d2022', // oklch(0.24 0.006 250)
  skeletonHighlight: '#26292c',
};

/**
 * System faces: San Francisco on iOS, Roboto on Android. They carry true tabular figures
 * (`fontVariant: ['tabular-nums']`) and cost nothing to load on a slow connection. The web's
 * Inter can be added later with expo-font without changing any component.
 */
export const fontFamily = Platform.select({ ios: 'System', default: undefined });

export type FontWeight = '400' | '500' | '600';

export interface TypeStyle {
  fontSize: number;
  lineHeight: number;
  fontWeight: FontWeight;
  letterSpacing?: number;
}

/** Body text is 16; nothing is smaller than 12. Sizes of 24 and up are tightened by 1%. */
export const typography = {
  display: { fontSize: 32, lineHeight: 40, fontWeight: '600', letterSpacing: -0.32 },
  titleLg: { fontSize: 28, lineHeight: 34, fontWeight: '600', letterSpacing: -0.28 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  titleSm: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  bodyStrong: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  label: { fontSize: 16, lineHeight: 20, fontWeight: '500' },
  bodySm: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  labelSm: { fontSize: 14, lineHeight: 18, fontWeight: '500' },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
} satisfies Record<string, TypeStyle>;

export type TypographyVariant = keyof typeof typography;

/** 4 pt scale, as on the web. Use these steps only. */
export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
} as const;

export type SpacingStep = keyof typeof spacing;

/** 6 badges, 8 controls, 12 cards and sheets; pills only for badges and chips. */
export const radii = {
  none: 0,
  sm: 6,
  md: 8,
  lg: 12,
  full: 9999,
} as const;

export const iconSize = {
  sm: 16,
  md: 20,
  lg: 24,
  xl: 32,
} as const;

/** Minimum touch target 44 pt; primary buttons 48, sticky add-to-bag 52. */
export const touch = {
  min: 44,
  comfortable: 48,
  large: 52,
} as const;

/** Tab bar content height (without the bottom safe area). */
export const TAB_BAR_HEIGHT = 56;
export const HEADER_HEIGHT = 52;

/**
 * Durations in ms. Micro (press, toggles) 150, small (menus, toasts, chips) 220, sheets 300.
 * Exits are about 25 % faster. Under reduced motion, movement becomes a 100 ms fade.
 */
export const duration = {
  micro: 150,
  microExit: 110,
  small: 220,
  smallExit: 165,
  sheet: 300,
  sheetExit: 225,
  visual: 400,
  reduced: 100,
  spinnerDelay: 200,
  toast: 5000,
  toastWithAction: 8000,
} as const;

/** Cubic béziers as [x1, y1, x2, y2], for `Easing.bezier(...)`. */
export const easing = {
  out: [0.23, 1, 0.32, 1],
  in: [0.4, 0, 1, 1],
  inOut: [0.4, 0, 0.2, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;

/** Pressed scale for buttons and cards: subtle. */
export const pressScale = 0.97;

export interface Elevation {
  shadowColor: string;
  shadowOpacity: number;
  shadowRadius: number;
  shadowOffset: { width: number; height: number };
  elevation: number;
}

const NONE: Elevation = {
  shadowColor: '#000000',
  shadowOpacity: 0,
  shadowRadius: 0,
  shadowOffset: { width: 0, height: 0 },
  elevation: 0,
};

/**
 * Two shadows only, as on the web: `raised` (tab bar, popovers, toasts) and `overlay` (sheets).
 * In dark mode elevation is a lighter surface plus a border, so both are flat.
 */
export const elevation = {
  light: {
    none: NONE,
    raised: {
      shadowColor: '#171b1f',
      shadowOpacity: 0.08,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 4,
    },
    overlay: {
      shadowColor: '#171b1f',
      shadowOpacity: 0.14,
      shadowRadius: 24,
      shadowOffset: { width: 0, height: 12 },
      elevation: 12,
    },
  },
  dark: { none: NONE, raised: NONE, overlay: NONE },
} satisfies Record<'light' | 'dark', Record<'none' | 'raised' | 'overlay', Elevation>>;

export type ElevationLevel = keyof typeof elevation.light;
