import { RECOMMENDATION_CONFIG as CONFIG } from './config.js';
import { asOf, type Interests, type ProductFeatures } from './interests.js';

/** Pure scoring: no database, no clock of its own. Every score is between 0 and 1. */

export interface Signal {
  trending: number;
  sales: number;
}

/** How certain a score makes us: 0 for none, a half at `halfCertain`, never quite 1. */
export const certainty = (score: number): number =>
  score <= 0 ? 0 : score / (score + CONFIG.halfCertain);

function overlap(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const shared = a.filter((x) => b.includes(x)).length;
  return shared / (a.length + b.length - shared);
}

/** 1 for the same price, 0.5 at twice or half of it. */
const priceCloseness = (a: number, b: number): number =>
  a > 0 && b > 0 ? 1 / (1 + Math.abs(Math.log2(a / b))) : 0;

/** Sizes say whom a product fits, not what it is. */
const described = (options: readonly string[]) => options.filter((o) => !o.startsWith('size:'));

/**
 * How alike two products are. 0 for products with no category in common, however close their
 * price or colour: a red mug is not similar to a red shirt.
 */
export function similarity(a: ProductFeatures, b: ProductFeatures): number {
  const share = CONFIG.similarity;
  const own = (p: ProductFeatures) => p.categoryIds.filter((c) => !p.parentIds.includes(c));
  const sameCategory = own(a).some((c) => own(b).includes(c));
  const related = sameCategory || a.categoryIds.some((c) => b.categoryIds.includes(c));
  if (!related) return 0;
  return (
    share.category * (sameCategory ? 1 : 0.5) +
    share.title * overlap(a.words, b.words) +
    share.options * overlap(described(a.options), described(b.options)) +
    share.price * priceCloseness(a.price, b.price) +
    share.brand * (a.brand !== null && a.brand === b.brand ? 1 : 0)
  );
}

/** How well a product fits what a shopper has shown interest in. `names` are category names. */
export function behaviour(
  p: ProductFeatures,
  of: Interests,
  names: ReadonlyMap<string, readonly string[]>,
): number {
  const share = CONFIG.behaviour;
  const best = (scores: Record<string, number>, keys: readonly string[]) =>
    keys.reduce((max, key) => Math.max(max, scores[key] ?? 0), 0);

  const own = p.categoryIds.filter((c) => !p.parentIds.includes(c));
  // An interest in running shoes is also one in shoes, but a weaker one.
  const category = Math.max(
    certainty(best(of.categories, own)),
    0.5 * certainty(best(of.categories, p.parentIds)),
  );
  const matched = Object.entries(of.terms).filter(
    ([word]) =>
      p.words.includes(word) ||
      p.brand?.split(' ').includes(word) ||
      p.categoryIds.some((c) => names.get(c)?.includes(word)),
  );
  let price = 0;
  if (of.price.weight > 0) {
    const usual = of.price.sum / of.price.weight;
    const spread = Math.sqrt(Math.max(0, of.price.squares / of.price.weight - usual ** 2));
    // Someone who looks at all prices is not held to one.
    const away = Math.abs(Math.log(Math.max(1, p.price)) - usual) / (0.5 + spread);
    price = certainty(of.price.weight) / (1 + away ** 2);
  }
  return (
    share.category * category +
    share.brand * certainty(p.brand === null ? 0 : (of.brands[p.brand] ?? 0)) +
    share.options * certainty(best(of.options, p.options)) +
    share.terms * certainty(matched.reduce((sum, [, score]) => sum + score, 0)) +
    share.price * price
  );
}

/** Turns raw counts into 0 to 1 by the largest; the logarithm keeps one hit from hiding the rest. */
export function scaled(values: ReadonlyMap<string, number>): Map<string, number> {
  let max = 0;
  for (const v of values.values()) max = Math.max(max, v);
  const top = Math.log1p(max);
  return new Map(
    [...values].map(([id, v]) => [id, top > 0 ? Math.log1p(Math.max(0, v)) / top : 0]),
  );
}

const MONTH = 30 * 24 * 60 * 60 * 1000;

/** A steady number from 0 to 1 that differs per shopper, product and day. */
function chance(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  }
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}

