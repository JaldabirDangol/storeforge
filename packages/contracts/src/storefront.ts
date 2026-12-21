import { z } from 'zod';
import { Appearance, MAX_FOOTER_LINKS, MAX_HEADER_LINKS } from './appearance.js';
import { GA_ID_PATTERN, HeadingFont, META_PIXEL_PATTERN, ThemeTokens } from './settings.js';

/**
 * A link the storefront shows: a same-host path (`/c/shawls`) or an https URL. The web app
 * re-checks every href before rendering it (apps/web/src/server/storefront.ts).
 */
export const StoreLink = z
  .object({
    label: z.string().min(1).max(60),
    href: z.string().min(1).max(2000),
  })
  .meta({ id: 'StoreLink' });
export type StoreLink = z.infer<typeof StoreLink>;

/**
 * Body of `GET /api/v1/store/storefront`: what the store shell (header, footer, theme) needs to
 * render for the store host of the request. Public data only: the business's own name and
 * contact details, never a shopper's, a staff member's or another business's.
 *
 * `promo`, `social` and `returnsUrl` come from `tenant_settings`; `logoUrl`, `brandColor`,
 * `headingFont` and `theme` from the store's `storefront_theme` (task 28; all empty until the
 * merchant sets them). `theme` is the engine's computed accent family, so the web app needs no
 * colour maths. Payment instructions are not part of this public response.
 */
export const Storefront = z
  .object({
    /** The store's display name (`tenant_settings.store_name`). */
    name: z.string().min(1).max(120),
    /** Logo image URL (https or a path on the store host). */
    logoUrl: z.string().max(2000).nullable(),
    /** Merchant brand colour, `#rrggbb`; the theme engine derives the accent from it. */
    brandColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable(),
    /** Heading face key from the curated list; null is Inter. */
    headingFont: HeadingFont.nullable(),
    /** Computed accent tokens for light and dark; null when the merchant set no brand colour. */
    theme: ThemeTokens.nullable(),
    /** One-line promo bar text. */
    promo: z.string().max(160).nullable(),
    /** The header navigation: the merchant's links, else the top categories. At most 8. */
    categories: z.array(StoreLink).max(MAX_HEADER_LINKS),
    /** Extra links the merchant put in the footer. */
    footerLinks: z.array(StoreLink).max(MAX_FOOTER_LINKS),
    /** The merchant's published text pages, for the footer. */
    pages: z.array(StoreLink).max(5),
    /** Third-party analytics the merchant set up; each is loaded only after consent. */
    analytics: z.object({
      gaMeasurementId: z.string().regex(GA_ID_PATTERN).nullable(),
      metaPixelId: z.string().regex(META_PIXEL_PATTERN).nullable(),
    }),
    /** Layout and colours the merchant chose. */
    appearance: Appearance,
    /** The business's public contact details (footer). */
    contact: z.object({
      phone: z.string().max(30).nullable(),
      email: z.string().max(254).nullable(),
    }),
    /** Social profile links (footer), at most 6. */
    social: z.array(StoreLink).max(6),
    /** Link to the returns policy page. */
    returnsUrl: z.string().max(2000).nullable(),
  })
  .meta({ id: 'Storefront' });
export type Storefront = z.infer<typeof Storefront>;
