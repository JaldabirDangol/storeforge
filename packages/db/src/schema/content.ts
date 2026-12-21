import { sql } from 'drizzle-orm';
import { boolean, check, integer, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { tenantTable } from './tenant-table.js';

/** The shop's own text pages. The set of slugs is fixed; a row exists once the page is saved. */
export const storePage = tenantTable(
  'store_page',
  {
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    /** Plain text with `## ` headings and `- ` lists; never HTML. */
    body: text('body').notNull(),
    published: boolean('published').notNull().default(false),
    version: integer('version').notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'store_page_pkey', columns: [t.tenantId, t.slug] }),
    check(
      'store_page_slug_check',
      sql`${t.slug} IN ('privacy', 'terms', 'returns', 'about', 'contact')`,
    ),
    check('store_page_title_check', sql`char_length(${t.title}) BETWEEN 1 AND 120`),
    check('store_page_body_check', sql`char_length(${t.body}) BETWEEN 1 AND 20000`),
    check('store_page_version_check', sql`${t.version} >= 1`),
  ],
);
