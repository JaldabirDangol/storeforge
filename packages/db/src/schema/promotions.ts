import { sql } from 'drizzle-orm';
import {
  boolean,
  bigint,
  char,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { order } from './orders.js';
import { tenantTable } from './tenant-table.js';

/**
 * Automatic offers: flash sales, product, order, quantity and bundle discounts, and free delivery.
 * What an offer does is in `rules` (validated by the api's contract); the columns are what queries
 * and limits need.
 */
export const PROMOTION_KINDS = [
  'flash_sale',
  'product_discount',
  'order_discount',
  'quantity_tier',
  'buy_x_get_y',
  'bundle',
  'free_shipping',
] as const;
export type PromotionKind = (typeof PROMOTION_KINDS)[number];

export const promotion = tenantTable(
  'promotion',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    name: text('name').notNull(),
    kind: text('kind').$type<PromotionKind>().notNull(),
    active: boolean('active').notNull().default(true),
    startsAt: timestamp('starts_at', { withTimezone: true, mode: 'date' }),
    /** Exclusive: the offer is over at this instant. */
    endsAt: timestamp('ends_at', { withTimezone: true, mode: 'date' }),
    /** Most orders one signed-in customer may use it on. */
    perCustomerLimit: integer('per_customer_limit'),
    /** Flash sales: most units sold at the sale price. */
    stockLimit: integer('stock_limit'),
    unitsSold: integer('units_sold').notNull().default(0),
    /** The currency of every amount in `rules`. */
    currency: char('currency', { length: 3 }).notNull(),
    rules: jsonb('rules').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'promotion_pkey', columns: [t.tenantId, t.id] }),
    index('promotion_created_idx').on(t.tenantId, t.createdAt, t.id),
    index('promotion_live_idx')
      .on(t.tenantId, t.endsAt)
      .where(sql`${t.active}`),
    check(
      'promotion_kind_check',
      sql`${t.kind} IN ('flash_sale', 'product_discount', 'order_discount', 'quantity_tier', 'buy_x_get_y', 'bundle', 'free_shipping')`,
    ),
    check('promotion_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      'promotion_window_check',
      sql`${t.startsAt} IS NULL OR ${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`,
    ),
    check(
      'promotion_limit_check',
      sql`(${t.perCustomerLimit} IS NULL OR ${t.perCustomerLimit} >= 1) AND ${t.unitsSold} >= 0 AND (${t.stockLimit} IS NULL OR (${t.stockLimit} >= 1 AND ${t.unitsSold} <= ${t.stockLimit}))`,
    ),
  ],
);

/** One row per order and offer used. Only `released_at` may change, when the order is cancelled. */
export const promotionRedemption = tenantTable(
  'promotion_redemption',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    promotionId: uuid('promotion_id').notNull(),
    orderId: uuid('order_id').notNull(),
    /** Units counted against the offer's stock limit. */
    units: integer('units').notNull().default(0),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    releasedAt: timestamp('released_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    primaryKey({ name: 'promotion_redemption_pkey', columns: [t.tenantId, t.id] }),
    unique('promotion_redemption_order_key').on(t.tenantId, t.orderId, t.promotionId),
    index('promotion_redemption_promotion_idx').on(t.tenantId, t.promotionId),
    foreignKey({
      name: 'promotion_redemption_promotion_fk',
      columns: [t.tenantId, t.promotionId],
      foreignColumns: [promotion.tenantId, promotion.id],
    }),
    foreignKey({
      name: 'promotion_redemption_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check('promotion_redemption_check', sql`${t.units} >= 0 AND ${t.amount} >= 0`),
  ],
);
