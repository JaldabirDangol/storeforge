/**
 * Loyalty at checkout: points as a discount source of the price evaluation, what an order will
 * earn, and a friend's referral code. Delivery is never part of any of it.
 */
import type { CheckoutQuote, ReferralBlock } from '@storeforge/contracts';
import {
  customer,
  customerAddress,
  fulfillment,
  loyaltyAccount,
  loyaltyOrder,
  order,
  referral,
  returnPolicy,
  type TenantTx,
} from '@storeforge/db';
import type { DiscountSource } from '../promotions/index.js';
import { and, count, eq, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { balanceOf, debit, lockAccount } from './ledger.js';
import { settle, syncOrder } from './orders.js';
import * as problems from './problems.js';
import { programOf, referralsOn } from './program.js';
import { canRedeem, earnedPoints, maxRedeemable } from './rules.js';

/** The `kind` of the points entry among an order's discounts. */
export const POINTS_SOURCE = 'loyalty';

/** The checkout or quote request's own field. */
const requestedPoints = (request: object) => (request as { redeemPoints?: number }).redeemPoints;

/**
 * Points as one of the price evaluation's discount sources: taken off after offers and the code,
 * never off delivery. The amount becomes part of the order's discount, shared over its lines.
 */
export const pointsSource: DiscountSource = {
  key: POINTS_SOURCE,
  async quote(tx, { customerId, request, amount }) {
    const points = requestedPoints(request);
    if (points === undefined || !customerId) return null;
    const program = await programOf(tx);
    if (!program.enabled) return null;
    if (!canRedeem(points, await balanceOf(tx, customerId), amount, program)) return null;
    return { name: `${points} points`, amount: points * program.pointValue };
  },
  async redeem(tx, { tenantId, customerId, request, orderId }) {
    const points = requestedPoints(request)!;
    await lockAccount(tx, tenantId, customerId!);
    await settle(tx, tenantId, customerId!);
    // Another order may have spent them since the price was worked out.
    if ((await balanceOf(tx, customerId!)) < points) throw problems.notRedeemable();
    await debit(tx, { tenantId, customerId: customerId!, type: 'redeem', points, orderId });
  },
  release: (tx, orderId) => syncOrder(tx, orderId),
};

/** Throws 422 when points were asked for and the price does not take them off. */
export function redeemedPointsMissing(
  requested: number | undefined,
  price: { applied: readonly { kind: string }[] },
): void {
  if (requested !== undefined && !price.applied.some((a) => a.kind === POINTS_SOURCE)) {
    throw problems.notRedeemable();
  }
}

export interface LoyaltyQuote {
  loyalty: CheckoutQuote['loyalty'];
  referral: CheckoutQuote['referral'];
}

/** The quote's part, after the price evaluation. The shopper's points must be settled already. */
export async function quoteLoyalty(
  tx: TenantTx,
  input: {
    shopper: { customerId: string; email: string | null } | null;
    price: {
      subtotal: number;
      discount: number;
      applied: readonly { kind: string; amount: number }[];
    };
    subtotal: number;
    currency: string;
    redeemPoints?: number | undefined;
    referralCode?: string | undefined;
  },
): Promise<LoyaltyQuote> {
  const { shopper, price, referralCode: code } = input;
  const program = await programOf(tx);
  let found: LoyaltyQuote['referral'] = null;
  if (code) {
    const refused: ReferralBlock | null = !referralsOn(program)
      ? 'disabled'
      : !shopper
        ? 'sign_in'
        : (await checkReferral(tx, { ...shopper, code, subtotal: input.subtotal })).refused;
    found = { code, refused };
  }
  if (!program.enabled || !shopper) return { loyalty: null, referral: found };
  const balance = await balanceOf(tx, shopper.customerId);
  const taken = price.applied.find((a) => a.kind === POINTS_SOURCE)?.amount ?? 0;
  const goods = price.subtotal - price.discount;
  return {
    referral: found,
    loyalty: {
      balance,
      maxPoints: maxRedeemable(balance, goods + taken, program),
      points: taken > 0 ? input.redeemPoints! : 0,
      amount: { amount: taken, currency: input.currency },
      earnPoints: earnedPoints(goods, program.spendPerPoint),
    },
  };
}

export interface PlacedOrder {
  tenantId: string;
  orderId: string;
  /** Null for a guest, who earns nothing. */
  customerId: string | null;
  subtotal: number;
  /** Goods after every discount, points included. */
  goods: number;
  referralCode?: string | undefined;
  contact: Contact;
}

/**
 * Notes what the order will earn and takes the referral, inside the checkout transaction, after
 * the order row is written. A code that does not qualify is ignored: the order is never refused
 * over it, and the shopper is not told which check failed.
 */
export async function recordLoyalty(tx: TenantTx, placed: PlacedOrder): Promise<void> {
  const { tenantId, orderId, customerId } = placed;
  if (!customerId) return;
  const program = await programOf(tx);
  if (!program.enabled) return;
  await lockAccount(tx, tenantId, customerId);

  const [policy] = await tx.select().from(returnPolicy);
  const terms = {
    holdDays: policy?.enabled ? policy.windowDays : 0,
    expiryDays: program.expiryDays,
  };
  await tx.insert(loyaltyOrder).values({
    tenantId,
    orderId,
    customerId,
    earnPoints: earnedPoints(placed.goods, program.spendPerPoint),
    ...terms,
  });

  if (!placed.referralCode || !referralsOn(program)) return;
  const { refused, referrerId } = await checkReferral(tx, {
    customerId,
    email: placed.contact.email,
    code: placed.referralCode,
    subtotal: placed.subtotal,
    orderId,
  });
  if (refused || !referrerId) return;
  // Locked, so two friends cannot both take the last place under the limit.
  await lockAccount(tx, tenantId, referrerId);
  const [used] = await tx
    .select({ total: count() })
    .from(referral)
    .where(and(eq(referral.referrerId, referrerId), isNull(referral.voidedAt)));
  if (used!.total >= program.referralLimit) return;
  if (await sharesContact(tx, referrerId, placed.contact)) return;
  if (await phoneOrderedBefore(tx, placed.contact.phone, orderId)) return;
  await tx
    .insert(referral)
    .values({
      tenantId,
      referrerId,
      friendId: customerId,
      orderId,
      referrerPoints: program.referrerPoints,
      friendPoints: program.friendPoints,
      minSubtotal: program.referralMinSubtotal,
      phoneKey: hashed(phoneKey(placed.contact.phone)),
      addressKey: hashed(addressKey(placed.contact)),
      ...terms,
    })
    // The same friend, phone or address was rewarded already.
    .onConflictDoNothing();
}

interface Address {
  province: string;
  district: string;
  municipality: string;
  street: string;
  landmark?: string | null | undefined;
}

export interface Contact extends Address {
  email: string;
  phone: string;
}

/** The last ten digits, so `+977 98...` and `98...` are one number. */
export const phoneKey = (phone: string) => phone.replace(/\D/g, '').slice(-10);

/** Letters and digits only, so spacing, case and punctuation do not make a new address. */
export const addressKey = (a: Address) =>
  [a.province, a.district, a.municipality, a.street, a.landmark ?? '']
    .map((part) =>
      part
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]/gu, ''),
    )
    .join('|');

