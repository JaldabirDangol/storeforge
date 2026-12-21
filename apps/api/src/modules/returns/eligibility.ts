import { fulfillment, order, returnPolicy, returnRequest, type TenantTx } from '@storeforge/db';
import { and, eq, gt } from 'drizzle-orm';
import { createHash } from 'node:crypto';

const DAY = 24 * 60 * 60 * 1000;
/** How long the link in the order confirmation works (authentication.md, guest checkout). */
export const ORDER_ACCESS_MS = 30 * DAY;

export const hashOrderToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function policyOf(tx: TenantTx): Promise<{ enabled: boolean; windowDays: number }> {
  const [row] = await tx.select().from(returnPolicy);
  return { enabled: row?.enabled ?? false, windowDays: row?.windowDays ?? 7 };
}

/** When the return window of a delivered order closes; null before delivery. */
export async function windowEnd(
  tx: TenantTx,
  orderId: string,
  windowDays: number,
): Promise<Date | null> {
  const [shipment] = await tx
    .select({ deliveredAt: fulfillment.deliveredAt })
    .from(fulfillment)
    .where(eq(fulfillment.orderId, orderId));
  const delivered = shipment?.deliveredAt;
  return delivered ? new Date(delivered.getTime() + windowDays * DAY) : null;
}

/**
 * The order a guest's link opens, or undefined. The link works for 30 days after the order, and
 * longer only while it is needed for a return: while the window is open, and for 30 days after a
 * return last changed.
 */
export async function orderByToken(
  tx: TenantTx,
  orderId: string,
  token: string,
): Promise<typeof order.$inferSelect | undefined> {
  const [row] = await tx
    .select()
    .from(order)
    .where(and(eq(order.id, orderId), eq(order.accessTokenHash, hashOrderToken(token))));
  if (!row) return undefined;
  const now = Date.now();
  if (row.createdAt.getTime() > now - ORDER_ACCESS_MS) return row;
  const { enabled, windowDays } = await policyOf(tx);
  const end = enabled ? await windowEnd(tx, orderId, windowDays) : null;
  if (end && end.getTime() > now) return row;
  const [recent] = await tx
    .select({ id: returnRequest.id })
    .from(returnRequest)
    .where(
      and(
        eq(returnRequest.orderId, orderId),
        gt(returnRequest.updatedAt, new Date(now - ORDER_ACCESS_MS)),
      ),
    )
    .limit(1);
  return recent ? row : undefined;
}
