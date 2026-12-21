import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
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
 * Discount codes (roadmap task 29): one code takes a percentage or a fixed amount off the order.
 * Both tables follow the catalog's key rules: `tenant_id` leads every key.
 */

export const DISCOUNT_TYPES = ['percent', 'fixed', 'free_shipping'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

const MAX_AMOUNT = sql.raw(String(Number.MAX_SAFE_INTEGER));

export const discount = tenantTable(
  'discount',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    /** Stored upper-case; shoppers may type any case. */
    code: text('code').notNull(),
    type: text('type').$type<DiscountType>().notNull(),
    /** Whole percent, set for `percent` codes only. */
    percentOff: integer('percent_off'),
    /** Minor units of `currency`, set for `fixed` codes only. */
    amountOff: bigint('amount_off', { mode: 'number' }),
    /** The store currency; applies to `amount_off` and `min_order_amount`. */
    currency: char('currency', { length: 3 }).notNull(),
    minOrderAmount: bigint('min_order_amount', { mode: 'number' }),
    startsAt: timestamp('starts_at', { withTimezone: true, mode: 'date' }),
    /** Exclusive: the code no longer works at this instant. */
    endsAt: timestamp('ends_at', { withTimezone: true, mode: 'date' }),
    usageLimit: integer('usage_limit'),
    usedCount: integer('used_count').notNull().default(0),
    active: boolean('active').notNull().default(true),
    /** Most orders one customer (account, email or phone) may use the code on. */
    perCustomerLimit: integer('per_customer_limit'),
    firstOrderOnly: boolean('first_order_only').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'discount_pkey', columns: [t.tenantId, t.id] }),
    unique('discount_code_key').on(t.tenantId, t.code),
    index('discount_created_idx').on(t.tenantId, t.createdAt, t.id),
    check('discount_code_check', sql`${t.code} ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'`),
    check(
      'discount_value_check',
      sql`(${t.type} = 'percent' AND ${t.percentOff} IS NOT NULL AND ${t.percentOff} BETWEEN 1 AND 100 AND ${t.amountOff} IS NULL) OR (${t.type} = 'fixed' AND ${t.amountOff} IS NOT NULL AND ${t.amountOff} BETWEEN 1 AND ${MAX_AMOUNT} AND ${t.percentOff} IS NULL) OR (${t.type} = 'free_shipping' AND ${t.percentOff} IS NULL AND ${t.amountOff} IS NULL)`,
    ),
    check(
      'discount_per_customer_check',
      sql`${t.perCustomerLimit} IS NULL OR ${t.perCustomerLimit} >= 1`,
    ),
    check('discount_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      'discount_min_order_check',
      sql`${t.minOrderAmount} IS NULL OR ${t.minOrderAmount} BETWEEN 1 AND ${MAX_AMOUNT}`,
    ),
    check(
      'discount_window_check',
      sql`${t.startsAt} IS NULL OR ${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`,
    ),
    check(
      'discount_usage_check',
      sql`${t.usedCount} >= 0 AND (${t.usageLimit} IS NULL OR (${t.usageLimit} >= 1 AND ${t.usedCount} <= ${t.usageLimit}))`,
    ),
  ],
);

/**
 * One row per order that used a code, with what it took off. The runtime role gets SELECT and
 * INSERT only.
 */
export const discountRedemption = tenantTable(
  'discount_redemption',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    discountId: uuid('discount_id').notNull(),
    orderId: uuid('order_id').notNull(),
    /** The code as it was when the order was placed. */
    code: text('code').notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'discount_redemption_pkey', columns: [t.tenantId, t.id] }),
    // One code per order, and a retried call cannot redeem twice.
    unique('discount_redemption_order_key').on(t.tenantId, t.orderId),
    index('discount_redemption_discount_idx').on(t.tenantId, t.discountId),
    foreignKey({
      name: 'discount_redemption_discount_fk',
      columns: [t.tenantId, t.discountId],
      foreignColumns: [discount.tenantId, discount.id],
    }),
    foreignKey({
      name: 'discount_redemption_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check('discount_redemption_amount_check', sql`${t.amount} BETWEEN 1 AND ${MAX_AMOUNT}`),
    check('discount_redemption_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);
