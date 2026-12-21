import { z } from 'zod';

/**
 * The shop's own text pages (privacy, terms, returns, about, contact). A body is plain text with
 * a little structure: `## ` starts a heading, `- ` a list item, a blank line a new paragraph. It
 * is never read as HTML.
 */

export const STORE_PAGE_SLUGS = ['privacy', 'terms', 'returns', 'about', 'contact'] as const;
export const StorePageSlug = z.enum(STORE_PAGE_SLUGS).meta({ id: 'StorePageSlug' });
export type StorePageSlug = z.infer<typeof StorePageSlug>;

export const STORE_PAGE_TITLE_MAX = 120;
export const STORE_PAGE_BODY_MAX = 20_000;
/** A starting template holds this; a page cannot be published while it does. */
export const TEMPLATE_MARKER = '[REVIEW BEFORE PUBLISHING';

export const AdminStorePage = z
  .object({
    slug: StorePageSlug,
    title: z.string(),
    body: z.string(),
    published: z.boolean(),
    /** True while nobody has saved this page: the title and body are the starting template. */
    template: z.boolean(),
    updatedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'AdminStorePage' });
export type AdminStorePage = z.infer<typeof AdminStorePage>;

export const AdminStorePageList = z
  .object({ items: z.array(AdminStorePage) })
  .meta({ id: 'AdminStorePageList' });
export type AdminStorePageList = z.infer<typeof AdminStorePageList>;

export const StorePageUpdate = z
  .object({
    title: z.string().trim().min(1).max(STORE_PAGE_TITLE_MAX),
    body: z.string().trim().min(1).max(STORE_PAGE_BODY_MAX),
    published: z.boolean(),
  })
  .meta({ id: 'StorePageUpdate' });
export type StorePageUpdate = z.infer<typeof StorePageUpdate>;

/** A published page as the storefront shows it. */
export const PublicStorePage = z
  .object({
    slug: StorePageSlug,
    title: z.string(),
    body: z.string(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'PublicStorePage' });
export type PublicStorePage = z.infer<typeof PublicStorePage>;