/** New products, and a little luck for those nobody has looked at yet. */
export const discovery = (p: ProductFeatures, seed: string, now: number): number =>
  0.6 * 0.5 ** (Math.max(0, now - p.publishedAt) / MONTH) +
  0.4 * chance(`${seed}|${p.id}|${Math.floor(now / 86_400_000)}`);

export interface RankContext {
  now: number;
  /** Names the shopper, for the daily variation. */
  seed: string;
  interests: Interests | null;
  /** The products the page is about, or the ones last looked at. */
  anchors: readonly ProductFeatures[];
  /** Product id to its popularity, 0 to 1. */
  popularity: ReadonlyMap<string, number>;
  /** Product id to how often it is bought with an anchor, 0 to 1. */
  together: ReadonlyMap<string, number>;
  /** Category id to the words of its name. */
  names: ReadonlyMap<string, readonly string[]>;
}

export interface Scored {
  product: ProductFeatures;
  score: number;
}

/** The hybrid score of each candidate, best first. */
export function rank(candidates: Iterable<ProductFeatures>, ctx: RankContext): Scored[] {
  const share = CONFIG.blend;
  const interests = ctx.interests && asOf(ctx.interests, ctx.now);
  const out: Scored[] = [];
  for (const product of candidates) {
    const like = ctx.anchors.reduce((max, a) => Math.max(max, similarity(a, product)), 0);
    const score =
      share.behaviour * (interests ? behaviour(product, interests, ctx.names) : 0) +
      share.similarity * like +
      share.popularity * (ctx.popularity.get(product.id) ?? 0) +
      share.together * (ctx.together.get(product.id) ?? 0) +
      share.discovery * discovery(product, ctx.seed, ctx.now);
    out.push({ product, score: score * willingness(interests, product.id) });
  }
  return sorted(out);
}

/** Less for a product often shown and never opened, and for one taken back out of the bag. */
export function willingness(interests: Interests | null, productId: string): number {
  const known = interests?.products[productId];
  if (!known) return 1;
  const { perView, floor } = CONFIG.fatigue;
  return Math.max(floor, 1 - perView * (known.shown ?? 0)) * (known.score < 0 ? 0.5 : 1);
}

export const sorted = (list: Scored[]): Scored[] =>
  list.sort((a, b) => b.score - a.score || (a.product.id < b.product.id ? -1 : 1));

/**
 * Takes the best `size` one by one, each time making more of the same brand, category and price
 * band worth a little less. One brand fills at most its share, unless nothing else is left.
 */
export function diversify(
  ranked: readonly Scored[],
  size: number,
  /** Off where one brand or category is the point of the list. */
  by: { brand?: boolean; category?: boolean } = {},
): ProductFeatures[] {
  const less = CONFIG.diversity;
  const counts = new Map<string, number>();
  const count = (key: string) => counts.get(key) ?? 0;
  const most = Math.max(1, Math.ceil(size * CONFIG.maxBrandShare));
  const keysOf = (p: ProductFeatures) => ({
    brand: by.brand === false || p.brand === null ? null : `b:${p.brand}`,
    category: by.category === false || !p.categoryIds[0] ? null : `c:${p.categoryIds[0]}`,
    price: `p:${Math.round(Math.log2(Math.max(1, p.price)))}`,
  });
  // Only the best can win, so a long tail is not looked at again for every place.
  const pool = ranked.slice(0, Math.max(size * 10, 60));
  const left: Scored[] = [];
  const out: ProductFeatures[] = [];
  const take = (from: Scored[], capped: boolean) => {
    while (out.length < size && from.length > 0) {
      let best = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < from.length; i++) {
        const k = keysOf(from[i]!.product);
        if (capped && k.brand && count(k.brand) >= most) continue;
        const score =
          from[i]!.score *
          (k.brand ? less.brand ** count(k.brand) : 1) *
          (k.category ? less.category ** count(k.category) : 1) *
          less.price ** count(k.price);
        if (score > bestScore) [best, bestScore] = [i, score];
      }
      if (best === -1) break;
      const [picked] = from.splice(best, 1);
      for (const key of Object.values(keysOf(picked!.product))) {
        if (key) counts.set(key, count(key) + 1);
      }
      out.push(picked!.product);
    }
    left.push(...from);
  };
  take(pool, true);
  if (out.length < size) take(left.splice(0), false);
  return out;
}
