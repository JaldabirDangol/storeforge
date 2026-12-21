import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { product } from './catalog.js';
import { tenantTable } from './tenant-table.js';

/**
 * Shopper accounts (roadmap task 22; docs/security/authentication.md, "Shoppers"). Separate from
 * the staff tables: a shopper belongs to one store, so the same address at two stores is two
 * customers. Every table is a tenant table; foreign keys between them are composite.
 */

const id = () =>
  uuid('id')
    .notNull()
    .$defaultFn(() => uuidv7());

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const customer = tenantTable(
  'customer',
  {
    id: id(),
    /** Stored trimmed and lower-case, so the unique index is `(tenant_id, lower(email))`. */
    /** Null for an account made with a phone number; then `loginPhone` is set. */
    email: text('email'),
    name: text('name'),
    /** A contact number the shopper typed. Never verified, and never used to sign in. */
    phone: text('phone'),
    emailVerifiedAt: at('email_verified_at'),
    /** A verified Nepali mobile number (`+9779XXXXXXXXX`) the shopper signs in with. */
    loginPhone: text('login_phone'),
    phoneVerifiedAt: at('phone_verified_at'),
    /** The shopper's choice; texts go out only when the store has them on too. */
    smsOrderUpdates: boolean('sms_order_updates').notNull().default(true),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ name: 'customer_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('customer_email_key').on(t.tenantId, t.email),
    uniqueIndex('customer_login_phone_key').on(t.tenantId, t.loginPhone),
    check('customer_identifier_check', sql`${t.email} IS NOT NULL OR ${t.loginPhone} IS NOT NULL`),
    check(
      'customer_login_phone_check',
      sql`${t.loginPhone} IS NULL OR ${t.loginPhone} ~ '^[+]9779[6-8][0-9]{8}$'`,
    ),
    check(
      'customer_email_check',
      sql`${t.email} = lower(${t.email}) AND char_length(${t.email}) BETWEEN 3 AND 254`,
    ),
    check(
      'customer_name_check',
      sql`${t.name} IS NULL OR char_length(${t.name}) BETWEEN 1 AND 120`,
    ),
    check(
      'customer_phone_check',
      sql`${t.phone} IS NULL OR char_length(${t.phone}) BETWEEN 1 AND 30`,
    ),
  ],
);

/** A shopper session: only the SHA-256 (hex) of its random token is stored. */
export const customerSession = tenantTable(
  'customer_session',
  {
    id: id(),
    customerId: uuid('customer_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdAt: at('created_at').notNull(),
    /** Idle expiry is counted from here. */
    lastSeenAt: at('last_seen_at').notNull(),
    /** The absolute cap; never moved. */
    expiresAt: at('expires_at').notNull(),
    revokedAt: at('revoked_at'),
    /** What the browser called itself at sign-in, for the shopper's device list. */
    userAgent: text('user_agent'),
  },
  (t) => [
    primaryKey({ name: 'customer_session_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('customer_session_token_key').on(t.tenantId, t.tokenHash),
    index('customer_session_customer_idx').on(t.tenantId, t.customerId),
    foreignKey({
      name: 'customer_session_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }).onDelete('cascade'),
    check('customer_session_token_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

/** What a one-time code is for; a code of one purpose does nothing for another. */
export const CUSTOMER_CODE_PURPOSES = [
  'sign_in',
  'delete_account',
  'link_phone',
  'link_email',
] as const;
export type CustomerCodePurpose = (typeof CUSTOMER_CODE_PURPOSES)[number];

/**
 * The mailed or texted codes of one email address or phone number (`identifier`): at most one row
 * per identifier and purpose, replaced by every new code. Only an HMAC of the code, keyed with a server secret, is stored.
 */
export const customerToken = tenantTable(
  'customer_token',
  {
    id: id(),
    /** A lower-case email address or a `+977` mobile number. The column predates phones. */
    identifier: text('email').notNull(),
    /** Set on `link_*` codes: only the account that asked may use the code. */
    customerId: uuid('customer_id'),
    codeMac: text('code_mac').notNull(),
    expiresAt: at('expires_at').notNull(),
    /** Wrong tries so far; the code is burned at the limit. */
    attempts: integer('attempts').notNull().default(0),
    /** Set when the code was used or burned. */
    consumedAt: at('consumed_at'),
    createdAt: at('created_at').notNull(),
    purpose: text('purpose').$type<CustomerCodePurpose>().notNull().default('sign_in'),
  },
  (t) => [
    primaryKey({ name: 'customer_token_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('customer_token_email_key').on(t.tenantId, t.identifier, t.purpose),
    foreignKey({
      name: 'customer_token_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }).onDelete('cascade'),
    check(
      'customer_token_purpose_check',
      sql`${t.purpose} IN ('sign_in', 'delete_account', 'link_phone', 'link_email')`,
    ),
    check('customer_token_mac_check', sql`${t.codeMac} ~ '^[0-9a-f]{64}$'`),
    check('customer_token_attempts_check', sql`${t.attempts} >= 0`),
  ],
);

/** A delivery address a shopper saved to their account. At most one per shopper is the default. */
export const customerAddress = tenantTable(
  'customer_address',
  {
    id: id(),
    customerId: uuid('customer_id').notNull(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    province: text('province').notNull(),
    district: text('district').notNull(),
    municipality: text('municipality').notNull(),
    street: text('street').notNull(),
    landmark: text('landmark'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ name: 'customer_address_pkey', columns: [t.tenantId, t.id] }),
    index('customer_address_customer_idx').on(t.tenantId, t.customerId),
    uniqueIndex('customer_address_default_key')
      .on(t.tenantId, t.customerId)
      .where(sql`${t.isDefault}`),
    foreignKey({
      name: 'customer_address_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }).onDelete('cascade'),
    check(
      'customer_address_length_check',
      sql`char_length(${t.name}) BETWEEN 1 AND 120 AND char_length(${t.phone}) BETWEEN 1 AND 30 AND char_length(${t.province}) BETWEEN 1 AND 40 AND char_length(${t.district}) BETWEEN 1 AND 80 AND char_length(${t.municipality}) BETWEEN 1 AND 120 AND char_length(${t.street}) BETWEEN 1 AND 200 AND char_length(coalesce(${t.landmark}, '-')) BETWEEN 1 AND 200`,
    ),
  ],
);

/** A product a shopper saved to their account's wishlist. */
export const wishlistItem = tenantTable(
  'wishlist_item',
  {
    customerId: uuid('customer_id').notNull(),
    productId: uuid('product_id').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'wishlist_item_pkey', columns: [t.tenantId, t.customerId, t.productId] }),
    index('wishlist_item_product_idx').on(t.tenantId, t.productId),
    foreignKey({
      name: 'wishlist_item_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'wishlist_item_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
  ],
);
