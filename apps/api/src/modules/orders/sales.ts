import { order, orderLine, productVariant, type TenantTx } from '@storeforge/db';
import { and, desc, eq, gte, inArray, ne, sql } from 'drizzle-orm';

/**
 * What was sold, for the recommendations. {@link unitsSold} and {@link boughtTogether} also run in
 * the worker, whose role sees only the columns used here (migration 0031): which products an
 * order had and when, never whose it was.
 */

const counted = ne(order.status, 'cancelled');

export interface UnitsSold {
  productId: string;
  /** Units since each of the given moments, in the same order. */
  units: number[];
}

/** Units of each product since each of `since`; the first must be the earliest. */
export async function unitsSold(tx: TenantTx, since: readonly Date[]): Promise<UnitsSold[]> {
  const windows = since.map(
    (from) =>
      sql`coalesce(sum(${orderLine.quantity}) filter (where ${order.createdAt} >= ${from.toISOString()}::timestamptz), 0)::int`,
  );
  return tx
    .select({
      productId: productVariant.productId,
      units: sql<number[]>`array[${sql.join(windows, sql`, `)}]`,
    })
    .from(orderLine)
    .innerJoin(order, and(eq(order.tenantId, orderLine.tenantId), eq(order.id, orderLine.orderId)))
    .innerJoin(
      productVariant,
      and(
        eq(productVariant.tenantId, orderLine.tenantId),
        eq(productVariant.id, orderLine.variantId),
      ),
    )
    .where(and(counted, gte(order.createdAt, since[0]!)))
    .groupBy(productVariant.productId);
}

export interface BoughtTogether {
  productId: string;
  otherId: string;
  orders: number;
  /** 0 to 1: shared orders against how often each is ordered (cosine). */
  strength: number;
}

/** For each product, the ones most often in the same order, in both directions. */
export async function boughtTogether(
  tx: TenantTx,
  opts: { since: Date; minOrders: number; perProduct: number; maxOrderProducts: number },
): Promise<BoughtTogether[]> {
  const { rows } = await tx.execute<{
    product_id: string;
    other_id: string;
    orders: number;
    strength: number;
  }>(sql`
    with bought as materialized (
      select distinct l.order_id, v.product_id
        from ${orderLine} l
        join ${order} o on o.tenant_id = l.tenant_id and o.id = l.order_id
        join ${productVariant} v on v.tenant_id = l.tenant_id and v.id = l.variant_id
       where o.status <> 'cancelled' and o.created_at >= ${opts.since.toISOString()}::timestamptz
    ), several as materialized (
      select order_id from bought group by order_id
      having count(*) between 2 and ${opts.maxOrderProducts}
    ), basket as materialized (
      select b.order_id, b.product_id from bought b join several using (order_id)
    ), sold as (
      select product_id, count(*) as n from bought group by product_id
    ), pairs as (
      select a.product_id, b.product_id as other_id, count(*)::int as orders
        from basket a join basket b using (order_id)
       where a.product_id <> b.product_id
       group by 1, 2 having count(*) >= ${opts.minOrders}
    ), ranked as (
      select p.*, p.orders / sqrt(s.n::float8 * t.n) as strength,
             row_number() over (partition by p.product_id
               order by p.orders / sqrt(s.n::float8 * t.n) desc, p.orders desc, p.other_id) as place
        from pairs p join sold s on s.product_id = p.product_id join sold t on t.product_id = p.other_id
    )
    select product_id, other_id, orders, strength from ranked where place <= ${opts.perProduct}`);
  return rows.map((r) => ({
    productId: r.product_id,
    otherId: r.other_id,
    orders: r.orders,
    strength: Math.min(1, r.strength),
  }));
}

/** What a customer ordered since `since`, newest first. Cancelled orders are left out. */
export function orderedByCustomer(tx: TenantTx, customerId: string, since: Date, limit: number) {
  return tx
    .select({ variantId: orderLine.variantId, at: order.createdAt })
    .from(order)
    .innerJoin(
      orderLine,
      and(eq(orderLine.tenantId, order.tenantId), eq(orderLine.orderId, order.id)),
    )
    .where(and(eq(order.customerId, customerId), counted, gte(order.createdAt, since)))
    .orderBy(desc(order.createdAt))
    .limit(limit);
}

/** The lines of one order that still name a variant. */
export async function linesOfOrder(
  tx: TenantTx,
  orderId: string,
): Promise<{ id: string; variantId: string }[]> {
  const rows = await tx
    .select({ id: orderLine.id, variantId: orderLine.variantId })
    .from(orderLine)
    .where(eq(orderLine.orderId, orderId));
  return rows.flatMap((r) => (r.variantId ? [{ id: r.id, variantId: r.variantId }] : []));
}

/** What these order lines came to; those of cancelled orders are missing. */
export async function lineTotals(
  tx: TenantTx,
  lineIds: readonly string[],
): Promise<Map<string, { amount: number; currency: string }>> {
  if (lineIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: orderLine.id, amount: orderLine.lineTotal, currency: order.currency })
    .from(orderLine)
    .innerJoin(order, and(eq(order.tenantId, orderLine.tenantId), eq(order.id, orderLine.orderId)))
    .where(and(inArray(orderLine.id, [...lineIds]), counted));
  return new Map(rows.map((r) => [r.id, { amount: r.amount, currency: r.currency }]));
}
