import { Inject, Injectable } from '@nestjs/common';
import type { RecommendationPlacement, RecommendationStrategy } from '@storeforge/contracts';
import { createTenantDb, productPair, productSignal, type TenantDb } from '@storeforge/db';
import { inArray, sql } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { InventoryService } from '../inventory/index.js';
import { orderedByCustomer } from '../orders/index.js';
import { ActivityService, NOBODY, type Profile, type Visitor } from './activity.service.js';
import { RECOMMENDATION_CONFIG as CONFIG } from './config.js';
import { asOf, learn, noInterests, type Interests, type ProductFeatures } from './interests.js';
import { diversify, rank, scaled } from './ranking.js';
import { StoreIndexes, type StoreIndex } from './store-index.js';
import {
  anchorsOf,
  answer,
  hasTaste,
  ownCategories,
  type Answer,
  type Question,
} from './strategies.js';

/** A list of products to show; the storefront module makes the cards. */
export interface PickedList {
  strategy: RecommendationStrategy;
  title: string;
  productIds: string[];
}

export interface Picked {
  sections: PickedList[];
  personalised: boolean;
}

interface Signals {
  at: number;
  trending: Map<string, number>;
  sales: Map<string, number>;
  popularity: Map<string, number>;
}

interface Kept {
  at: number;
  index: StoreIndex;
  signals: Signals;
  answers: [RecommendationStrategy, Answer][];
}

const MAX_KEPT = 1000;

/**
 * Picks products: gathers what is known, lets the strategies score it (strategies.ts, ranking.ts),
 * then takes out what is out of stock or already shown and spreads the rest. Scored lists are kept
 * in memory per shopper until their profile, the catalog or the figures change; stock is always
 * read from the database.
 */
@Injectable()
export class RecommendationsService {
  private readonly tenantDb: TenantDb;
  private readonly signals = new Map<string, Promise<Signals>>();
  private readonly kept = new Map<string, Kept>();
  /** Recommended orders of a filtered listing; gone when the catalog drops the listing. */
  private readonly orders = new WeakMap<readonly string[], Map<string, string[]>>();

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly indexes: StoreIndexes,
    private readonly activity: ActivityService,
    private readonly inventory: InventoryService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  /** The lists for one place in the store. */
  async forPlacement(
    tenantId: string,
    visitor: Visitor,
    placement: RecommendationPlacement,
    slugs: readonly string[],
  ): Promise<Picked> {
    const place = placement === 'cart' && slugs.length === 0 ? 'emptyCart' : placement;
    const { tries, max } = CONFIG.placements[place];
    const size = CONFIG.list.size;
    return this.pick(tenantId, visitor, placement, tries, slugs, { size, max });
  }

  /** One list, by what makes it. */
  async one(
    tenantId: string,
    visitor: Visitor,
    strategy: RecommendationStrategy,
    slugs: readonly string[],
    size: number,
  ): Promise<Picked> {
    return this.pick(tenantId, visitor, null, [strategy], slugs, { size, max: 1 });
  }

  /** In-stock products like this one, the same for everybody. */
  async similar(tenantId: string, slug: string, size: number): Promise<string[]> {
    const { sections } = await this.one(tenantId, NOBODY, 'similar', [slug], size);
    return sections[0]?.productIds ?? [];
  }

  /**
   * The same products in the order this shopper most likely wants them. Nothing is added or
   * left out, so it cannot go against a search or a filter.
   */
  async order(
    tenantId: string,
    visitor: Visitor,
    ids: readonly string[],
  ): Promise<readonly string[]> {
    const index = await this.indexes.of(tenantId);
    const signals = await this.signalsOf(tenantId);
    const profile = await this.activity.profileOf(tenantId, visitor);
    const known = this.orders.get(ids) ?? new Map<string, string[]>();
    this.orders.set(ids, known);
    const key = `${profile?.id}:${profile?.version}:${signals.at}`;
    const before = known.get(key);
    if (before) return before;
    const ranked = rank(
      ids.flatMap((id) => index.byId.get(id) ?? []),
      {
        now: Date.now(),
        seed: profile?.id ?? '',
        interests: profile?.interests ?? null,
        anchors: anchorsOf(profile?.interests ?? null, index),
        popularity: signals.popularity,
        together: new Map(),
        names: index.categoryWords,
      },
    ).map((s) => s.product.id);
    // The index is bounded and can be a moment older than the listing.
    const have = new Set(ranked);
    const all = [...ranked, ...ids.filter((id) => !have.has(id))];
    if (known.size >= 50) known.clear();
    known.set(key, all);
    return all;
  }

