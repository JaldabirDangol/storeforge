import { index, jsonb, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { tenantTable } from './tenant-table.js';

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
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    // (tenant_id, id) so later tables can point here with a composite foreign key.
    primaryKey({ name: 'audit_log_pkey', columns: [t.tenantId, t.id] }),
    index('audit_log_tenant_created_idx').on(t.tenantId, t.createdAt),
  ],
);
