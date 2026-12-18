import { sql } from 'drizzle-orm';
import { check, integer, json, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { tenantTable } from './tenant-table.js';

/**
 * One row per `Idempotency-Key` a tenant's clients sent (API conventions, "Safety and
 * stability"). The first request claims the key (`in_progress`); when its handler succeeds the
 * row becomes `completed` with the stored response, which every repeat within 24 hours gets
 * back. A repeat with a different request hash is refused. Rows past `expires_at` are ignored and
 * reclaimed by the next request with that key. See `src/idempotency.ts`.
 */
export const idempotencyKey = tenantTable(
  'idempotency_key',
  {
    /** The client's key, visible ASCII, at most 255 characters. */
    key: text('key').notNull(),
    /** SHA-256 (hex) of method, path and canonical JSON body of the first request. */
    requestHash: text('request_hash').notNull(),
    status: text('status').$type<'in_progress' | 'completed'>().notNull(),
    responseStatus: integer('response_status'),
    /** `json`, not `jsonb`, so the replayed body keeps the original key order. */
    responseBody: json('response_body'),
    /** An `in_progress` claim older than this is treated as abandoned (the process died). */
    lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [
    primaryKey({ name: 'idempotency_key_pkey', columns: [t.tenantId, t.key] }),
    check('idempotency_key_key_check', sql`${t.key} ~ '^[\\x21-\\x7E]{1,255}$'`),
    check('idempotency_key_request_hash_check', sql`${t.requestHash} ~ '^[0-9a-f]{64}$'`),
    check(
      'idempotency_key_status_check',
      sql`(${t.status} = 'in_progress' AND ${t.responseStatus} IS NULL)
        OR (${t.status} = 'completed' AND ${t.responseStatus} IS NOT NULL
            AND ${t.responseStatus} BETWEEN 100 AND 599)`,
    ),
  ],
);
