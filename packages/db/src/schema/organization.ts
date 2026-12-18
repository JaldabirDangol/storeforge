import { text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { app } from './app.js';

/**
 * The tenant. One row per business.
 *
 * Global table: no tenant_id and no RLS. Better Auth's organization plugin will be mapped onto
 * this table later (its `organization` model -> `app.organization`, `createdAt` -> `created_at`,
 * ids generated as UUIDv7), together with `member`, `invitation` and `organization_role`.
 * Until then only the columns the platform needs are here; add Better Auth's own columns
 * (logo, metadata) in the migration that wires the plugin in.
 */
export const organization = app.table('organization', {
  id: uuid('id')
    .primaryKey()
    .$defaultFn(() => uuidv7()),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique('organization_slug_key'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});
