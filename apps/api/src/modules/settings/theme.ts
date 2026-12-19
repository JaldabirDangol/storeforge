import {
  HEADING_FONT_STACKS,
  type HeadingFont,
  type StoreTheme,
  type ThemeTokens,
} from '@storeforge/contracts';
import { describeStoreTheme } from '@storeforge/ui/store-theme';
import { adminLogoPath, parseLogoRef, storeLogoPath } from './logo-store.js';

/** The computed accent tokens for a brand colour; null without one (the platform accent stays). */
export function themeTokens(brandColor: string | null): ThemeTokens | null {
  return brandColor ? describeStoreTheme(brandColor) : null;
}

/**
 * The URL a logo reference points at on the store host. An uploaded logo (`media/...`) has its own
 * public route; https URLs and store paths pass through (the contract validated them on the way
 * in). Any other `media/` value has no file, so no logo.
 */
export function resolveLogoUrl(logoRef: string | null): string | null {
  if (!logoRef) return null;
  if (!logoRef.startsWith('media/')) return logoRef;
  const asset = parseLogoRef(logoRef);
  return asset ? storeLogoPath(asset) : null;
}

/** The same for the dashboard, which has its own host and needs the session to read an upload. */
function dashboardLogoUrl(logoRef: string | null): string | null {
  const asset = parseLogoRef(logoRef);
  if (asset) return adminLogoPath(asset);
  return resolveLogoUrl(logoRef);
}

/** CSS `font-family` of a heading face, for the storefront renderer. */
export const headingStack = (font: HeadingFont): string => HEADING_FONT_STACKS[font].stack;

export interface ThemeRow {
  logoRef: string | null;
  brandColor: string | null;
  headingFont: string | null;
  updatedAt: Date | null;
}

/** Narrows a stored font key to the allowlist (a key removed later falls back to Inter). */
export function knownFont(key: string | null): HeadingFont | null {
  return key !== null && key in HEADING_FONT_STACKS ? (key as HeadingFont) : null;
}

export function toStoreTheme(row: ThemeRow | undefined): StoreTheme {
  return {
    logoRef: row?.logoRef ?? null,
    logoUrl: dashboardLogoUrl(row?.logoRef ?? null),
    brandColor: row?.brandColor ?? null,
    headingFont: knownFont(row?.headingFont ?? null),
    tokens: themeTokens(row?.brandColor ?? null),
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
  };
}
