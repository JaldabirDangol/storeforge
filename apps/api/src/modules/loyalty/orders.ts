/**
 * How points follow orders. Nothing runs on a timer: what has become due is written the next
 * time the account is read or spent from ({@link settle}), with dates computed from the delivery,
 * and {@link syncOrder} takes back or gives back when an order is cancelled or refunded.
 *
 * Plain functions over the caller's transaction, so checkout, order cancellation and refunds can
 * call them without a module dependency on each other.
 */
import {
  OPEN_RETURN_STATUSES,
  fulfillment,
  loyaltyEntry,
  loyaltyOrder,
  order,
  orderLine,
  payment,
  referral,
  refund,
  returnItem,
  returnRequest,
  type TenantTx,
} from '@storeforge/db';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { credit, debit, expire, lockAccount } from './ledger.js';
import { ALL, fraction, partOf, restOf, type Fraction } from './rules.js';

type OrderRow = typeof order.$inferSelect;
type ReferralRow = typeof referral.$inferSelect;

const DAY = 86_400_000;
/** Points given back after a cancellation or refund last at least this long again. */
const RESTORE_GRACE_DAYS = 30;

/**
 * What was paid for the goods, delivery not included. `discountAmount` holds everything taken off
 * them: offers, the code and points.
 */
export const goodsPaid = (o: Pick<OrderRow, 'subtotal' | 'discountAmount'>) =>
  o.subtotal - o.discountAmount;

/** How much of the order's goods the shopper was given their money (or points) back for. */
async function givenBack(tx: TenantTx, row: OrderRow): Promise<Fraction> {
  if (row.status === 'cancelled') return ALL;
  const goods = goodsPaid(row);
  if (goods > 0) {
    // A return's refund counts up to the value of its items: the rest of it is delivery. A refund
    // staff made on their own counts as goods only beyond what is left of the delivery fee.
    const refunds = await tx
      .select({ amount: refund.amount, items: returnRequest.itemsAmount })
      .from(refund)
      .leftJoin(returnRequest, eq(returnRequest.id, refund.returnId))
      .where(eq(refund.orderId, row.id));
    let returned = 0;
    let other = 0;
    let delivery = row.deliveryAmount;
    for (const { amount, items } of refunds) {
      if (items === null) other += amount;
      else {
        returned += Math.min(amount, items);
        delivery -= Math.max(0, amount - items);
      }
    }
    return fraction(returned + Math.max(0, other - Math.max(0, delivery)), goods);
  }
  // Paid wholly by points or a discount: no money to compare, so the returned units decide.
  const [returned] = await tx
    .select({
      value: sql<number>`coalesce(sum(${returnItem.quantity} * ${orderLine.unitPrice}), 0)`.mapWith(
        Number,
      ),
    })
    .from(returnRequest)
    .innerJoin(returnItem, eq(returnItem.returnId, returnRequest.id))
    .innerJoin(orderLine, eq(orderLine.id, returnItem.orderLineId))
    .where(and(eq(returnRequest.orderId, row.id), eq(returnRequest.status, 'completed')));
  return fraction(returned!.value, row.subtotal);
}

/**
 * When the order's points become due: delivered, paid for, no return waiting and the return
 * window over. Null while that is not so.
 */
async function dueSince(tx: TenantTx, row: OrderRow, holdDays: number): Promise<Date | null> {
  if (row.status !== 'fulfilled') return null;
  const [shipment] = await tx.select().from(fulfillment).where(eq(fulfillment.orderId, row.id));
  if (!shipment?.deliveredAt) return null;
  const due = new Date(shipment.deliveredAt.getTime() + holdDays * DAY);
  if (due.getTime() > Date.now()) return null;
  const [paid] = await tx.select().from(payment).where(eq(payment.orderId, row.id));
  if (!paid || (paid.status !== 'paid' && paid.amount > 0)) return null;
  const [open] = await tx
    .select({ id: returnRequest.id })
    .from(returnRequest)
    .where(
      and(
        eq(returnRequest.orderId, row.id),
        inArray(returnRequest.status, [...OPEN_RETURN_STATUSES]),
      ),
    )
    .limit(1);
  return open ? null : due;
}

const expiryFrom = (from: Date, days: number | null) =>
  days === null ? null : new Date(from.getTime() + days * DAY);

async function orderRow(tx: TenantTx, orderId: string): Promise<OrderRow | undefined> {
  const [row] = await tx.select().from(order).where(eq(order.id, orderId));
  return row;
}

/** A referral is worth a reward while enough of the friend's order stays bought. */
const stillCounts = (ref: ReferralRow, row: OrderRow, back: Fraction) =>
  back.num < back.den && restOf(row.subtotal, back) >= ref.minSubtotal;

