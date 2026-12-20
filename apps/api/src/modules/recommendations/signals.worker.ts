import { Logger, type LoggerService } from '@nestjs/common';
import {
  createDb,
  createTenantDb,
  organization,
  productPair,
  productSignal,
  shopperEvent,
  shopperProfile,
  type TenantTx,
} from '@storeforge/db';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { describeFailure } from '../../platform/mail/index.js';
import { boughtTogether, unitsSold } from '../orders/index.js';
import { RECOMMENDATION_CONFIG as CONFIG } from './config.js';

const DAY = 24 * 60 * 60 * 1000;

/** How much a product is asked for now against what is usual for it; 0 when it is not rising. */
export function trendOf(recent: number, usual: number): number {
  const { recentDays, usualDays, least, maxRise } = CONFIG.trending;
  const expected = (usual / usualDays) * recentDays;
  if (recent < least || recent <= expected) return 0;
  return recent * Math.min(maxRise, recent / Math.max(1, expected));
}

/** Units sold, the recent ones counting more. */
export const salesOf = (recent: number, older: number): number =>
  recent + CONFIG.sales.olderWeight * older;

/**
 * The slow half of the recommendations, run in the worker: every store's trends, sales and pairs
 * are recounted from orders and activity, and old activity is deleted. It only ever replaces
 * figures that can be counted again, so a failed round is simply repeated by the next one.
 */
export class SignalsWorker {
  private readonly db;
  private readonly tenantDb;
  private readonly pairsAt = new Map<string, number>();
  private stopping = false;
  private wake: (() => void) | undefined;
  private loop: Promise<void> | undefined;

  constructor(
    pool: pg.Pool,
    private readonly logger: Pick<LoggerService, 'log' | 'error'> = new Logger('Recommendations'),
  ) {
    this.db = createDb(pool);
    this.tenantDb = createTenantDb(pool);
  }

  start(): void {
    this.loop ??= this.run();
  }

  /** Finishes the store being counted, and resolves when idle. */
  async stop(): Promise<void> {
    this.stopping = true;
    this.wake?.();
    await this.loop;
  }

  /** One round over all stores. One store's failure does not keep the others waiting. */
  async runOnce(now = Date.now()): Promise<void> {
    const stores = await this.db.select({ id: organization.id }).from(organization);
    for (const { id } of stores) {
      if (this.stopping) return;
      try {
        const started = performance.now();
        await this.refresh(id, now);
        const ms = Math.round(performance.now() - started);
        if (ms > 5_000)
          this.logger.log({ msg: 'recommendation figures took long', tenantId: id, ms });
      } catch (err) {
        const error = describeFailure(err, []);
        this.logger.error({ msg: 'recommendation figures failed', tenantId: id, error });
      }
    }
  }

  private async refresh(tenantId: string, now: number): Promise<void> {
    // Two workers at once would do the same work twice and wait for each other's rows.
    const alone = <T>(fn: (tx: TenantTx) => Promise<T>) =>
      this.tenantDb.run({ tenantId }, async (tx) => {
        const { rows } = await tx.execute<{ ok: boolean }>(
          sql`select pg_try_advisory_xact_lock(hashtextextended(${`recommendations:${tenantId}`}, 0)) as ok`,
        );
        if (rows[0]?.ok) await fn(tx);
      });
    await alone((tx) => this.purge(tx, now));
    await alone((tx) => this.countSignals(tx, tenantId, now));
    if (now - (this.pairsAt.get(tenantId) ?? 0) >= CONFIG.pairsEveryMs) {
      await alone((tx) => this.countPairs(tx, tenantId, now));
      this.pairsAt.set(tenantId, now);
    }
  }

  private async purge(tx: TenantTx, now: number): Promise<void> {
    const before = (days: number) => new Date(now - days * DAY).toISOString();
    await tx.execute(sql`
      delete from ${shopperEvent} where id in (
        select id from ${shopperEvent}
         where created_at < ${before(CONFIG.retention.eventDays)}::timestamptz
         limit ${CONFIG.purgeBatch})`);
    await tx.execute(sql`
      delete from ${shopperProfile} where id in (
        select id from ${shopperProfile}
         where last_seen_at < ${before(CONFIG.retention.profileDays)}::timestamptz
         limit ${CONFIG.purgeBatch})`);
  }

