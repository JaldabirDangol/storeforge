import { sql } from 'drizzle-orm';
import { index, jsonb, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { tenantTable } from './tenant-table.js';

let auditIpSource: () => string | undefined = () => undefined;

/**
 * Tells audit rows where to find the client address of the request being handled. The api sets
 * it once, so no writer has to pass the address along; outside a request the column is NULL.
 */
export function setAuditIpSource(source: () => string | undefined): void {
  auditIpSource = source;
}

/**
 * Append-only record of who did what in a tenant. The runtime roles get SELECT and INSERT only
 * (see migration 0002), so rows cannot be changed or deleted by the API or the worker.
 */
export const auditLog = tenantTable(
  'audit_log',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    /** Staff user id (UUIDv7, Better Auth will be configured to generate them); NULL for system actions. */
    actorUserId: uuid('actor_user_id'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    /** Client address of the request that caused the row; NULL for system actions. */
    ip: text('ip').$defaultFn(() => auditIpSource() ?? sql`null`),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    // (tenant_id, id) so later tables can point here with a composite foreign key.
    primaryKey({ name: 'audit_log_pkey', columns: [t.tenantId, t.id] }),
    index('audit_log_tenant_created_idx').on(t.tenantId, t.createdAt),
  ],
);
