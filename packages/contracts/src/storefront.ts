import { z } from 'zod';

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
 * `promo`, `social` and `returnsUrl` come from `tenant_settings` (the dev seed fills sample
 * values; task 28 makes them editable). Fields with no data source yet are always empty:
 * `logoUrl`, `brandColor` (storefront theme, Phase 2 task 28) and `categories` (catalog, Phase 2).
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
    /** One-line promo bar text. */
    promo: z.string().max(160).nullable(),
    /** Top-level categories for the header navigation, at most 8. */
    categories: z.array(StoreLink).max(8),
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