  private async countSignals(tx: TenantTx, tenantId: string, now: number): Promise<void> {
    const ago = (days: number) => new Date(now - days * DAY);
    const { recentDays, usualDays, weights } = CONFIG.trending;
    const trendFrom = recentDays + usualDays;
    const sold = await unitsSold(tx, [
      ago(CONFIG.sales.olderDays),
      ago(CONFIG.sales.recentDays),
      ago(trendFrom),
      ago(recentDays),
    ]);
    // Each shopper counts once per product, kind and period, so nobody makes a trend alone.
    const { rows: asked } = await tx.execute<{ id: string; recent: number; usual: number }>(sql`
      select product_id as id,
             coalesce(sum(weight) filter (where recent), 0)::float8 as recent,
             coalesce(sum(weight) filter (where not recent), 0)::float8 as usual
        from (
          select distinct product_id, profile_id, type,
                 created_at >= ${ago(recentDays).toISOString()}::timestamptz as recent,
                 case type when 'product_view' then ${weights.view}::float8
                           when 'wishlist_add' then ${weights.wishlist}::float8
                           else ${weights.cart}::float8 end as weight
            from ${shopperEvent}
           where product_id is not null and type in ('product_view', 'wishlist_add', 'cart_add')
             and created_at >= ${ago(trendFrom).toISOString()}::timestamptz
        ) once
       group by product_id`);

    const interest = new Map(asked.map((a) => [a.id, { recent: a.recent, usual: a.usual }]));
    const sales = new Map<string, number>();
    for (const { productId, units } of sold) {
      const [all = 0, recentSales = 0, trendAll = 0, trendRecent = 0] = units;
      sales.set(productId, salesOf(recentSales, all - recentSales));
      const i = interest.get(productId) ?? { recent: 0, usual: 0 };
      i.recent += weights.unit * trendRecent;
      i.usual += weights.unit * (trendAll - trendRecent);
      interest.set(productId, i);
    }
    const rows = [...interest]
      .map(([id, i]) => ({
        id,
        trending: trendOf(i.recent, i.usual),
        sales: sales.get(id) ?? 0,
      }))
      .filter((r) => r.trending > 0 || r.sales > 0);

    await tx.delete(productSignal);
    await tx.execute(sql`
      insert into ${productSignal} (tenant_id, product_id, trending, sales)
      select ${tenantId}::uuid, * from unnest(
        ${sql.param(rows.map((r) => r.id))}::uuid[],
        ${sql.param(rows.map((r) => r.trending))}::float8[],
        ${sql.param(rows.map((r) => r.sales))}::float8[])`);
  }

  private async countPairs(tx: TenantTx, tenantId: string, now: number): Promise<void> {
    const { minOrders, sinceDays, perProduct, maxOrderProducts } = CONFIG.together;
    const since = new Date(now - sinceDays * DAY);
    const pairs = await boughtTogether(tx, { since, minOrders, perProduct, maxOrderProducts });
    await tx.delete(productPair);
    await tx.execute(sql`
      insert into ${productPair} (tenant_id, product_id, other_id, orders, strength)
      select ${tenantId}::uuid, * from unnest(
        ${sql.param(pairs.map((p) => p.productId))}::uuid[],
        ${sql.param(pairs.map((p) => p.otherId))}::uuid[],
        ${sql.param(pairs.map((p) => p.orders))}::int[],
        ${sql.param(pairs.map((p) => p.strength))}::float8[])`);
  }

  private async run(): Promise<void> {
    while (!this.stopping) {
      try {
        await this.runOnce();
      } catch (err) {
        this.logger.error({
          msg: 'recommendation round failed',
          error: describeFailure(err, []),
        });
      }
      if (!this.stopping) await this.sleep(CONFIG.refreshEveryMs);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done(): void {
        clearTimeout(timer);
        resolve();
      }
      this.wake = done;
    });
  }
}
