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
    /**
     * Public contact details the storefront footer shows (business settings, "name, contact
     * details, policy text", task 28). The business's own, never a shopper's.
     */
    contactEmail: text('contact_email'),
    contactPhone: text('contact_phone'),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // tenant_id is the primary key: exactly one settings row per tenant.
    primaryKey({ name: 'tenant_settings_pkey', columns: [t.tenantId] }),
    check('tenant_settings_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      'tenant_settings_contact_email_check',
      sql`${t.contactEmail} IS NULL OR (char_length(${t.contactEmail}) <= 254 AND ${t.contactEmail} ~ '^[^@[:space:]]+@[^@[:space:]]+$')`,
    ),
    check(
      'tenant_settings_contact_phone_check',
      sql`${t.contactPhone} IS NULL OR ${t.contactPhone} ~ '^[+]?[0-9][0-9 -]{4,28}[0-9]$'`,
    ),
  ],
);
