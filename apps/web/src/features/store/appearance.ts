/**
 * The merchant's look (themes) as data attributes and CSS variables for appearance.css, and the
 * contrast sums behind it. A colour reaches CSS only after `isColor`.
 */
import type { Appearance } from '@storeforge/contracts';
import { contrastRatio, hexToOklch } from '@storeforge/ui';
import type { CSSProperties } from 'react';

/** The store's body text and standard page background (styles.css, [data-store-theme]). */
export const BODY_TEXT = '#191c1e';
export const STANDARD_PAGE = '#f8f9fb';
export const AA_CONTRAST = 4.5;

export const isColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value);

/** WCAG contrast of two #rrggbb colours, 1 to 21. */
export function hexContrast(a: string, b: string): number {
  return contrastRatio(hexToOklch(a)!, hexToOklch(b)!);
}

/** Black or white, whichever reads better on `background`; one of them always passes 4.5:1. */
export function textOn(background: string): '#000000' | '#ffffff' {
  return hexContrast('#ffffff', background) >= hexContrast('#000000', background)
    ? '#ffffff'
    : '#000000';
}

/** Props for the element around the shop. A standard appearance sets nothing. */
export function appearanceProps(appearance: Appearance | undefined) {
  const { layout, sections, pageColor, highlightColor } = appearance ?? {};
  const page = isColor(pageColor) ? pageColor : null;
  const highlight = isColor(highlightColor) ? highlightColor : null;
  const style: Record<string, string> = {};
  if (page) style['--store-page'] = page;
  if (highlight) {
    style['--store-highlight'] = highlight;
    style['--store-on-highlight'] = textOn(highlight);
  }
  return {
    'data-layout': layout === 'compact' || layout === 'roomy' ? layout : undefined,
    'data-sections': sections === 'banded' || sections === 'lined' ? sections : undefined,
    'data-page-color': page ? true : undefined,
    'data-highlight': highlight ? true : undefined,
    style: style as CSSProperties,
  };
}