  // ---- internals -----------------------------------------------------------------------------

  private async pick(
    tenantId: string,
    visitor: Visitor,
    placement: RecommendationPlacement | null,
    strategies: readonly RecommendationStrategy[],
    slugs: readonly string[],
    { size, max }: { size: number; max: number },
  ): Promise<Picked> {
    const [index, signals, profile] = await Promise.all([
      this.indexes.of(tenantId),
      this.signalsOf(tenantId),
      this.activity.profileOf(tenantId, visitor),
    ]);
    const about = [...new Set(slugs)].flatMap((slug) => index.bySlug.get(slug) ?? []);
    const who = profile ? `${profile.id}:${profile.version}` : (visitor.customerId ?? '');
    const key = [tenantId, who, placement, strategies, about.map((p) => p.id)].join('|');
    let found = this.kept.get(key);
    if (
      !found ||
      found.index !== index ||
      found.signals !== signals ||
      Date.now() - found.at > CONFIG.cacheMs
    ) {
      const question = await this.ask(tenantId, visitor, profile, placement, strategies, {
        index,
        signals,
        about,
      });
      const answers = strategies.flatMap((s): [RecommendationStrategy, Answer][] => {
        const a = answer(s, question);
        return a ? [[s, { ...a, ranked: a.ranked.slice(0, CONFIG.list.pool) }]] : [];
      });
      found = { at: Date.now(), index, signals, answers };
    }
    this.kept.delete(key);
    this.kept.set(key, found);
    if (this.kept.size > MAX_KEPT) this.kept.delete(this.kept.keys().next().value!);

    const inStock = await this.stocked(tenantId, found.answers);
    const used = new Set<string>();
    const sections: PickedList[] = [];
    // The product page already shows the similar ones.
    if (placement === 'product' && about[0]) {
      for (const id of await this.similar(tenantId, slugs[0]!, size)) used.add(id);
    }
    for (const [strategy, { title, ranked, keepOrder, by }] of found.answers) {
      if (sections.length === max) break;
      // Both are the shopper's own last products.
      if (strategy === 'recent' && sections.some((s) => s.strategy === 'continue')) continue;
      // Only while little is known of the shopper and the store.
      if (strategy === 'new' && placement === 'home' && sections.length > 1) continue;
      // A list of what was viewed is wrong with holes in it, so it may repeat a product.
      const free = ranked.filter(
        ({ product: p }) => inStock.has(p.id) && (strategy === 'recent' || !used.has(p.id)),
      );
      const chosen = keepOrder
        ? free.slice(0, size).map((s) => s.product)
        : diversify(free, size, by);
      // One pair is worth saying; one product alone is no list in a page with others.
      const least = placement === null || strategy === 'together' ? 1 : CONFIG.list.min;
      if (chosen.length < least) continue;
      for (const p of chosen) used.add(p.id);
      sections.push({ strategy, title, productIds: chosen.map((p) => p.id) });
    }
    return { sections, personalised: profile !== null && hasTaste(profile.interests) };
  }

