import { RECOMMENDATION_CONFIG as CONFIG } from './config.js';

/**
 * What one shopper seems to like, as scores that fade. Everything is kept as of `at`: a later
 * activity first fades the old scores and then adds its own, so a profile is updated from the
 * last one and never recounted from the events.
 */
export interface Interests {
  /** Milliseconds; the moment the scores are true for. */
  at: number;
  categories: Record<string, number>;
  /** Lower case. */
  brands: Record<string, number>;
  /** `name:value`, lower case. */
  options: Record<string, number>;
  /** Search words. */
  terms: Record<string, number>;
  /** Weighted sums of the natural logarithm of prices, for the usual price and its spread. */
  price: { weight: number; sum: number; squares: number };
  products: Record<string, ProductInterest>;
  /** When each product was last bought. */
  bought: Record<string, number>;
}

export interface ProductInterest {
  score: number;
  /** Separate looks. */
  views: number;
  /** Last look, or 0. */
  seen: number;
  saved?: boolean;
  inBag?: boolean;
  /** Times recommended since it was last opened. */
  shown?: number;
}

/** What the engine knows about a product. */
export interface ProductFeatures {
  id: string;
  title: string;
  /** Words of the title worth comparing. */
  words: readonly string[];
  /** Lower case. */
  brand: string | null;
  /** Its own categories, most specific first, then their parents. */
  categoryIds: readonly string[];
  /** The categories above its own ones. */
  parentIds: readonly string[];
  /** `name:value`, lower case. */
  options: readonly string[];
  /** The cheapest variant, in minor units. */
  price: number;
  publishedAt: number;
  variantIds: readonly string[];
}

export type Activity =
  | {
      type:
        | 'product_view'
        | 'gallery'
        | 'variant_select'
        | 'wishlist_add'
        | 'wishlist_remove'
        | 'cart_add'
        | 'cart_remove'
        | 'purchase'
        | 'recommendation_click';
      product: ProductFeatures;
      /** The chosen version's own values. */
      options?: readonly string[];
    }
  | { type: 'search'; words: readonly string[] }
  | { type: 'category_view'; categoryId: string }
  | { type: 'filter'; brands: readonly string[]; options: readonly string[] }
  | { type: 'recommendation_view'; productIds: readonly string[] };

export const noInterests = (at: number): Interests => ({
  at,
  categories: {},
  brands: {},
  options: {},
  terms: {},
  price: { weight: 0, sum: 0, squares: 0 },
  products: {},
  bought: {},
});

/** The part of a score left after `ms`. */
export const fade = (ms: number): number => 2 ** (-Math.max(0, ms) / CONFIG.halfLifeMs);

/** Below this a score says nothing and is dropped. */
const NOTHING = 0.02;

function faded(scores: Record<string, number>, by: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, score] of Object.entries(scores)) {
    if (Math.abs(score * by) >= NOTHING) out[key] = score * by;
  }
  return out;
}

/** The scores as they are at `now`. */
export function asOf(from: Interests, now: number): Interests {
  if (now <= from.at) return structuredClone(from);
  const by = fade(now - from.at);
  const products: Interests['products'] = {};
  for (const [id, p] of Object.entries(from.products)) {
    const score = p.score * by;
    const kept = p.saved || p.inBag || now - p.seen < CONFIG.halfLifeMs * 4;
    if (Math.abs(score) >= NOTHING || kept) products[id] = { ...p, score };
  }
  return {
    at: now,
    categories: faded(from.categories, by),
    brands: faded(from.brands, by),
    options: faded(from.options, by),
    terms: faded(from.terms, by),
    price: {
      weight: from.price.weight * by,
      sum: from.price.sum * by,
      squares: from.price.squares * by,
    },
    products,
    bought: Object.fromEntries(
      Object.entries(from.bought).filter(([, at]) => now - at < CONFIG.boughtMs),
    ),
  };
}

/** Adds to a score that cannot go below zero: a removal weakens an interest, never inverts it. */
function add(scores: Record<string, number>, keys: Iterable<string>, weight: number): void {
  for (const key of keys) {
    const next = (scores[key] ?? 0) + weight;
    if (next > 0) scores[key] = next;
    else delete scores[key];
  }
}

function strongest(scores: Record<string, number>, max: number): Record<string, number> {
  const all = Object.entries(scores);
  if (all.length <= max) return scores;
  return Object.fromEntries(all.sort((a, b) => b[1] - a[1]).slice(0, max));
}

/** True when this look at a product is the one already counted. */
export function isSameView(interests: Interests, productId: string, now: number): boolean {
  const last = interests.products[productId]?.seen ?? 0;
  return last > 0 && now - last < CONFIG.sameViewMs;
}

/** The profile after `activities` happened at `now`. The one given is not changed. */
export function learn(before: Interests, activities: readonly Activity[], now: number): Interests {
  const to = asOf(before, now);
  for (const activity of activities) apply(to, activity, now);
  return limited(to);
}

