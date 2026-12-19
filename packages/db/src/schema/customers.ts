import { sql } from 'drizzle-orm';
import {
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
    email: text('email').notNull(),
    name: text('name'),
    phone: text('phone'),
    emailVerifiedAt: at('email_verified_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ name: 'customer_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('customer_email_key').on(t.tenantId, t.email),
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

/**
 * The sign-in code of one email address: at most one row per address, replaced by every new code.
 * Only an HMAC of the code, keyed with a server secret, is stored.
 */
export const customerToken = tenantTable(
  'customer_token',
  {
    id: id(),
    email: text('email').notNull(),
    codeMac: text('code_mac').notNull(),
    expiresAt: at('expires_at').notNull(),
    /** Wrong tries so far; the code is burned at the limit. */
    attempts: integer('attempts').notNull().default(0),
    /** Set when the code was used or burned. */
    consumedAt: at('consumed_at'),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    primaryKey({ name: 'customer_token_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('customer_token_email_key').on(t.tenantId, t.email),
    check('customer_token_mac_check', sql`${t.codeMac} ~ '^[0-9a-f]{64}$'`),
    check('customer_token_attempts_check', sql`${t.attempts} >= 0`),
  ],
);
