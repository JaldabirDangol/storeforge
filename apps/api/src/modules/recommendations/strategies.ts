import {
  STORE_HOME_LIMIT,
  type RecommendationPlacement,
  type RecommendationStrategy,
} from '@storeforge/contracts';
import { RECOMMENDATION_CONFIG as CONFIG } from './config.js';
import type { Interests, ProductFeatures } from './interests.js';
import { discovery, rank, similarity, sorted, willingness, type Scored } from './ranking.js';
import type { StoreIndex } from './store-index.js';

/** Everything one answer is worked out from. No database and no clock. */
export interface Question {
  now: number;
  /** Names the shopper, for the daily variation. */
  seed: string;
  placement: RecommendationPlacement | null;
  index: StoreIndex;
  interests: Interests | null;
  /** The products the page is about. */
  about: readonly ProductFeatures[];
  /** 0 to 1 each; a product without sales or a trend is missing. */
  trending: ReadonlyMap<string, number>;
  sales: ReadonlyMap<string, number>;
  popularity: ReadonlyMap<string, number>;
  /** Bought together with `about`, or with the shopper's own products: id to strength. */
  together: ReadonlyMap<string, number>;
  /** Bought together with products of the same categories as `about`: id to orders. */
  complements: ReadonlyMap<string, number>;
}

export interface Answer {
  title: string;
  ranked: Scored[];
  /** Lists that keep their own order are not diversified. */
  keepOrder?: boolean;
  by?: { brand?: boolean; category?: boolean };
}

/** The products a shopper cares about most, for comparing others with. */
export function anchorsOf(interests: Interests | null, index: StoreIndex): ProductFeatures[] {
  return Object.entries(interests?.products ?? {})
    .filter(([, p]) => p.score > 0)
    .sort((a, b) => b[1].score - a[1].score || b[1].seen - a[1].seen)
    .flatMap(([id]) => index.byId.get(id) ?? [])
    .slice(0, CONFIG.anchors);
}

/** One look at one product is a hint, not a taste. */
export function hasTaste({ categories, brands, terms, options }: Interests): boolean {
  return [categories, brands, terms, options].some((scores) =>
    Object.values(scores).some((s) => s >= CONFIG.enoughInterest),
  );
}

/** What a product is in, without the categories above those. */
export const ownCategories = (p: ProductFeatures): string[] =>
  p.categoryIds.filter((c) => !p.parentIds.includes(c));

const top = (scores: Record<string, number>, n: number): string[] =>
  Object.entries(scores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([key]) => key);