function apply(to: Interests, activity: Activity, now: number): void {
  const weights = CONFIG.activity;
  switch (activity.type) {
    case 'search':
      return add(to.terms, new Set(activity.words), weights.search);
    case 'category_view':
      return add(to.categories, [activity.categoryId], weights.category_view);
    case 'filter':
      add(to.brands, activity.brands, weights.filter);
      return add(to.options, activity.options, weights.filter);
    case 'recommendation_view':
      for (const id of activity.productIds) {
        const known = to.products[id] ?? { score: 0, views: 0, seen: 0 };
        to.products[id] = { ...known, shown: (known.shown ?? 0) + 1 };
      }
      return;
  }

  const { type, product } = activity;
  const known: ProductInterest = to.products[product.id] ?? { score: 0, views: 0, seen: 0 };
  let weight: number = weights[type];
  if (type === 'product_view') {
    if (isSameView(to, product.id, now)) return;
    known.views += 1;
    known.seen = now;
    // Coming back says more than a first look, but the tenth return no more than the third.
    if (known.views > 1) weight = weights.repeated_view / Math.sqrt(known.views - 1);
    delete known.shown;
  }
  if (type === 'recommendation_click') delete known.shown;
  if (type === 'wishlist_add') known.saved = true;
  if (type === 'wishlist_remove') delete known.saved;
  if (type === 'cart_add') known.inBag = true;
  if (type === 'cart_remove' || type === 'purchase') delete known.inBag;
  if (type === 'purchase') to.bought[product.id] = now;

  known.score += weight;
  to.products[product.id] = known;
  add(to.categories, product.categoryIds, weight);
  if (product.brand) add(to.brands, [product.brand], weight);
  // Only a chosen version says which colour or size; a view of a product with all of them does not.
  if (activity.options) add(to.options, activity.options, weight);
  if (product.price > 0 && weight > 0) {
    const log = Math.log(product.price);
    to.price.weight += weight;
    to.price.sum += weight * log;
    to.price.squares += weight * log * log;
  }
}

function limited(of: Interests): Interests {
  const { keep } = CONFIG;
  const products = Object.entries(of.products);
  // What is saved or in the bag stays; after that the most recent looks.
  const rank = (p: ProductInterest) => (p.saved || p.inBag ? Infinity : Math.max(p.seen, 0));
  return {
    ...of,
    categories: strongest(of.categories, keep.categories),
    brands: strongest(of.brands, keep.brands),
    options: strongest(of.options, keep.options),
    terms: strongest(of.terms, keep.terms),
    bought: strongest(of.bought, keep.bought),
    products:
      products.length <= keep.products
        ? of.products
        : Object.fromEntries(
            products.sort((a, b) => rank(b[1]) - rank(a[1])).slice(0, keep.products),
          ),
  };
}

/** One profile out of two of the same person: a guest's browser and their account. */
export function merge(a: Interests, b: Interests, now: number): Interests {
  const x = asOf(a, now);
  const y = asOf(b, now);
  const sum = (p: Record<string, number>, q: Record<string, number>) => {
    const out = { ...p };
    for (const [key, score] of Object.entries(q)) out[key] = (out[key] ?? 0) + score;
    return out;
  };
  const products = { ...x.products };
  for (const [id, p] of Object.entries(y.products)) {
    const q = products[id];
    products[id] = q
      ? {
          score: p.score + q.score,
          views: p.views + q.views,
          seen: Math.max(p.seen, q.seen),
          ...(p.saved || q.saved ? { saved: true } : {}),
          ...(p.inBag || q.inBag ? { inBag: true } : {}),
          ...(p.shown || q.shown ? { shown: (p.shown ?? 0) + (q.shown ?? 0) } : {}),
        }
      : p;
  }
  const bought = { ...x.bought };
  for (const [id, at] of Object.entries(y.bought)) bought[id] = Math.max(bought[id] ?? 0, at);
  return limited({
    at: x.at,
    categories: sum(x.categories, y.categories),
    brands: sum(x.brands, y.brands),
    options: sum(x.options, y.options),
    terms: sum(x.terms, y.terms),
    price: {
      weight: x.price.weight + y.price.weight,
      sum: x.price.sum + y.price.sum,
      squares: x.price.squares + y.price.squares,
    },
    products,
    bought,
  });
}

/** Too common to say what someone is after. */
const COMMON = new Set(['the', 'and', 'for', 'with', 'from', 'set', 'new', 'pack', 'sample']);

/**
 * Words worth comparing: lower case, no plural s. What may be a phone number, a code or an
 * address is left out, since shoppers do paste those into a search field.
 */
export function wordsOf(text: string): string[] {
  const words = text
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => !w.includes('@') && (w.match(/\d/g)?.length ?? 0) < 5)
    .join(' ')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w.length > 1 && w.length <= 30 && !COMMON.has(w))
    .map((w) => w.replace(/(?<=...)s$/, ''));
  return [...new Set(words)].slice(0, 12);
}
