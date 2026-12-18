import { z } from 'zod';

export const DEFAULT_PAGE_LIMIT = 25;
export const MAX_PAGE_LIMIT = 100;

/**
 * Cursor pagination query: `?limit=25&cursor=...`. Query values arrive as
 * strings, so `limit` is coerced to an integer.
 */
export const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
  cursor: z.string().min(1).max(512).optional(),
});
export type PageQuery = z.infer<typeof PageQuery>;

/** The `page` block of every list response. */
export const PageInfo = z
  .object({
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
  })
  .meta({ id: 'PageInfo' });
export type PageInfo = z.infer<typeof PageInfo>;

/** A list response: `{ data: [...], page: { nextCursor, hasMore } }`. */
export interface Page<T> {
  data: T[];
  page: PageInfo;
}

/** Builds the Zod schema of a list response for one item schema. */
export function pageOf<Item extends z.ZodType>(item: Item) {
  return z.object({
    data: z.array(item),
    page: PageInfo,
  });
}
