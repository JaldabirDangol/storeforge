import { text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { app } from './app.js';

/**
 * The tenant. One row per business.
 *
 * Global table: no tenant_id and no RLS. Better Auth's organization plugin uses it as its
 * `organization` model (ids generated as UUIDv7), with `member` and `invitation` in
 * schema/auth.ts. Custom roles (`organization_role`) come after launch.
 */
export const organization = app.table('organization', {
  id: uuid('id')
    .primaryKey()
    .$defaultFn(() => uuidv7()),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique('organization_slug_key'),
  logo: text('logo'),
  /** Better Auth stores organization metadata as a JSON string. */
  metadata: text('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});