  private async ask(
    tenantId: string,
    visitor: Visitor,
    profile: Profile | null,
    placement: RecommendationPlacement | null,
    strategies: readonly RecommendationStrategy[],
    { index, signals, about }: Pick<Question, 'index' | 'about'> & { signals: Signals },
  ): Promise<Question> {
    const now = Date.now();
    let interests = profile && asOf(profile.interests, now);
    return this.tenantDb.run({ tenantId }, async (tx) => {
      if (visitor.customerId) {
        const since = new Date(now - CONFIG.boughtMs);
        const orders = await orderedByCustomer(tx, visitor.customerId, since, CONFIG.keep.bought);
        interests = withOrders(interests, orders, index, now);
      }
      const anchors = about.length > 0 ? about : anchorsOf(interests, index);
      const pairs =
        anchors.length === 0
          ? []
          : await tx
              .select({ id: productPair.otherId, strength: productPair.strength })
              .from(productPair)
              .where(
                inArray(
                  productPair.productId,
                  anchors.map((p) => p.id),
                ),
              );
      const together = new Map<string, number>();
      for (const p of pairs) together.set(p.id, Math.max(together.get(p.id) ?? 0, p.strength));

      let complements = new Map<string, number>();
      if (strategies.includes('complementary') && about.length > 0) {
        const kind = [...new Set(about.flatMap(ownCategories))].flatMap(
          (c) => index.byCategory.get(c)?.slice(0, CONFIG.candidates.perCategory) ?? [],
        );
        const ids = [...new Set(kind.map((p) => p.id))];
        const rows = await tx
          .select({
            id: productPair.otherId,
            orders: sql<number>`sum(${productPair.orders})::int`,
          })
          .from(productPair)
          .where(sql`${productPair.productId} = any(${sql.param(ids)}::uuid[])`)
          .groupBy(productPair.otherId);
        complements = scaled(new Map(rows.map((r) => [r.id, r.orders])));
      }
      const { trending, sales, popularity } = signals;
      return {
        now,
        seed: profile?.id ?? '',
        placement,
        index,
        interests,
        about,
        trending,
        sales,
        popularity,
        together,
        complements,
      };
    });
  }

  private signalsOf(tenantId: string): Promise<Signals> {
    const load = async (): Promise<Signals> => {
      const rows = await this.tenantDb.run({ tenantId }, (tx) =>
        tx
          .select({
            id: productSignal.productId,
            trending: productSignal.trending,
            sales: productSignal.sales,
          })
          .from(productSignal),
      );
      const trending = scaled(new Map(rows.map((r) => [r.id, r.trending])));
      const sales = scaled(new Map(rows.map((r) => [r.id, r.sales])));
      const popularity = new Map(
        rows.map((r) => [r.id, (trending.get(r.id)! + sales.get(r.id)!) / 2]),
      );
      return { at: Date.now(), trending, sales, popularity };
    };
    const fresh = () => {
      const loading = load();
      this.signals.set(tenantId, loading);
      loading.catch(() => this.signals.delete(tenantId));
      return loading;
    };
    const known = this.signals.get(tenantId);
    if (!known) return fresh();
    return known.then((s) => (Date.now() - s.at > CONFIG.cacheMs ? fresh() : s));
  }

  private async stocked(tenantId: string, answers: Kept['answers']): Promise<Set<string>> {
    const products = new Map<string, ProductFeatures>();
    for (const [, a] of answers)
      for (const { product } of a.ranked) products.set(product.id, product);
    const list = [...products.values()];
    const stock = await this.tenantDb.run({ tenantId }, (tx) =>
      this.inventory.available(
        tx,
        list.flatMap((p) => p.variantIds),
      ),
    );
    return new Set(
      list.filter((p) => p.variantIds.some((v) => (stock.get(v) ?? 0) > 0)).map((p) => p.id),
    );
  }
}

/**
 * What a customer ordered counts as bought even when no activity says so (another device, or
 * before activity was kept). Without any activity, the orders are also what is known of them.
 */
export function withOrders(
  interests: Interests | null,
  orders: readonly { variantId: string | null; at: Date }[],
  index: StoreIndex,
  now: number,
): Interests | null {
  const lines = orders.flatMap(({ variantId, at }) => {
    const product = variantId === null ? undefined : index.byVariant.get(variantId);
    return product ? [{ product, at: at.getTime() }] : [];
  });
  if (lines.length === 0) return interests;
  if (interests) {
    const bought = { ...interests.bought };
    for (const { product, at } of lines) bought[product.id] = Math.max(bought[product.id] ?? 0, at);
    return { ...interests, bought };
  }
  // Oldest first, so each fades from its own day.
  return asOf(
    lines
      .toReversed()
      .reduce<Interests>(
        (before, { product, at }) => learn(before, [{ type: 'purchase', product }], at),
        noInterests(lines.at(-1)!.at),
      ),
    now,
  );
}