const hashed = (value: string) => createHash('sha256').update(value).digest('hex');

const samePhone = (column: typeof order.phone, phone: string): SQL =>
  sql`right(regexp_replace(${column}, '[^0-9]', '', 'g'), 10) = ${phoneKey(phone)}`;

async function phoneOrderedBefore(tx: TenantTx, phone: string, except: string): Promise<boolean> {
  const [earlier] = await tx
    .select({ id: order.id })
    .from(order)
    .where(and(ne(order.id, except), ne(order.status, 'cancelled'), samePhone(order.phone, phone)))
    .limit(1);
  return earlier !== undefined;
}

/** Whether the friend's email, phone or address is one the referrer has used. */
async function sharesContact(tx: TenantTx, referrerId: string, friend: Contact): Promise<boolean> {
  const [account] = await tx.select().from(customer).where(eq(customer.id, referrerId));
  const orders = await tx.select().from(order).where(eq(order.customerId, referrerId));
  const saved = await tx
    .select()
    .from(customerAddress)
    .where(eq(customerAddress.customerId, referrerId));
  const phones = [
    account?.phone,
    account?.loginPhone,
    ...[...orders, ...saved].map((r) => r.phone),
  ];
  const emails = [account?.email, ...orders.map((o) => o.email.toLowerCase())];
  const phone = phoneKey(friend.phone);
  const address = addressKey(friend);
  return (
    emails.includes(friend.email.toLowerCase()) ||
    phones.some((p) => p && phoneKey(p) === phone) ||
    [...orders, ...saved].some((r) => addressKey(r) === address)
  );
}

/** Whether the shopper has had an order delivered: needed before their code works. */
export async function hasDeliveredOrder(tx: TenantTx, customerId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: order.id })
    .from(order)
    .innerJoin(fulfillment, eq(fulfillment.orderId, order.id))
    .where(and(eq(order.customerId, customerId), eq(fulfillment.status, 'delivered')))
    .limit(1);
  return row !== undefined;
}

/** The checks that need no delivery details, so the quote and the order agree on them. */
async function checkReferral(
  tx: TenantTx,
  input: {
    customerId: string;
    email: string | null;
    code: string;
    subtotal: number;
    /** The order being placed, which does not count as an earlier one. */
    orderId?: string;
  },
): Promise<{ refused: ReferralBlock | null; referrerId: string | null }> {
  const refuse = (refused: ReferralBlock) => ({ refused, referrerId: null });
  const program = await programOf(tx);
  const [owner] = await tx
    .select({ customerId: loyaltyAccount.customerId })
    .from(loyaltyAccount)
    .where(eq(loyaltyAccount.referralCode, input.code));
  if (!owner) return refuse('unknown_code');
  if (owner.customerId === input.customerId) return refuse('own_code');
  if (!(await hasDeliveredOrder(tx, owner.customerId))) return refuse('unknown_code');
  const [earlier] = await tx
    .select({ id: order.id })
    .from(order)
    .where(
      and(
        input.orderId ? ne(order.id, input.orderId) : undefined,
        ne(order.status, 'cancelled'),
        or(
          eq(order.customerId, input.customerId),
          input.email ? eq(sql`lower(${order.email})`, input.email.toLowerCase()) : undefined,
        ),
      ),
    )
    .limit(1);
  if (earlier) return refuse('not_first_order');
  if (input.subtotal < program.referralMinSubtotal) return refuse('below_minimum');
  return { refused: null, referrerId: owner.customerId };
}
