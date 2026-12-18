import { sql } from 'drizzle-orm';
import { char, check, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { tenantTable } from './tenant-table.js';

/** One row per tenant: the business's own settings. */
export const tenantSettings = tenantTable(
  'tenant_settings',
  {
    currency: char('currency', { length: 3 }).notNull().default('NPR'),
    timezone: text('timezone').notNull().default('Asia/Kathmandu'),
    locale: text('locale').notNull().default('en'),
    storeName: text('store_name').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // tenant_id is the primary key: exactly one settings row per tenant.
    primaryKey({ name: 'tenant_settings_pkey', columns: [t.tenantId] }),
    check('tenant_settings_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);
