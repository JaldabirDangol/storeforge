import type { SortDirection } from '@storeforge/contracts';
import { asc, desc, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

/**
 * Keyset pagination over `(sortColumn, id)` in one direction: the rows strictly after `after`,
 * and the matching ORDER BY. Row comparison keeps ties on the sort value stable because `id` breaks them.
 */
export function keyset(
  sortColumn: PgColumn,
  idColumn: PgColumn,
  direction: SortDirection,
  after: readonly [unknown, string] | undefined,
): { where: SQL | undefined; orderBy: [SQL, SQL] } {
  const order = direction === 'asc' ? asc : desc;
  const op = direction === 'asc' ? sql`>` : sql`<`;
  return {
    where: after
      ? sql`(${sortColumn}, ${idColumn}) ${op} (${after[0]}, ${after[1]}::uuid)`
      : undefined,
    orderBy: [order(sortColumn), order(idColumn)],
  };
}

/** `%` and `_` in user text must match themselves in LIKE patterns. */
export function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