/** Writes what has become due to the shopper, and what has expired. Locks their account. */
export async function settle(tx: TenantTx, tenantId: string, customerId: string): Promise<void> {
  await lockAccount(tx, tenantId, customerId);

  const waiting = await tx
    .select()
    .from(loyaltyOrder)
    .where(and(eq(loyaltyOrder.customerId, customerId), isNull(loyaltyOrder.awardedAt)));
  for (const pending of waiting) {
    const row = await orderRow(tx, pending.orderId);
    if (!row) continue;
    const due = await dueSince(tx, row, pending.holdDays);
    if (!due) continue;
    await credit(tx, {
      tenantId,
      customerId,
      type: 'earn',
      points: restOf(pending.earnPoints, await givenBack(tx, row)),
      orderId: row.id,
      expiresAt: expiryFrom(due, pending.expiryDays),
    });
    await tx
      .update(loyaltyOrder)
      .set({ awardedAt: new Date() })
      .where(eq(loyaltyOrder.orderId, row.id));
  }

  const referrals = await tx
    .select()
    .from(referral)
    .where(
      and(
        isNull(referral.voidedAt),
        or(
          and(eq(referral.referrerId, customerId), isNull(referral.referrerAwardedAt)),
          and(eq(referral.friendId, customerId), isNull(referral.friendAwardedAt)),
        ),
      ),
    );
  for (const ref of referrals) {
    const row = await orderRow(tx, ref.orderId);
    if (!row) continue;
    const due = await dueSince(tx, row, ref.holdDays);
    if (!due || !stillCounts(ref, row, await givenBack(tx, row))) continue;
    const referrer = ref.referrerId === customerId;
    await credit(tx, {
      tenantId,
      customerId,
      type: 'referral',
      points: referrer ? ref.referrerPoints : ref.friendPoints,
      orderId: row.id,
      expiresAt: expiryFrom(due, ref.expiryDays),
    });
    await tx
      .update(referral)
      .set(referrer ? { referrerAwardedAt: new Date() } : { friendAwardedAt: new Date() })
      .where(eq(referral.id, ref.id));
  }

  await expire(tx, tenantId, customerId);
}

/** The points this order's entries of these types add up to, for one shopper. */
async function sumFor(
  tx: TenantTx,
  customerId: string,
  orderId: string,
  types: ('earn' | 'redeem' | 'restore' | 'reverse' | 'referral')[],
): Promise<number> {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${loyaltyEntry.points}), 0)`.mapWith(Number) })
    .from(loyaltyEntry)
    .where(
      and(
        eq(loyaltyEntry.customerId, customerId),
        eq(loyaltyEntry.orderId, orderId),
        inArray(loyaltyEntry.type, types),
      ),
    );
  return row!.total;
}

/**
 * Brings the points of an order in line with what has been cancelled or refunded: spent points
 * come back, earned ones are taken back, and a referral whose order no longer counts is undone.
 * Safe to call any number of times. Call it in the transaction that changes the order.
 */
export async function syncOrder(tx: TenantTx, orderId: string): Promise<void> {
  const row = await orderRow(tx, orderId);
  if (!row) return;
  const [pending] = await tx.select().from(loyaltyOrder).where(eq(loyaltyOrder.orderId, orderId));
  const [ref] = await tx.select().from(referral).where(eq(referral.orderId, orderId));
  const spenders = await tx
    .selectDistinct({ customerId: loyaltyEntry.customerId })
    .from(loyaltyEntry)
    .where(and(eq(loyaltyEntry.orderId, orderId), eq(loyaltyEntry.type, 'redeem')));
  const ids = new Set(
    [
      pending?.customerId,
      ref?.referrerId,
      ref?.friendId,
      ...spenders.map((s) => s.customerId),
    ].filter((id): id is string => typeof id === 'string'),
  );
  if (ids.size === 0 && !ref) return;
  const { tenantId } = row;
  // Always in the same order, so two orders cannot wait for each other's accounts.
  for (const id of [...ids].sort()) {
    await lockAccount(tx, tenantId, id);
    await expire(tx, tenantId, id);
  }
  const back = await givenBack(tx, row);

  for (const { customerId } of spenders) {
    const [spent] = await tx
      .select()
      .from(loyaltyEntry)
      .where(
        and(
          eq(loyaltyEntry.customerId, customerId),
          eq(loyaltyEntry.orderId, orderId),
          eq(loyaltyEntry.type, 'redeem'),
        ),
      );
    const target = partOf(-spent!.points, back);
    const restored = await sumFor(tx, customerId, orderId, ['restore']);
    const grace = new Date(Date.now() + RESTORE_GRACE_DAYS * DAY);
    await credit(tx, {
      tenantId,
      customerId,
      type: 'restore',
      points: target - restored,
      orderId,
      expiresAt: spent!.expiresAt && (spent!.expiresAt > grace ? spent!.expiresAt : grace),
    });
  }

  // Re-read under the lock: it may have been awarded while this waited.
  const [earning] = await tx.select().from(loyaltyOrder).where(eq(loyaltyOrder.orderId, orderId));
  if (earning?.awardedAt) {
    const { customerId } = earning;
    const held = await sumFor(tx, customerId, orderId, ['earn', 'reverse']);
    await debit(tx, {
      tenantId,
      customerId,
      type: 'reverse',
      points: held - restOf(earning.earnPoints, back),
      orderId,
    });
  }

  const [current] = await tx.select().from(referral).where(eq(referral.orderId, orderId));
  if (current && !current.voidedAt && !stillCounts(current, row, back)) {
    await tx.update(referral).set({ voidedAt: new Date() }).where(eq(referral.id, current.id));
    for (const customerId of [current.referrerId, current.friendId]) {
      if (!customerId) continue;
      await debit(tx, {
        tenantId,
        customerId,
        type: 'referral',
        points: await sumFor(tx, customerId, orderId, ['referral']),
        orderId,
      });
    }
  }
}
