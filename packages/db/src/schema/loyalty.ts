import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { customer } from './customers.js';
import { order } from './orders.js';
import { tenantTable } from './tenant-table.js';

/**
 * Loyalty points and referrals. Points belong to a signed-in shopper. The ledger (`loyalty_entry`)
 * is append-only apart from `remaining`, the unspent part of a credit; a balance is the sum of its
 * entries. Rows of a shopper are deleted when the account is.
 */

export const LOYALTY_ENTRY_TYPES = [
  'earn',
  'redeem',
  'restore',
  'reverse',
  'referral',
  'expire',
  'adjust',
] as const;
export type LoyaltyEntryType = (typeof LOYALTY_ENTRY_TYPES)[number];

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => at('created_at').notNull().defaultNow();
const count = (name: string) => bigint(name, { mode: 'number' }).notNull();

/** One row per store, created on the first save. No row means loyalty and referrals are off. */
export const loyaltyProgram = tenantTable(
  'loyalty_program',
  {
    enabled: boolean('enabled').notNull().default(false),
    /** Minor units of goods that earn one point. */
    spendPerPoint: count('spend_per_point'),
    /** Minor units one point is worth at checkout. */
    pointValue: count('point_value'),
    minRedeemPoints: count('min_redeem_points'),
    /** How much of the goods total (never delivery) points may pay. */
    maxRedeemPercent: integer('max_redeem_percent').notNull(),
    /** Days a point lasts from the day it is earned; NULL never expires. */
    expiryDays: integer('expiry_days'),
    referralsEnabled: boolean('referrals_enabled').notNull().default(false),
    referrerPoints: count('referrer_points'),
    friendPoints: count('friend_points'),
    referralMinSubtotal: count('referral_min_subtotal'),
    /** Referrals one shopper can be rewarded for. */
    referralLimit: integer('referral_limit').notNull(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'loyalty_program_pkey', columns: [t.tenantId] }),
    check(
      'loyalty_program_values_check',
      sql`${t.spendPerPoint} >= 1 AND ${t.pointValue} >= 1 AND ${t.minRedeemPoints} >= 0 AND ${t.maxRedeemPercent} BETWEEN 1 AND 100 AND (${t.expiryDays} IS NULL OR ${t.expiryDays} BETWEEN 1 AND 3650) AND ${t.referrerPoints} >= 0 AND ${t.friendPoints} >= 0 AND ${t.referralMinSubtotal} >= 0 AND ${t.referralLimit} >= 1`,
    ),
  ],
);

/** A shopper's points account: their referral code, and the row every ledger change locks. */
export const loyaltyAccount = tenantTable(
  'loyalty_account',
  {
    customerId: uuid('customer_id').notNull(),
    referralCode: text('referral_code').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'loyalty_account_pkey', columns: [t.tenantId, t.customerId] }),
    unique('loyalty_account_code_key').on(t.tenantId, t.referralCode),
    foreignKey({
      name: 'loyalty_account_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }).onDelete('cascade'),
  ],
);

export const loyaltyEntry = tenantTable(
  'loyalty_entry',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    customerId: uuid('customer_id').notNull(),
    type: text('type').$type<LoyaltyEntryType>().notNull(),
    points: count('points'),
    /** The unspent part of a credit; 0 on a debit. */
    remaining: count('remaining'),
    /** When the unspent part is lost. On a `redeem`, the earliest of what it spent. */
    expiresAt: at('expires_at'),
    /** The order it came from; on a `referral`, the friend's order. */
    orderId: uuid('order_id'),
    /** Why staff adjusted the balance (`adjust` only). */
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'loyalty_entry_pkey', columns: [t.tenantId, t.id] }),
    index('loyalty_entry_customer_idx').on(t.tenantId, t.customerId, t.createdAt),
    index('loyalty_entry_order_idx').on(t.tenantId, t.orderId),
    foreignKey({
      name: 'loyalty_entry_account_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [loyaltyAccount.tenantId, loyaltyAccount.customerId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'loyalty_entry_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check(
      'loyalty_entry_type_check',
      sql`${t.type} IN ('earn', 'redeem', 'restore', 'reverse', 'referral', 'expire', 'adjust')`,
    ),
    check(
      'loyalty_entry_points_check',
      sql`${t.points} <> 0 AND ${t.remaining} >= 0 AND ${t.remaining} <= greatest(${t.points}, 0)`,
    ),
  ],
);