/** The answer of one strategy; null when there is nothing honest to say. */
export function answer(strategy: RecommendationStrategy, q: Question): Answer | null {
  const { index, interests, about, now } = q;
  const { perCategory, popular, newest } = CONFIG.candidates;
  const mine = interests?.products ?? {};
  const here = new Set(about.map((p) => p.id));
  const unwanted = (p: ProductFeatures) =>
    here.has(p.id) || mine[p.id]?.inBag === true || interests?.bought[p.id] !== undefined;
  const inCategories = (ids: Iterable<string>) =>
    [...ids].flatMap((id) => index.byCategory.get(id)?.slice(0, perCategory) ?? []);
  const best = (by: ReadonlyMap<string, number>, n: number) =>
    [...by]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .flatMap(([id]) => index.byId.get(id) ?? []);
  const unique = (products: ProductFeatures[]) =>
    [...new Set(products)].filter((p) => !unwanted(p));
  const scored = (by: ReadonlyMap<string, number>, from?: readonly ProductFeatures[]): Scored[] => {
    const list = from ?? [...by.keys()].flatMap((id) => index.byId.get(id) ?? []);
    return sorted(
      list
        .filter((p) => (by.get(p.id) ?? 0) > 0 && !unwanted(p))
        .map((product) => ({
          product,
          score: by.get(product.id)! * willingness(interests, product.id),
        })),
    );
  };
  const alike = (to: readonly ProductFeatures[], skip: (p: ProductFeatures) => boolean) => {
    const out: Scored[] = [];
    for (const product of unique(inCategories(new Set(to.flatMap((p) => p.categoryIds))))) {
      if (skip(product)) continue;
      const like = to.reduce((max, a) => Math.max(max, similarity(a, product)), 0);
      if (like < CONFIG.minSimilarity) continue;
      const score = like + 0.1 * (q.popularity.get(product.id) ?? 0);
      out.push({ product, score: score * willingness(interests, product.id) });
    }
    return sorted(out);
  };

  switch (strategy) {
    case 'for-you': {
      const taste = interests !== null && hasTaste(interests);
      if (!taste && about.length === 0) return null;
      const anchors = about.length > 0 ? about : anchorsOf(interests, index);
      const categories = new Set([
        ...anchors.flatMap((p) => p.categoryIds),
        ...(taste ? top(interests.categories, CONFIG.anchors) : []),
      ]);
      const brands = taste ? top(interests.brands, CONFIG.anchors) : [];
      const candidates = unique([
        ...inCategories(categories),
        ...brands.flatMap((b) => index.byBrand.get(b)?.slice(0, perCategory) ?? []),
        ...[...q.together.keys()].flatMap((id) => index.byId.get(id) ?? []),
        ...best(q.popularity, popular),
        ...index.products.slice(0, newest),
      ]);
      const ranked = rank(candidates, {
        now,
        seed: q.seed,
        interests,
        anchors,
        popularity: q.popularity,
        together: q.together,
        names: index.categoryWords,
      });
      for (const s of ranked) if (mine[s.product.id]?.seen) s.score *= CONFIG.alreadySeen;
      const title = about.length > 0 ? 'You may also like' : 'Recommended for you';
      return { title, ranked: sorted(ranked) };
    }
    case 'browsing': {
      const looked = recent(interests, index).slice(0, CONFIG.anchors);
      if (looked.length === 0) return null;
      const seen = (p: ProductFeatures) => Boolean(mine[p.id]?.seen);
      return { title: 'Based on your browsing', ranked: alike(looked, seen) };
    }
    case 'interest': {
      const [id] = top(interests?.categories ?? {}, 1);
      const name = id && index.categoryNames.get(id);
      if (!name || interests!.categories[id]! < CONFIG.enoughInterest) return null;
      const ranked = scored(q.popularity, index.byCategory.get(id) ?? []);
      return { title: `Popular in ${name}`, ranked, by: { category: false } };
    }
    case 'similar': {
      if (about.length === 0) return null;
      const title = q.placement === 'wishlist' ? 'Similar to what you saved' : 'Similar products';
      return { title, ranked: alike(about, () => false), by: { category: false } };
    }
    case 'together':
      if (about.length === 0) return null;
      return { title: 'Frequently bought together', ranked: scored(q.together) };
    case 'complementary': {
      const own = new Set(about.flatMap(ownCategories));
      // Another of the same kind is an alternative, not something to go with it.
      const others = [...q.complements.keys()]
        .flatMap((id) => index.byId.get(id) ?? [])
        .filter((p) => !ownCategories(p).some((c) => own.has(c)));
      const title = q.placement === 'cart' ? 'Goes well with your bag' : 'Goes well with this';
      return { title, ranked: scored(q.complements, others) };
    }
    case 'brand': {
      const brand = about[0]?.brand;
      if (!brand) return null;
      const ranked = unique([...(index.byBrand.get(brand) ?? [])]).map((product) => ({
        product,
        score:
          (similarity(about[0]!, product) +
            (q.popularity.get(product.id) ?? 0) +
            0.3 * discovery(product, q.seed, now)) *
          willingness(interests, product.id),
      }));
      const title = `More from ${index.brandNames.get(brand)}`;
      return { title, ranked: sorted(ranked), by: { brand: false } };
    }
    case 'continue': {
      const ranked = Object.entries(mine)
        .filter(([, p]) => p.score >= CONFIG.enoughInterest && (p.views > 1 || p.saved))
        .flatMap(([id, p]) => {
          const product = index.byId.get(id);
          return product && !unwanted(product) ? [{ product, score: p.score }] : [];
        });
      return { title: 'Continue shopping', ranked: sorted(ranked), keepOrder: true };
    }
    case 'recent': {
      const ranked = recent(interests, index)
        .filter((p) => !here.has(p.id))
        .map((product, i) => ({ product, score: 1 / (i + 1) }));
      return { title: 'Recently viewed', ranked, keepOrder: true };
    }
    case 'trending':
      return { title: 'Trending now', ranked: scored(q.trending) };
    case 'best-sellers':
      return { title: 'Best sellers', ranked: scored(q.sales) };
    case 'new': {
      // The home page already has the newest; a first visit gets some of the rest, by category.
      const home = q.placement === 'home';
      const from = home ? STORE_HOME_LIMIT : 0;
      const ranked = unique(index.products.slice(from, from + newest)).map((product, i) => ({
        product,
        score: home ? discovery(product, q.seed, now) : 1 / (1 + i / 10),
      }));
      if (home) return { title: 'More to explore', ranked: sorted(ranked) };
      return { title: 'New arrivals', ranked };
    }
  }
}

/** Looked at, the latest first. */
function recent(interests: Interests | null, index: StoreIndex): ProductFeatures[] {
  return Object.entries(interests?.products ?? {})
    .filter(([, p]) => p.seen > 0)
    .sort((a, b) => b[1].seen - a[1].seen)
    .flatMap(([id]) => index.byId.get(id) ?? []);
}
