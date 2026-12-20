import { z } from 'zod';
import { Slug } from './catalog.js';

/** Hand-picked groups of products (deeper customization). The order of `productIds` is kept. */

/** A collection page shows all of them at once. */
export const MAX_COLLECTION_PRODUCTS = 48;
export const MAX_COLLECTIONS = 100;

const name = z.string().trim().min(1).max(80);
const description = z.string().trim().max(500).nullable();
const productIds = z
  .array(z.uuid())
  .max(MAX_COLLECTION_PRODUCTS)
  .refine((ids) => new Set(ids).size === ids.length, 'A product can be in a collection once');

export const Collection = z
  .object({
    id: z.uuid(),
    name: z.string(),
    slug: Slug,
    description: z.string().nullable(),
    published: z.boolean(),
    /** In their order, drafts included. */
    products: z.array(z.object({ id: z.uuid(), title: z.string(), status: z.string() })),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Collection' });
export type Collection = z.infer<typeof Collection>;

export const CollectionList = z
  .object({ items: z.array(Collection) })
  .meta({ id: 'CollectionList' });
export type CollectionList = z.infer<typeof CollectionList>;

export const CollectionCreate = z
  .object({
    name,
    slug: Slug.optional(),
    description: description.optional(),
    published: z.boolean().optional(),
    productIds: productIds.optional(),
  })
  .meta({ id: 'CollectionCreate' });
export type CollectionCreate = z.infer<typeof CollectionCreate>;

export const CollectionUpdate = z
  .object({
    name: name.optional(),
    slug: Slug.optional(),
    description: description.optional(),
    published: z.boolean().optional(),
    productIds: productIds.optional(),
  })
  .meta({ id: 'CollectionUpdate' });
export type CollectionUpdate = z.infer<typeof CollectionUpdate>;