/** What a signed-in shopper's order will earn, fixed when it was placed. */
export const loyaltyOrder = tenantTable(
  'loyalty_order',
  {
    orderId: uuid('order_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    earnPoints: count('earn_points'),
    /** Days after delivery before the points are given: the return window at the time. */
    holdDays: integer('hold_days').notNull(),
    expiryDays: integer('expiry_days'),
    awardedAt: at('awarded_at'),
  },
  (t) => [
    primaryKey({ name: 'loyalty_order_pkey', columns: [t.tenantId, t.orderId] }),
    index('loyalty_order_customer_idx').on(t.tenantId, t.customerId),
    foreignKey({
      name: 'loyalty_order_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    foreignKey({
      name: 'loyalty_order_account_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [loyaltyAccount.tenantId, loyaltyAccount.customerId],
    }).onDelete('cascade'),
    check('loyalty_order_values_check', sql`${t.earnPoints} >= 0 AND ${t.holdDays} >= 0`),
  ],
);

/**
 * A friend's first order placed with someone's code. Both are rewarded once it is delivered and
 * past its return window. A side whose account was deleted is NULL.
 */
export const referral = tenantTable(
  'referral',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    referrerId: uuid('referrer_id'),
    friendId: uuid('friend_id'),
    orderId: uuid('order_id').notNull(),
    referrerPoints: count('referrer_points'),
    friendPoints: count('friend_points'),
    minSubtotal: count('min_subtotal'),
    holdDays: integer('hold_days').notNull(),
    expiryDays: integer('expiry_days'),
    referrerAwardedAt: at('referrer_awarded_at'),
    friendAwardedAt: at('friend_awarded_at'),
    /** The order was cancelled or given back. */
    voidedAt: at('voided_at'),
    /** SHA-256 of the friend's phone and address: each is rewarded once. */
    phoneKey: text('phone_key'),
    addressKey: text('address_key'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'referral_pkey', columns: [t.tenantId, t.id] }),
    unique('referral_order_key').on(t.tenantId, t.orderId),
    index('referral_referrer_idx').on(t.tenantId, t.referrerId),
    uniqueIndex('referral_friend_key')
      .on(t.tenantId, t.friendId)
      .where(sql`${t.voidedAt} IS NULL`),
    uniqueIndex('referral_phone_key')
      .on(t.tenantId, t.phoneKey)
      .where(sql`${t.voidedAt} IS NULL`),
    uniqueIndex('referral_address_key')
      .on(t.tenantId, t.addressKey)
      .where(sql`${t.voidedAt} IS NULL`),
    foreignKey({
      name: 'referral_referrer_fk',
      columns: [t.tenantId, t.referrerId],
      foreignColumns: [customer.tenantId, customer.id],
    }),
    foreignKey({
      name: 'referral_friend_fk',
      columns: [t.tenantId, t.friendId],
      foreignColumns: [customer.tenantId, customer.id],
    }),
    foreignKey({
      name: 'referral_order_fk',
      columns: [t.tenantId, t.orderId],
      foreignColumns: [order.tenantId, order.id],
    }),
    check(
      'referral_values_check',
      sql`${t.referrerPoints} >= 0 AND ${t.friendPoints} >= 0 AND ${t.holdDays} >= 0 AND ${t.referrerId} IS DISTINCT FROM ${t.friendId} OR ${t.referrerId} IS NULL`,
    ),
  ],
);
