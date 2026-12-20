import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { category, product } from './catalog.js';
import { customer } from './customers.js';
import { tenantTable } from './tenant-table.js';

/**
 * What the recommendations are made from (docs/architecture/recommendations.md). A profile is a
 * browser's, or a customer's once they sign in. Events hold ids and search words only: no names,
 * addresses, prices paid or client addresses.
 */

export const SHOPPER_EVENT_TYPES = [
  'product_view',
  'gallery',
  'variant_select',
  'wishlist_add',
  'wishlist_remove',
  'cart_add',
  'cart_remove',
  'purchase',
  'search',
  'category_view',
  'filter',
  'recommendation_view',
  'recommendation_click',
] as const;
export type ShopperEventType = (typeof SHOPPER_EVENT_TYPES)[number];

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const shopperProfile = tenantTable(
  'shopper_profile',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    /** SHA-256 (hex) of the browser's cookie; NULL once the profile belongs to a customer. */
    tokenHash: text('token_hash'),
    customerId: uuid('customer_id'),
    /** The decayed scores; the shape is `Interests` in the api's recommendations module. */
    interests: jsonb('interests').notNull(),
    /** Raised when the interests change, so cached recommendations are not reused. */
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    lastSeenAt: at('last_seen_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'shopper_profile_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('shopper_profile_token_key').on(t.tenantId, t.tokenHash),
    uniqueIndex('shopper_profile_customer_key').on(t.tenantId, t.customerId),
    index('shopper_profile_seen_idx').on(t.tenantId, t.lastSeenAt),
    foreignKey({
      name: 'shopper_profile_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }).onDelete('cascade'),
    check(
      'shopper_profile_owner_check',
      sql`(${t.tokenHash} IS NULL) <> (${t.customerId} IS NULL)`,
    ),
    check('shopper_profile_token_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check('shopper_profile_size_check', sql`pg_column_size(${t.interests}) <= 65536`),
  ],
);

export const shopperEvent = tenantTable(
  'shopper_event',
  {
    /** Made by the sender, so a batch sent twice is stored once. A purchase has its order line's. */
    id: uuid('id').notNull(),
    profileId: uuid('profile_id').notNull(),
    /** One visit of one browser tab. */
    sessionId: uuid('session_id'),
    type: text('type').$type<ShopperEventType>().notNull(),
    productId: uuid('product_id'),
    categoryId: uuid('category_id'),
    /** The brand, search words or `name:value` options the event is about. */
    terms: text('terms').array(),
    /** For recommendations: where they were shown and what produced them. */
    placement: text('placement'),
    strategy: text('strategy'),
    /** The products of one `recommendation_view`. */
    shown: uuid('shown').array(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'shopper_event_pkey', columns: [t.tenantId, t.id] }),
    index('shopper_event_profile_idx').on(t.tenantId, t.profileId, t.productId, t.createdAt),
    index('shopper_event_product_idx')
      .on(t.tenantId, t.createdAt, t.productId)
      .where(sql`${t.productId} IS NOT NULL`),
    index('shopper_event_created_idx').on(t.tenantId, t.type, t.createdAt),
    foreignKey({
      name: 'shopper_event_profile_fk',
      columns: [t.tenantId, t.profileId],
      foreignColumns: [shopperProfile.tenantId, shopperProfile.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'shopper_event_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'shopper_event_category_fk',
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [category.tenantId, category.id],
    }).onDelete('cascade'),
    check(
      'shopper_event_type_check',
      sql`${t.type} IN (${sql.raw(SHOPPER_EVENT_TYPES.map((v) => `'${v}'`).join(', '))})`,
    ),
    check(
      'shopper_event_size_check',
      sql`coalesce(cardinality(${t.terms}), 0) <= 40 AND coalesce(cardinality(${t.shown}), 0) <= 24`,
    ),
  ],
);

/** How a product is doing lately. Rewritten by the worker; the api only reads it. */
export const productSignal = tenantTable(
  'product_signal',
  {
    productId: uuid('product_id').notNull(),
    /** Recent engagement against the product's own usual level. */
    trending: doublePrecision('trending').notNull(),
    /** Units sold, recent ones counting more. */
    sales: doublePrecision('sales').notNull(),
  },
  (t) => [
    primaryKey({ name: 'product_signal_pkey', columns: [t.tenantId, t.productId] }),
    foreignKey({
      name: 'product_signal_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
  ],
);

/** Products that real orders contain together. Rewritten by the worker; both directions stored. */
export const productPair = tenantTable(
  'product_pair',
  {
    productId: uuid('product_id').notNull(),
    otherId: uuid('other_id').notNull(),
    /** Orders with both. */
    orders: integer('orders').notNull(),
    /** 0 to 1: how much of their sales the two share, so a best seller does not pair with all. */
    strength: doublePrecision('strength').notNull(),
  },
  (t) => [
    primaryKey({ name: 'product_pair_pkey', columns: [t.tenantId, t.productId, t.otherId] }),
    index('product_pair_other_idx').on(t.tenantId, t.otherId),
    foreignKey({
      name: 'product_pair_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_pair_other_fk',
      columns: [t.tenantId, t.otherId],
      foreignColumns: [product.tenantId, product.id],
    }).onDelete('cascade'),
  ],
);
