import { Inject, Injectable } from '@nestjs/common';
import type { RefundsOwed, SalesOverview, SalesPeriod } from '@storeforge/contracts';
import {
  createTenantDb,
  fulfillment,
  order,
  payment,
  refund,
  tenantSettings,
  type TenantDb,
} from '@storeforge/db';
import { and, asc, eq, gte, isNull, ne, sql } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException } from '../../platform/http/index.js';
import { LATE_PAYMENT_REASON } from './refunds.js';
import { netTotal } from './return-refunds.js';

/** Days in each period: today and the 29 before it. */
export const PERIOD_DAYS = 30;

/**
 * The overview's key figures (roadmap task 27). Every query runs in the tenant transaction, so
 * row-level security keeps each store to its own orders. Day boundaries are worked out by
 * PostgreSQL in the store's time zone, the same way the order list's date filter does.
 */
@Injectable()
export class SalesOverviewService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  /** Refunds recorded and not yet sent back, oldest first. */
  refundsOwed(ctx: TenantContextOf): Promise<RefundsOwed> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [settings] = await tx
        .select({ currency: tenantSettings.currency })
        .from(tenantSettings);
      const currency = settings?.currency ?? 'NPR';
      const owed = and(isNull(refund.paidAt), eq(refund.currency, currency));
      const late = eq(refund.reason, LATE_PAYMENT_REASON);
      const [sum] = await tx
        .select({
          amount: sql<string>`coalesce(sum(${refund.amount}), 0)::text`,
          count: sql<number>`count(*)::int`,
          late: sql<number>`(count(*) filter (where ${late}))::int`,
        })
        .from(refund)
        .where(owed);
      const rows = await tx
        .select({ refund, number: order.number })
        .from(refund)
        .innerJoin(order, eq(order.id, refund.orderId))
        .where(owed)
        .orderBy(asc(refund.createdAt), asc(refund.id))
        .limit(10);
      return {
        count: sum?.count ?? 0,
        late: sum?.late ?? 0,
        amount: { amount: toAmount(sum?.amount ?? '0'), currency },
        items: rows.map(({ refund: r, number }) => ({
          refundId: r.id,
          orderId: r.orderId,
          orderNumber: number,
          amount: { amount: r.amount, currency: r.currency },
          reason: r.reason,
          late: r.reason === LATE_PAYMENT_REASON,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    });
  }

  overview(ctx: TenantContextOf): Promise<SalesOverview> {
    return this.tenantDb.run(ctx, async (tx) => {
      const zone = sql`${tenantSettings.timezone}`;
      const today = sql`(now() at time zone ${zone})::date`;
      const [settings] = await tx
        .select({
          currency: tenantSettings.currency,
          timezone: tenantSettings.timezone,
          today: sql<string>`${today}::text`,
          currentFrom: sql<string>`(${today} - ${PERIOD_DAYS - 1}::int)::text`,
          previousFrom: sql<string>`(${today} - ${2 * PERIOD_DAYS - 1}::int)::text`,
          previousTo: sql<string>`(${today} - ${PERIOD_DAYS}::int)::text`,
          currentStart: sql<string>`((${today} - ${PERIOD_DAYS - 1}::int)::timestamp at time zone ${zone})::text`,
          previousStart: sql<string>`((${today} - ${2 * PERIOD_DAYS - 1}::int)::timestamp at time zone ${zone})::text`,
        })
        .from(tenantSettings);
      if (!settings) {
        throw new ProblemException({
          status: 409,
          code: 'STORE_NOT_CONFIGURED',
          title: 'The store has no settings yet',
        });
      }
      const { currency } = settings;

      // Orders in another currency (a store that changed its currency) are not added up.
      const currentStart = sql`${settings.currentStart}::timestamptz`;
      const inCurrent = sql`${order.createdAt} >= ${currentStart}`;
      const [sums] = await tx
        .select({
          currentRevenue: sql<string>`coalesce(sum(${netTotal}) filter (where ${inCurrent}), 0)::text`,
          currentOrders: sql<number>`(count(*) filter (where ${inCurrent}))::int`,
          previousRevenue: sql<string>`coalesce(sum(${netTotal}) filter (where not ${inCurrent}), 0)::text`,
          previousOrders: sql<number>`(count(*) filter (where not ${inCurrent}))::int`,
        })
        .from(order)
        .where(
          and(
            ne(order.status, 'cancelled'),
            eq(order.currency, currency),
            gte(order.createdAt, sql`${settings.previousStart}::timestamptz`),
          ),
        );

      const [cash] = await tx
        .select({
          amount: sql<string>`coalesce(sum(${payment.amount}), 0)::text`,
          orders: sql<number>`count(*)::int`,
          withCourier: sql<number>`(count(${fulfillment.id}))::int`,
        })
        .from(payment)
        .innerJoin(order, eq(order.id, payment.orderId))
        .leftJoin(fulfillment, eq(fulfillment.orderId, order.id))
        .where(
          and(
            eq(payment.method, 'cod'),
            eq(payment.status, 'pending'),
            ne(order.status, 'cancelled'),
            eq(payment.currency, currency),
          ),
        );

      const period = (from: string, to: string, revenue: string, orders: number): SalesPeriod => ({
        from,
        to,
        revenue: { amount: toAmount(revenue), currency },
        orders,
        averageOrder: orders === 0 ? null : { amount: average(revenue, orders), currency },
      });
      return {
        timezone: settings.timezone,
        current: period(
          settings.currentFrom,
          settings.today,
          sums?.currentRevenue ?? '0',
          sums?.currentOrders ?? 0,
        ),
        previous: period(
          settings.previousFrom,
          settings.previousTo,
          sums?.previousRevenue ?? '0',
          sums?.previousOrders ?? 0,
        ),
        cashToCollect: {
          amount: { amount: toAmount(cash?.amount ?? '0'), currency },
          orders: cash?.orders ?? 0,
          withCourier: cash?.withCourier ?? 0,
        },
      };
    });
  }
}

/** A sum from PostgreSQL (`numeric` as text) as a safe integer. */
function toAmount(text: string): number {
  const value = Number(text);
  if (!Number.isSafeInteger(value)) throw new Error('Sales total is out of range');
  return value;
}

/** `revenue / orders`, rounded half up, in integers so no float rounding creeps in. */
export function average(revenue: string, orders: number): number {
  const total = BigInt(revenue);
  const n = BigInt(orders);
  return toAmount(((2n * total + n) / (2n * n)).toString());
}
