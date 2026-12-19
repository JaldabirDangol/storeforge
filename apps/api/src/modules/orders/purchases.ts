import { fulfillment, order, orderLine, type TenantTx } from '@storeforge/db';
import { and, desc, eq, inArray } from 'drizzle-orm';

/**
 * The newest delivered order line of this shopper for any of these variants, or undefined.
 * Guest orders count once sign-in has claimed them.
 */
export async function deliveredPurchase(
  tx: TenantTx,
  customerId: string,
  variantIds: readonly string[],
): Promise<{ variantLabel: string | null } | undefined> {
  if (variantIds.length === 0) return undefined;
  const [line] = await tx
    .select({ variantLabel: orderLine.variantLabel })
    .from(orderLine)
    .innerJoin(order, eq(order.id, orderLine.orderId))
    .innerJoin(fulfillment, eq(fulfillment.orderId, order.id))
    .where(
      and(
        eq(order.customerId, customerId),
        eq(fulfillment.status, 'delivered'),
        inArray(orderLine.variantId, [...variantIds]),
      ),
    )
    .orderBy(desc(order.createdAt))
    .limit(1);
  return line;
}
