import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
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
    /**
     * Storefront extras the store shell shows (task 28 makes them editable in the dashboard):
     * the one-line promo bar, the returns policy link, and social profile links.
     */
    promoText: text('promo_text'),
    returnsUrl: text('returns_url'),
    socialLinks: jsonb('social_links')
      .$type<{ label: string; href: string }[]>()
      .notNull()
      .default([]),
    /**
     * The bank account details and reference instructions shown to a shopper who pays by bank
     * transfer (order-placed and order-status pages, task 21). Plain text, the business's own
     * choice of what to publish.
     */
    bankTransferInstructions: text('bank_transfer_instructions'),
    /** False takes cash on delivery off the checkout; bank transfer must then be set up. */
    codEnabled: boolean('cod_enabled').notNull().default(true),
    /**
     * The online providers the merchant switched on. One is offered at checkout only while the
     * server also has its credentials.
     */
    onlinePaymentMethods: text('online_payment_methods').array().notNull().default([]),
    /** Third-party analytics, loaded by the storefront only after the shopper agrees. */
    gaMeasurementId: text('ga_measurement_id'),
    metaPixelId: text('meta_pixel_id'),
    /** Text shoppers about their order (needs an SMS provider on the server). */
    smsOrderUpdates: boolean('sms_order_updates').notNull().default(false),
    /**
     * Every staff member of the business must sign in with two-factor. One without it can only
     * reach the page that sets it up. Only an owner who has two-factor on can switch it on.
     */
    requireTwoFactor: boolean('require_two_factor').notNull().default(false),
    /** The ETag of the settings: raised by every change made through the settings endpoint. */
    version: integer('version').notNull().default(1),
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
      'tenant_settings_promo_text_check',
      sql`${t.promoText} IS NULL OR char_length(${t.promoText}) BETWEEN 1 AND 160`,
    ),
    // A path on the store host or an https URL; the web app re-checks every href it renders.
    check(
      'tenant_settings_returns_url_check',
      sql`${t.returnsUrl} IS NULL OR (char_length(${t.returnsUrl}) <= 2000 AND ${t.returnsUrl} ~ '^(/[^/]|https://)')`,
    ),
    check(
      'tenant_settings_social_links_check',
      sql`jsonb_typeof(${t.socialLinks}) = 'array' AND jsonb_array_length(${t.socialLinks}) <= 6`,
    ),
    check(
      'tenant_settings_bank_transfer_check',
      sql`${t.bankTransferInstructions} IS NULL OR char_length(${t.bankTransferInstructions}) BETWEEN 1 AND 2000`,
    ),
    check(
      'tenant_settings_payment_method_check',
      sql`${t.codEnabled} OR ${t.bankTransferInstructions} IS NOT NULL OR cardinality(${t.onlinePaymentMethods}) > 0`,
    ),
    check(
      'tenant_settings_online_methods_check',
      sql`${t.onlinePaymentMethods} <@ ARRAY['khalti', 'esewa']::text[]`,
    ),
    check(
      'tenant_settings_ga_id_check',
      sql`${t.gaMeasurementId} IS NULL OR ${t.gaMeasurementId} ~ '^G-[A-Z0-9]{4,20}$'`,
    ),
    check(
      'tenant_settings_meta_pixel_check',
      sql`${t.metaPixelId} IS NULL OR ${t.metaPixelId} ~ '^[0-9]{5,20}$'`,
    ),
    check('tenant_settings_version_check', sql`${t.version} >= 1`),
    check(
      'tenant_settings_contact_phone_check',
      sql`${t.contactPhone} IS NULL OR ${t.contactPhone} ~ '^[+]?[0-9][0-9 -]{4,28}[0-9]$'`,
    ),
  ],
);
