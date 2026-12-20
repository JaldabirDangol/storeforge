import { Inject, Injectable } from '@nestjs/common';
import type {
  RecommendationPerformance,
  RecommendationPlacement,
  RecommendationStrategy,
} from '@storeforge/contracts';
import { createTenantDb, shopperEvent, type TenantDb, type TenantTx } from '@storeforge/db';
import { sql, type SQL } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { CatalogService } from '../catalog/index.js';
import { lineTotals } from '../orders/index.js';
import { SettingsService } from '../settings/index.js';
import { RECOMMENDATION_CONFIG as CONFIG } from './config.js';

const TOP_PRODUCTS = 10;

interface Figures {
  impressions: number;
  clicks: number;
  addsToBag: number;
  purchases: number;
  revenue: number;
}

/**
 * What recommendations led to. Something bought counts for a list when the same shopper clicked
 * the same product there shortly before; the last click gets it. That shows what went through
 * the recommendations, not what would not have been sold without them.
 */
@Injectable()
export class RecommendationPerformanceService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  async overview(ctx: TenantContextOf, days: number): Promise<RecommendationPerformance> {
    const { currency } = (await this.settings.get(ctx)).body;
    return this.tenantDb.run(ctx, async (tx) => {
      const since = sql`now() - make_interval(days => ${days})`;
      const { rows: seen } = await tx.execute<{
        placement: RecommendationPlacement;
        strategy: RecommendationStrategy;
        impressions: number;
        clicks: number;
      }>(sql`
        select placement, strategy,
               coalesce(sum(cardinality(shown)), 0)::int as impressions,
               (count(*) filter (where type = 'recommendation_click'))::int as clicks
          from ${shopperEvent}
         where type in ('recommendation_view', 'recommendation_click') and created_at >= ${since}
         group by placement, strategy`);
      const { rows: led } = await tx.execute<{
        id: string;
        type: 'cart_add' | 'purchase';
        placement: RecommendationPlacement;
        strategy: RecommendationStrategy;
      }>(sql`
        select e.id, e.type, c.placement, c.strategy
          from ${shopperEvent} e
         cross join lateral (
           select c.placement, c.strategy from ${shopperEvent} c
            where c.tenant_id = e.tenant_id and c.profile_id = e.profile_id
              and c.product_id = e.product_id and c.type = 'recommendation_click'
              and c.created_at <= e.created_at
              and c.created_at >= e.created_at - case e.type
                when 'cart_add' then make_interval(hours => ${CONFIG.attribution.cartHours})
                else make_interval(days => ${CONFIG.attribution.purchaseDays}) end
            order by c.created_at desc limit 1
         ) c
         where e.type in ('cart_add', 'purchase') and e.created_at >= ${since}`);
      const lines = await lineTotals(
        tx,
        led.filter((l) => l.type === 'purchase').map((l) => l.id),
      );

      const groups = new Map<string, Figures & { placement: string; strategy: string }>();
      const at = (placement: string, strategy: string) => {
        const key = `${placement}|${strategy}`;
        let group = groups.get(key);
        if (!group) groups.set(key, (group = { placement, strategy, ...nothing() }));
        return group;
      };
      for (const s of seen) {
        const group = at(s.placement, s.strategy);
        group.impressions += s.impressions;
        group.clicks += s.clicks;
      }
      for (const l of led) {
        const group = at(l.placement, l.strategy);
        if (l.type === 'cart_add') group.addsToBag += 1;
        const line = lines.get(l.id);
        if (!line) continue;
        group.purchases += 1;
        // Amounts in a currency the store no longer uses are not added up.
        if (line.currency === currency) group.revenue += line.amount;
      }
      const all = [...groups.values()];
      const withMoney = ({ impressions, clicks, addsToBag, purchases, revenue }: Figures) => ({
        impressions,
        clicks,
        addsToBag,
        purchases,
        revenue: { amount: revenue, currency },
      });
      const by = (key: 'strategy' | 'placement') =>
        [...Map.groupBy(all, (g) => g[key])]
          .map(([name, list]) => ({ name, figures: withMoney(sum(list)) }))
          .sort((a, b) => b.figures.impressions - a.figures.impressions);

      return {
        days,
        totals: withMoney(sum(all)),
        strategies: by('strategy').map(({ name, figures }) => ({
          strategy: name as RecommendationStrategy,
          ...figures,
        })),
        placements: by('placement').map(({ name, figures }) => ({
          placement: name as RecommendationPlacement,
          ...figures,
        })),
        products: await this.products(tx, since),
      };
    });
  }

  private async products(tx: TenantTx, since: SQL): Promise<RecommendationPerformance['products']> {
    const { rows } = await tx.execute<{ id: string; impressions: number; clicks: number }>(sql`
      with shown as (
        select p.id, count(*)::int as n from ${shopperEvent} e, unnest(e.shown) as p(id)
         where e.type = 'recommendation_view' and e.created_at >= ${since} group by p.id
      ), clicked as (
        select product_id as id, count(*)::int as n from ${shopperEvent}
         where type = 'recommendation_click' and created_at >= ${since} group by product_id
      )
      select id, coalesce(s.n, 0) as impressions, coalesce(c.n, 0) as clicks
        from shown s full join clicked c using (id)
       order by clicks desc, impressions desc, id limit ${TOP_PRODUCTS}`);
    const names = await this.catalog.productNames(
      tx,
      rows.map((r) => r.id),
    );
    return rows.flatMap(({ id, impressions, clicks }) => {
      const name = names.get(id);
      return name ? [{ title: name.title, slug: name.slug, impressions, clicks }] : [];
    });
  }
}

const nothing = (): Figures => ({
  impressions: 0,
  clicks: 0,
  addsToBag: 0,
  purchases: 0,
  revenue: 0,
});

function sum(list: readonly Figures[]): Figures {
  const total = nothing();
  for (const f of list) {
    for (const key of Object.keys(total) as (keyof Figures)[]) total[key] += f[key];
  }
  return total;
}
