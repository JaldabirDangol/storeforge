import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_REPORT_DAYS,
  type OrderExportQuery,
  type ReportProduct,
  type SalesReport,
  type SalesReportQuery,
} from '@storeforge/contracts';
import {
  createTenantDb,
  fulfillment,
  order,
  orderLine,
  payment,
  product,
  productVariant,
  tenantSettings,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException, decimalAmount, toCsv } from '../../platform/http/index.js';
import { average } from './sales-overview.service.js';

const MAX_EXPORT_ORDERS = 5000;
const TOP = 10;
import { netTotal } from './return-refunds.js';

/**
 * Sales figures for a range of days, and the orders as CSV. Days are the store's own, worked out
 * by PostgreSQL as the order list and the overview do. Only orders in the store's currency are
 * added up.
 */
@Injectable()
export class ReportsService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  sales(ctx: TenantContextOf, query: SalesReportQuery): Promise<SalesReport> {
    return this.tenantDb.run(ctx, async (tx) => {
      const store = await this.store(tx);
      const { currency, timezone } = store;
      const to = query.to ?? (query.from && query.from > store.today ? query.from : store.today);
      const from = query.from ?? addDays(to, -29);
      const days = dayCount(from, to);
      if (days < 1 || days > MAX_REPORT_DAYS) {
        throw new ProblemException({
          status: 422,
          code: 'INVALID_RANGE',
          title: `Choose 1 to ${MAX_REPORT_DAYS} days`,
          errors: [{ path: 'from', code: 'invalid_range' }],
        });
      }
      const inRange = and(between(timezone, from, to), eq(order.currency, currency));
      const kept = and(inRange, sql`${order.status} <> 'cancelled'`);
      const money = (amount: number) => ({ amount, currency });
      const day = sql<string>`(${order.createdAt} at time zone ${timezone})::date::text`;

      const byDay = await tx
        .select({
          date: day,
          orders: sql<number>`(count(*) filter (where ${order.status} <> 'cancelled'))::int`,
          cancelled: sql<number>`(count(*) filter (where ${order.status} = 'cancelled'))::int`,
          revenue: sql<string>`coalesce(sum(${netTotal}) filter (where ${order.status} <> 'cancelled'), 0)::text`,
        })
        .from(order)
        .where(inRange)
        // By position: the time zone is a bound parameter, so the expressions would not match.
        .groupBy(sql`1`);
      const orders = byDay.reduce((n, d) => n + d.orders, 0);
      const cancelledOrders = byDay.reduce((n, d) => n + d.cancelled, 0);
      const revenue = byDay.reduce((n, d) => n + BigInt(d.revenue), 0n).toString();
      const dayMap = new Map(byDay.map((d) => [d.date, d]));

      // Each line's recorded share of its order's discount; in proportion on older orders.
      const share = sql`${orderLine.lineTotal}::numeric - coalesce(${orderLine.discountAmount},
        case when ${order.subtotal} = 0 then 0
          else ${order.discountAmount}::numeric * ${orderLine.lineTotal} / ${order.subtotal} end)`;
      const costed = sql`${orderLine.unitCost} is not null`;
      const [goods] = await tx
        .select({
          sales: sql<string>`round(coalesce(sum(${share}) filter (where ${costed}), 0))::text`,
          cost: sql<string>`coalesce(sum(${orderLine.unitCost}::numeric * ${orderLine.quantity}), 0)::text`,
          costedUnits: sql<number>`coalesce(sum(${orderLine.quantity}) filter (where ${costed}), 0)::int`,
          uncostedUnits: sql<number>`coalesce(sum(${orderLine.quantity}) filter (where not ${costed}), 0)::int`,
        })
        .from(orderLine)
        .innerJoin(
          order,
          and(eq(order.tenantId, orderLine.tenantId), eq(order.id, orderLine.orderId)),
        )
        .where(kept);
      const returned = await this.returnedGoods(tx, kept!);
      const sales = whole(goods?.sales ?? '0') - whole(returned.sales);
      const cost = whole(goods?.cost ?? '0') - whole(returned.cost);

      return {
        timezone,
        from,
        to,
        orders,
        revenue: money(whole(revenue)),
        averageOrder: orders === 0 ? null : money(average(revenue, orders)),
        cancelledOrders,
        cancellationRate:
          orders + cancelledOrders === 0 ? null : cancelledOrders / (orders + cancelledOrders),
        profit: {
          sales: money(sales),
          cost: money(cost),
          profit: money(sales - cost),
          costedUnits: goods?.costedUnits ?? 0,
          uncostedUnits: goods?.uncostedUnits ?? 0,
        },
        days: Array.from({ length: days }, (_, i) => {
          const date = addDays(from, i);
          const found = dayMap.get(date);
          return {
            date,
            orders: found?.orders ?? 0,
            revenue: money(whole(found?.revenue ?? '0')),
          };
        }),
        bestSellers: await this.bestSellers(tx, kept, currency),
        worstSellers: await this.worstSellers(tx, kept, currency),
      };
    });
  }

  exportOrders(ctx: TenantContextOf, query: OrderExportQuery): Promise<string> {
    return this.tenantDb.run(ctx, async (tx) => {
      const { timezone } = await this.store(tx);
      const rows = await tx
        .select({ o: order, paid: payment, shipment: fulfillment })
        .from(order)
        .innerJoin(payment, eq(payment.orderId, order.id))
        .leftJoin(fulfillment, eq(fulfillment.orderId, order.id))
        .where(
          and(
            query.status && eq(order.status, query.status),
            query.paymentMethod && eq(payment.method, query.paymentMethod),
            query.paymentStatus && eq(payment.status, query.paymentStatus),
            between(timezone, query.from, query.to),
          ),
        )
        .orderBy(asc(order.number))
        .limit(MAX_EXPORT_ORDERS + 1);
      if (rows.length > MAX_EXPORT_ORDERS) {
        throw new ProblemException({
          status: 409,
          code: 'EXPORT_TOO_LARGE',
          title: 'Too many orders to export',
          detail: `At most ${MAX_EXPORT_ORDERS}; choose a shorter range of dates.`,
        });
      }
      const ids = rows.map((r) => r.o.id);
      const lines =
        ids.length === 0
          ? []
          : await tx
              .select()
              .from(orderLine)
              .where(inArray(orderLine.orderId, ids))
              .orderBy(asc(orderLine.position));
      const items = new Map<string, string[]>();
      for (const l of lines) {
        const variant = l.variantLabel ? ` (${l.variantLabel})` : '';
        const sku = l.sku ? ` [${l.sku}]` : '';
        items.set(l.orderId, [
          ...(items.get(l.orderId) ?? []),
          `${l.quantity} x ${l.productTitle}${variant}${sku}`,
        ]);
      }
      const when = new Intl.DateTimeFormat('sv-SE', {
        timeZone: timezone,
        dateStyle: 'short',
        timeStyle: 'short',
      });
      return toCsv([
        [
          'number',
          'placed_at',
          'status',
          'fulfilment',
          'payment_method',
          'payment_status',
          'payment_reference',
          'name',
          'email',
          'phone',
          'province',
          'district',
          'municipality',
          'street',
          'landmark',
          'items',
          'currency',
          'subtotal',
          'discount_code',
          'discount',
          'delivery',
          'total',
          'courier',
          'tracking_number',
        ],
        ...rows.map(({ o, paid, shipment }) => {
          const amount = (n: number) => decimalAmount(n, o.currency);
          return [
            o.number,
            when.format(o.createdAt),
            o.status,
            shipment?.status,
            paid.method,
            paid.status,
            paid.reference,
            o.name,
            o.email,
            o.phone,
            o.province,
            o.district,
            o.municipality,
            o.street,
            o.landmark,
            (items.get(o.id) ?? []).join('; '),
            o.currency,
            amount(o.subtotal),
            o.discountCode,
            amount(o.discountAmount),
            amount(o.deliveryAmount),
            amount(o.total),
            shipment?.courier,
            shipment?.trackingNumber,
          ];
        }),
      ]);
    });
  }

  private async store(tx: TenantTx) {
    const [row] = await tx
      .select({
        currency: tenantSettings.currency,
        timezone: tenantSettings.timezone,
        today: sql<string>`(now() at time zone ${tenantSettings.timezone})::date::text`,
      })
      .from(tenantSettings);
    if (!row) {
      throw new ProblemException({
        status: 409,
        code: 'STORE_NOT_CONFIGURED',
        title: 'The store has no settings yet',
      });
    }
    return row;
  }

  /**
   * What finished returns take out of the profit figures, for lines that had a cost price: the
   * refunded value of the goods (delivery given back is not goods), and the cost of the units
   * that went back into stock. Written off units stay a cost.
   */
  private async returnedGoods(tx: TenantTx, kept: SQL): Promise<{ sales: string; cost: string }> {
    const { rows } = await tx.execute<{ sales: string; cost: string }>(sql`
      select round(coalesce(sum(
               least(f.amount, rr.items_amount)::numeric / nullif(rr.items_amount, 0)
               * (${orderLine.lineTotal}::numeric - coalesce(${orderLine.discountAmount},
                    case when ${order.subtotal} = 0 then 0
                      else ${order.discountAmount}::numeric * ${orderLine.lineTotal} / ${order.subtotal} end))
               * ri.quantity / ${orderLine.quantity}), 0))::text as sales,
             coalesce(sum(${orderLine.unitCost}::numeric * ri.quantity)
               filter (where ri.disposition = 'restock'), 0)::text as cost
        from app.return_item ri
        join app.return_request rr on rr.tenant_id = ri.tenant_id and rr.id = ri.return_id
        left join app.refund f on f.tenant_id = rr.tenant_id and f.return_id = rr.id
        join ${orderLine} on ${orderLine.tenantId} = ri.tenant_id and ${orderLine.id} = ri.order_line_id
        join ${order} on ${order.tenantId} = ${orderLine.tenantId} and ${order.id} = ${orderLine.orderId}
       where rr.status = 'completed' and ${orderLine.unitCost} is not null and ${kept}`);
    return rows[0]!;
  }

  /** By product; a line whose variant was deleted is counted under the title it was sold as. */
  private async bestSellers(
    tx: TenantTx,
    kept: SQL | undefined,
    currency: string,
  ): Promise<ReportProduct[]> {
    const units = sql<number>`sum(${orderLine.quantity})::int`;
    const sales = sql<string>`sum(${orderLine.lineTotal})::text`;
    const rows = await tx
      .select({
        productId: productVariant.productId,
        title: sql<string>`coalesce(max(${product.title}), max(${orderLine.productTitle}))`,
        units,
        sales,
      })
      .from(orderLine)
      .innerJoin(
        order,
        and(eq(order.tenantId, orderLine.tenantId), eq(order.id, orderLine.orderId)),
      )
      .leftJoin(
        productVariant,
        and(
          eq(productVariant.tenantId, orderLine.tenantId),
          eq(productVariant.id, orderLine.variantId),
        ),
      )
      .leftJoin(
        product,
        and(
          eq(product.tenantId, productVariant.tenantId),
          eq(product.id, productVariant.productId),
        ),
      )
      .where(kept)
      .groupBy(
        productVariant.productId,
        sql`case when ${productVariant.productId} is null then ${orderLine.productTitle} end`,
      )
      .orderBy(sql`3 desc`, sql`sum(${orderLine.lineTotal}) desc`, sql`2`)
      .limit(TOP);
    return rows.map((r) => ({
      productId: r.productId,
      title: r.title,
      units: r.units,
      sales: { amount: whole(r.sales), currency },
    }));
  }

  private async worstSellers(
    tx: TenantTx,
    kept: SQL | undefined,
    currency: string,
  ): Promise<ReportProduct[]> {
    const { rows } = await tx.execute<{
      id: string;
      title: string;
      units: number;
      sales: string;
    }>(sql`
      with sold as (
        select v.product_id, sum(${orderLine.quantity})::int as units,
               sum(${orderLine.lineTotal}) as sales
          from ${orderLine}
          join ${order} on ${order.tenantId} = ${orderLine.tenantId} and ${order.id} = ${orderLine.orderId}
          join ${productVariant} v on v.tenant_id = ${orderLine.tenantId} and v.id = ${orderLine.variantId}
         where ${kept}
         group by v.product_id
      )
      select ${product.id} as id, ${product.title} as title,
             coalesce(sold.units, 0) as units, coalesce(sold.sales, 0)::text as sales
        from ${product}
        left join sold on sold.product_id = ${product.id}
       where ${product.status} = 'published'
       order by 3, coalesce(sold.sales, 0), ${product.publishedAt}, ${product.id}
       limit ${TOP}`);
    return rows.map((r) => ({
      productId: r.id,
      title: r.title,
      units: r.units,
      sales: { amount: whole(r.sales), currency },
    }));
  }
}

/** Orders placed on the days `from` to `to` (either may be open) in `zone`. */
function between(zone: string, from: string | undefined, to: string | undefined) {
  return and(
    from ? sql`${order.createdAt} >= (${from}::date)::timestamp at time zone ${zone}` : undefined,
    to ? sql`${order.createdAt} < (${to}::date + 1)::timestamp at time zone ${zone}` : undefined,
  );
}

const DAY = 24 * 60 * 60 * 1000;
const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
const dayCount = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY + 1;

/** A sum from PostgreSQL (text) as a safe integer. */
function whole(text: string): number {
  const value = Number(text);
  if (!Number.isSafeInteger(value)) throw new Error('Sales total is out of range');
  return value;
}
