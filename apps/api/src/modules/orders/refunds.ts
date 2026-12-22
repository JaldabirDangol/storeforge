import { order, payment, refund, type TenantTx } from '@storeforge/db';
import { eq, sql } from 'drizzle-orm';
import { ProblemException } from '../../platform/http/index.js';
import { syncLoyalty } from '../loyalty/index.js';

/** The reason of a refund for money that arrived after its order was cancelled. */
export const LATE_PAYMENT_REASON = 'Paid after the order was cancelled';

export interface RefundInput {
  tenantId: string;
  orderId: string;
  /** Minor units of the order's currency. */
  amount: number;
  /** The staff member, or null for the shopper or the system. */
  actorUserId: string | null;
  reason?: string | null;
  /** Set when the refund is a return's: at most one for each return. */
  returnId?: string;
}

/** What was paid for the order and is not yet owed back. Zero for an unpaid order. */
export async function refundableAmount(tx: TenantTx, orderId: string): Promise<number> {
  const [paid] = await tx.select().from(payment).where(eq(payment.orderId, orderId));
  if (paid?.status !== 'paid') return 0;
  const [owed] = await tx
    .select({ total: sql<number>`coalesce(sum(${refund.amount}), 0)`.mapWith(Number) })
    .from(refund)
    .where(eq(refund.orderId, orderId));
  return Math.max(0, paid.amount - owed!.total);
}

/**
 * Records money owed back to the shopper, inside the caller's transaction. It locks the order, so
 * the refunds of one order can never add up to more than was paid. It does not send anything:
 * staff do that, through the provider (`RefundService.send`) or by hand.
 */
export async function requestRefund(
  tx: TenantTx,
  { tenantId, orderId, amount, actorUserId, reason, returnId }: RefundInput,
): Promise<string> {
  const [row] = await tx
    .select({ currency: order.currency })
    .from(order)
    .where(eq(order.id, orderId))
    .for('update');
  if (!row) {
    throw new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Order not found' });
  }
  const most = await refundableAmount(tx, orderId);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > most) {
    throw new ProblemException({
      status: 422,
      code: 'REFUND_TOO_LARGE',
      title: 'More than can be refunded',
      detail: 'A refund cannot exceed what was paid and is not yet owed back.',
      errors: [{ path: 'amount', code: 'too_big' }],
    });
  }
  const [made] = await tx
    .insert(refund)
    .values({
      tenantId,
      orderId,
      amount,
      currency: row.currency,
      createdByUserId: actorUserId,
      reason: reason ?? null,
      returnId: returnId ?? null,
    })
    .returning({ id: refund.id });
  await syncLoyalty(tx, orderId);
  return made!.id;
}
