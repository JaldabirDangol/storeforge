/**
 * The curated heading faces (task 28), self-hosted: each is its own stylesheet, and a store
 * page links only the one its merchant chose. Body text stays Inter. The stacks mirror
 * HEADING_FONT_STACKS in the contracts (not imported: that would ship zod to shoppers); a test
 * keeps them equal.
 */
import type { HeadingFont } from '@storeforge/contracts';
import frauncesCss from '@fontsource-variable/fraunces/wght.css?url';
import loraCss from '@fontsource-variable/lora/wght.css?url';
import playfairCss from '@fontsource-variable/playfair-display/wght.css?url';
import spaceGroteskCss from '@fontsource-variable/space-grotesk/wght.css?url';
import dmSerifCss from '@fontsource/dm-serif-display/400.css?url';

export const HEADING_FACES: Readonly<
  Record<HeadingFont, { stack: string; stylesheet: string | null }>
> = {
  inter: { stack: "'Inter Variable', Inter, system-ui, sans-serif", stylesheet: null },
  fraunces: { stack: "'Fraunces Variable', Fraunces, Georgia, serif", stylesheet: frauncesCss },
  'playfair-display': {
    stack: "'Playfair Display Variable', 'Playfair Display', Georgia, serif",
    stylesheet: playfairCss,
  },
  lora: { stack: "'Lora Variable', Lora, Georgia, serif", stylesheet: loraCss },
  'space-grotesk': {
    stack: "'Space Grotesk Variable', 'Space Grotesk', system-ui, sans-serif",
    stylesheet: spaceGroteskCss,
  },
  'dm-serif-display': { stack: "'DM Serif Display', Georgia, serif", stylesheet: dmSerifCss },
};

export function headingFontLinks(font: HeadingFont | null | undefined) {
  const href = font ? HEADING_FACES[font].stylesheet : null;
  return href ? [{ rel: 'stylesheet', href }] : [];
}

/** CSS for page headings; every value is a constant above, never merchant text. */
export function headingFontCss(font: HeadingFont | null | undefined): string {
  if (!font || font === 'inter') return '';
  return `[data-store-theme] :is(h1,h2):not([data-card-title]){font-family:${HEADING_FACES[font].stack}}`;
}
