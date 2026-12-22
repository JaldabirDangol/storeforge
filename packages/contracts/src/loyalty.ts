import { z } from 'zod';
import { Price } from './catalog.js';

/** Loyalty points and referrals: the store's rules, and what a shopper sees of their own. */

const amount = z.number().int().min(1).max(100_000_000);
const points = z.number().int().min(0).max(1_000_000);

export const LoyaltySettings = z
  .object({
    enabled: z.boolean(),
    /** Minor units of goods (after discounts and points) that earn one point. */
    spendPerPoint: amount,
    /** Minor units one point is worth at checkout. */
    pointValue: amount,
    minRedeemPoints: points,
    /** Most of the goods total points may pay; delivery is never paid with points. */
    maxRedeemPercent: z.number().int().min(1).max(100),
    /** Days a point lasts; null never expires. */
    expiryDays: z.number().int().min(1).max(3650).nullable(),
    referralsEnabled: z.boolean(),
    /** Points for the person who shared the code. */
    referrerPoints: points,
    /** Points for the friend who used it. */
    friendPoints: points,
    /** The friend's order must be worth at least this, before delivery. */
    referralMinSubtotal: z.number().int().min(0).max(100_000_000_000),
    /** Referrals one shopper can be rewarded for. */
    referralLimit: z.number().int().min(1).max(10_000),
  })
  .meta({ id: 'LoyaltySettings' });
export type LoyaltySettings = z.infer<typeof LoyaltySettings>;

export const ReferralCode = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(/^[A-Z0-9]{8}$/, 'Enter the 8-character code'));

export const ReferralBlock = z.enum([
  'disabled',
  'sign_in',
  'unknown_code',
  'own_code',
  'not_first_order',
  'below_minimum',
]);
export type ReferralBlock = z.infer<typeof ReferralBlock>;

export const LoyaltyEntryType = z.enum([
  'earn',
  'redeem',
  'restore',
  'reverse',
  'referral',
  'expire',
  'adjust',
]);
export type LoyaltyEntryType = z.infer<typeof LoyaltyEntryType>;

export const StoreLoyalty = z
  .object({
    /** False when the store has no loyalty program; the rest is then empty. */
    enabled: z.boolean(),
    /** Points that can be spent. Below zero when spent points were taken back. */
    balance: z.number().int(),
    /** What the balance is worth; null when the store is off. */
    value: Price.nullable(),
    /** From orders not yet delivered or still inside the return window. */
    pendingPoints: z.number().int(),
    /** The next points to be lost, if any expire. */
    nextExpiry: z.object({ points: z.number().int(), at: z.iso.datetime() }).nullable(),
    /** Newest first, at most 50. */
    entries: z.array(
      z.object({
        type: LoyaltyEntryType,
        points: z.number().int(),
        /** The shopper's own order; null for referrals and expiry. */
        orderNumber: z.number().int().nullable(),
        createdAt: z.iso.datetime(),
        expiresAt: z.iso.datetime().nullable(),
      }),
    ),
    referral: z
      .object({
        /** Null until the shopper has had an order delivered. */
        code: z.string().nullable(),
        referrerPoints: z.number().int(),
        friendPoints: z.number().int(),
        minSubtotal: Price,
        rewarded: z.number().int(),
        pending: z.number().int(),
      })
      .nullable(),
  })
  .meta({ id: 'StoreLoyalty' });
export type StoreLoyalty = z.infer<typeof StoreLoyalty>;

/** What staff see of a customer's points, on the customer page. */
export const AdminLoyaltyAccount = z
  .object({
    /** False when the store has no loyalty program; the rest is then empty. */
    enabled: z.boolean(),
    balance: z.number().int(),
    /** The newest 100 entries, newest first. */
    entries: z.array(
      z.object({
        type: LoyaltyEntryType,
        points: z.number().int(),
        /** The order it came from, if any. */
        orderNumber: z.number().int().nullable(),
        /** Staff's reason; only on an `adjust`. */
        note: z.string().nullable(),
        createdAt: z.iso.datetime(),
        expiresAt: z.iso.datetime().nullable(),
      }),
    ),
  })
  .meta({ id: 'AdminLoyaltyAccount' });
export type AdminLoyaltyAccount = z.infer<typeof AdminLoyaltyAccount>;

/**
 * Body of `POST /api/v1/admin/loyalty/customers/{id}/adjust`. Points are added when positive and
 * taken off when negative; a balance is never taken below zero (422 `ADJUSTMENT_TOO_LARGE`).
 */
export const LoyaltyAdjust = z
  .object({
    points: z
      .number()
      .int()
      .min(-1_000_000)
      .max(1_000_000)
      .refine((n) => n !== 0, 'Not zero'),
    reason: z
      .string()
      .trim()
      .min(3)
      .max(300)
      .regex(/^[^\p{Cc}]*$/u, 'No control characters'),
  })
  .meta({ id: 'LoyaltyAdjust' });
export type LoyaltyAdjust = z.infer<typeof LoyaltyAdjust>;
