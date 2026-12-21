import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenantTable } from './tenant-table.js';

/** Words the merchant says mean the same; a search for one finds all of them. */
export const searchSynonym = tenantTable(
  'search_synonym',
  {
    id: uuid('id').notNull(),
    terms: text('terms').array().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'search_synonym_pkey', columns: [t.tenantId, t.id] }),
    check('search_synonym_terms_check', sql`cardinality(${t.terms}) BETWEEN 2 AND 10`),
  ],
);

/**
 * How often each search was typed, per day. Nothing about who typed it: no visitor, session or
 * address.
 */
export const searchTerm = tenantTable(
  'search_term',
  {
    day: date('day', { mode: 'string' }).notNull(),
    term: text('term').notNull(),
    searches: integer('searches').notNull().default(0),
    /** How many of those found nothing. */
    zeroResults: integer('zero_results').notNull().default(0),
  },
  (t) => [
    primaryKey({ name: 'search_term_pkey', columns: [t.tenantId, t.day, t.term] }),
    index('search_term_recent_idx').on(t.tenantId, t.term),
    check('search_term_term_check', sql`char_length(${t.term}) BETWEEN 2 AND 60`),
    check(
      'search_term_counts_check',
      sql`${t.zeroResults} >= 0 AND ${t.searches} >= ${t.zeroResults}`,
    ),
  ],
);
