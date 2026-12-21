import { z } from 'zod';

/**
 * The shop's home page as the merchant arranges it (homepage builder): an ordered list of
 * sections. A shop that never saved one gets {@link DEFAULT_HOME_SECTIONS}.
 */

export const MAX_HOME_SECTIONS = 12;

const sectionId = z.string().regex(/^[a-z0-9-]{1,40}$/);
const line = (max: number) => z.string().trim().min(1).max(max).nullable();
/** A path on the shop (`/c/shawls`) or an https address; never `//host` or `javascript:`. */
export const HomeLink = z
  .string()
  .trim()
  .max(500)
  .regex(/^(\/(?![/\\])[^\s\\]*|https:\/\/[^\s\\]+)$/, 'Use a path such as /c/shawls or https://');

const base = { id: sectionId, hidden: z.boolean() };

export const HomeSection = z
  .discriminatedUnion('type', [
    z.object({ ...base, type: z.literal('hero'), title: line(80), text: line(200) }),
    z.object({ ...base, type: z.literal('categories'), title: line(80) }),
    z.object({ ...base, type: z.literal('latest'), title: line(80) }),
    z.object({
      ...base,
      type: z.literal('products'),
      title: line(80),
      /** A category's URL name; null picks the first category that has products. */
      category: z.string().max(120).nullable(),
    }),
    z.object({
      ...base,
      type: z.literal('collection'),
      title: line(80),
      /** A collection's URL name; a section without one is not shown. */
      collection: z.string().max(80).nullable(),
    }),
    z.object({
      ...base,
      type: z.literal('banner'),
      title: z.string().trim().min(1).max(80),
      text: line(200),
      linkLabel: line(40),
      href: HomeLink.nullable(),
    }),
    /** Running flash sales with their countdown; not shown when there is none. */
    z.object({ ...base, type: z.literal('sale'), title: line(80) }),
    z.object({
      ...base,
      type: z.literal('text'),
      title: line(80),
      body: z.string().trim().min(1).max(2000),
    }),
  ])
  .meta({ id: 'HomeSection' });
export type HomeSection = z.infer<typeof HomeSection>;

const sections = z
  .array(HomeSection)
  .max(MAX_HOME_SECTIONS)
  .refine((all) => new Set(all.map((s) => s.id)).size === all.length, 'Section ids must differ');

export const Homepage = z
  .object({
    sections: z.array(HomeSection),
    /** False while the shop still has the standard layout. */
    custom: z.boolean(),
  })
  .meta({ id: 'Homepage' });
export type Homepage = z.infer<typeof Homepage>;

/** `null` goes back to the standard layout. */
export const HomepageUpdate = z
  .object({ sections: sections.nullable() })
  .meta({ id: 'HomepageUpdate' });
export type HomepageUpdate = z.infer<typeof HomepageUpdate>;

export const DEFAULT_HOME_SECTIONS: HomeSection[] = [
  { id: 'hero', hidden: false, type: 'hero', title: null, text: null },
  { id: 'flash-sale', hidden: false, type: 'sale', title: null },
  { id: 'categories', hidden: false, type: 'categories', title: null },
  { id: 'latest', hidden: false, type: 'latest', title: null },
  { id: 'spotlight', hidden: false, type: 'products', title: null, category: null },
];
