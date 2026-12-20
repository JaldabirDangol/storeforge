/** The scoring rules, without a database: what is learned, how it fades, what is picked. */
import { describe, expect, it } from 'vitest';
import { RECOMMENDATION_CONFIG as CONFIG } from '../../src/modules/recommendations/config.js';
import {
  asOf,
  learn,
  merge,
  noInterests,
  wordsOf,
  type Activity,
  type Interests,
  type ProductFeatures,
} from '../../src/modules/recommendations/interests.js';
import {
  behaviour,
  certainty,
  diversify,
  rank,
  similarity,
  type Scored,
} from '../../src/modules/recommendations/ranking.js';
import { salesOf, trendOf } from '../../src/modules/recommendations/signals.worker.js';
import { build } from '../../src/modules/recommendations/store-index.js';
import { withOrders } from '../../src/modules/recommendations/recommendations.service.js';
import { answer, hasTaste, type Question } from '../../src/modules/recommendations/strategies.js';

const T0 = Date.UTC(2026, 0, 10);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const product = (id: string, over: Partial<ProductFeatures> = {}): ProductFeatures => ({
  id,
  title: id,
  words: wordsOf(id),
  brand: null,
  categoryIds: ['shoes'],
  parentIds: [],
  options: [],
  price: 100_000,
  publishedAt: T0 - 90 * DAY,
  variantIds: [`v-${id}`],
  ...over,
});
const view = (p: ProductFeatures): Activity => ({ type: 'product_view', product: p });
const after = (...steps: [number, Activity][]): Interests =>
  steps.reduce((so, [at, a]) => learn(so, [a], at), noInterests(T0));

describe('weights are consistent', () => {
  it('adds each set of shares up to 1', () => {
    for (const shares of [CONFIG.blend, CONFIG.behaviour, CONFIG.similarity]) {
      expect(Object.values(shares).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    }
  });
});

describe('learning interests', () => {
  const p = product('boot', { brand: 'peak', options: ['size:42'] });

  it('weighs each activity as configured', () => {
    for (const type of ['gallery', 'wishlist_add', 'cart_add', 'purchase'] as const) {
      const got = learn(noInterests(T0), [{ type, product: p }], T0);
      expect(got.categories.shoes, type).toBe(CONFIG.activity[type]);
      expect(got.brands.peak, type).toBe(CONFIG.activity[type]);
    }
  });

  it('counts a reload once, and coming back for more than a first look', () => {
    const reloaded = after([T0, view(p)], [T0 + 5 * MIN, view(p)]);
    expect(reloaded.products.boot).toMatchObject({ views: 1 });
    expect(reloaded.categories.shoes).toBeLessThanOrEqual(1);
    const back = after([T0, view(p)], [T0 + 60 * MIN, view(p)]);
    expect(back.products.boot!.views).toBe(2);
    expect(back.products.boot!.score).toBeCloseTo(3, 1);
  });

  it('does not take one view for a taste, but takes a search or a saved product for one', () => {
    expect(hasTaste(after([T0, view(p)]))).toBe(false);
    expect(hasTaste(after([T0, { type: 'search', words: ['boot'] }]))).toBe(true);
    expect(hasTaste(after([T0, { type: 'wishlist_add', product: p }]))).toBe(true);
    expect(certainty(1)).toBeLessThan(0.2);
  });

  it('halves after the half-life', () => {
    const then = learn(noInterests(T0), [{ type: 'cart_add', product: p }], T0);
    expect(asOf(then, T0 + CONFIG.halfLifeMs).categories.shoes).toBeCloseTo(4);
    expect(asOf(then, T0 + 2 * CONFIG.halfLifeMs).categories.shoes).toBeCloseTo(2);
  });

  it('takes a removal off without going below nothing', () => {
    const removed = after(
      [T0, { type: 'cart_add', product: p }],
      [T0, { type: 'cart_remove', product: p }],
    );
    expect(removed.categories.shoes).toBe(5);
    expect(removed.products.boot!.inBag).toBeUndefined();
    const only = after([T0, { type: 'cart_remove', product: p }]);
    expect(only.categories.shoes).toBeUndefined();
    expect(only.products.boot!.score).toBe(-3);
  });

  it('learns a colour or size only from a chosen version', () => {
    expect(after([T0, view(p)]).options).toEqual({});
    const chosen = after([T0, { type: 'variant_select', product: p, options: ['size:42'] }]);
    expect(chosen.options).toEqual({ 'size:42': 3 });
  });

  it('stays bounded however much is looked at', () => {
    const many = Array.from({ length: 500 }, (_, i) =>
      view(product(`p${i}`, { categoryIds: [`c${i}`], brand: `b${i}` })),
    );
    const got = learn(noInterests(T0), many, T0);
    expect(Object.keys(got.products)).toHaveLength(CONFIG.keep.products);
    expect(Object.keys(got.categories)).toHaveLength(CONFIG.keep.categories);
    expect(JSON.stringify(got).length).toBeLessThan(32_000);
  });

  it('merges a guest and an account by adding, without changing either', () => {
    const guest = after([T0, view(p)], [T0, { type: 'wishlist_add', product: p }]);
    const account = after([
      T0,
      { type: 'purchase', product: product('lamp', { categoryIds: ['home'] }) },
    ]);
    const before = structuredClone([guest, account]);
    const both = merge(account, guest, T0);
    expect(both.categories).toEqual({ shoes: 6, home: 10 });
    expect(both.products.boot).toMatchObject({ saved: true, views: 1 });
    expect(Object.keys(both.bought)).toEqual(['lamp']);
    expect([guest, account]).toEqual(before);
  });

  it('keeps no address, number or code out of a search', () => {
    expect(wordsOf('Red shoes sita@example.com 9810000001')).toEqual(['red', 'shoe']);
  });
});

describe('similarity', () => {
  const trail = product('Trail Running Shoe', { brand: 'peak', price: 900_000 });
  it('prefers the same kind, brand and price', () => {
    const close = product('Road Running Shoe', { brand: 'peak', price: 950_000 });
    const far = product('Rubber Sandal', { brand: 'other', price: 60_000 });
    expect(similarity(trail, close)).toBeGreaterThan(similarity(trail, far));
    expect(similarity(trail, trail)).toBeLessThanOrEqual(1);
  });
  it('is nothing for another category, however alike the rest', () => {
    const mug = product('Trail Running Shoe Mug', {
      brand: 'peak',
      price: 900_000,
      categoryIds: ['kitchen'],
    });
    expect(similarity(trail, mug)).toBe(0);
  });
  it('puts a sibling category below the same one', () => {
    const inSub = (c: string) => product('x', { categoryIds: [c, 'shoes'], parentIds: ['shoes'] });
    expect(similarity(inSub('running'), inSub('running'))).toBeGreaterThan(
      similarity(inSub('running'), inSub('formal')),
    );
  });
});

describe('ranking', () => {
  const ctx = {
    now: T0,
    seed: 's',
    anchors: [],
    popularity: new Map<string, number>(),
    together: new Map<string, number>(),
    names: new Map<string, readonly string[]>([['home', ['home']]]),
  };
  const shoe = product('shoe');
  const lamp = product('lamp', { categoryIds: ['home'] });
  const order = (interests: Interests | null, more = {}) =>
    rank([shoe, lamp], { ...ctx, interests, ...more }).map((s) => s.product.id);

  it('follows what each shopper did', () => {
    expect(order(after([T0, { type: 'cart_add', product: shoe }]))[0]).toBe('shoe');
    expect(order(after([T0, { type: 'cart_add', product: lamp }]))[0]).toBe('lamp');
    expect(order(after([T0, { type: 'search', words: ['home'] }]))[0]).toBe('lamp');
  });
  it('falls back to what is popular', () => {
    expect(order(null, { popularity: new Map([['lamp', 1]]) })[0]).toBe('lamp');
  });
  it('lowers what keeps being shown and not opened', () => {
    const shown = learn(
      noInterests(T0),
      Array.from({ length: 5 }, () => ({
        type: 'recommendation_view' as const,
        productIds: ['lamp'],
      })),
      T0,
    );
    const popular = new Map([
      ['lamp', 1],
      ['shoe', 0.9],
    ]);
    expect(order(null, { popularity: popular })[0]).toBe('lamp');
    expect(order(shown, { popularity: popular })[0]).toBe('shoe');
  });
  it('scores a liked price above a far one', () => {
    const likes = after([T0, { type: 'cart_add', product: shoe }]);
    const at = (price: number) => behaviour(product('n', { price }), likes, ctx.names);
    expect(at(110_000)).toBeGreaterThan(at(5_000_000));
  });
});

describe('variety', () => {
  const list = (n: number, brand: string, from: number): Scored[] =>
    Array.from({ length: n }, (_, i) => ({
      product: product(`${brand}${i}`, { brand }),
      score: from - i / 100,
    }));
  it('keeps one brand to its share when there are others', () => {
    const picked = diversify([...list(6, 'a', 1), ...list(3, 'b', 0.5), ...list(3, 'c', 0.4)], 4);
    expect(picked.filter((p) => p.brand === 'a')).toHaveLength(2);
  });
  it('still fills the list when there is only one brand, without repeats', () => {
    const picked = diversify(list(6, 'a', 1), 4);
    expect(new Set(picked.map((p) => p.id)).size).toBe(4);
  });
});

describe('trends and sales', () => {
  it('is growth, not size: a steady best seller does not trend', () => {
    expect(trendOf(100, 300)).toBe(0);
    expect(trendOf(40, 12)).toBeGreaterThan(0);
    expect(trendOf(CONFIG.trending.least - 1, 0)).toBe(0);
  });
  it('counts recent sales more', () => {
    expect(salesOf(10, 0)).toBeGreaterThan(salesOf(0, 30));
  });
});

describe('strategies', () => {
  const at = new Date(T0 - 5 * DAY);
  const raw = (id: string, category: string, brand: string | null = null) => ({
    id,
    slug: id,
    title: id,
    brand,
    publishedAt: at,
    price: 1000,
    variantIds: [`v-${id}`],
    categoryIds: [category],
    options: [],
  });
  const index = build({
    products: [
      raw('laptop', 'computers', 'Apex'),
      raw('laptop-two', 'computers', 'Bolt'),
      raw('mouse', 'accessories', 'Apex'),
      raw('sleeve', 'accessories', 'Cosy'),
    ],
    categories: ['computers', 'accessories'].map((id) => ({
      id,
      slug: id,
      name: id,
      parentId: null,
    })) as never,
  });
  const laptop = index.byId.get('laptop')!;
  const ask = (over: Partial<Question> = {}): Question => ({
    now: T0,
    seed: '',
    placement: 'product',
    index,
    interests: null,
    about: [laptop],
    trending: new Map(),
    sales: new Map(),
    popularity: new Map(),
    together: new Map(),
    complements: new Map(),
    ...over,
  });
  const ids = (s: Parameters<typeof answer>[0], q: Question) =>
    answer(s, q)?.ranked.map((r) => r.product.id);

  it('says nothing without evidence', () => {
    const nobody = ask({ about: [] });
    for (const s of ['for-you', 'browsing', 'interest', 'similar', 'together', 'brand'] as const) {
      expect(answer(s, nobody), s).toBeNull();
    }
    expect(ids('together', ask())).toEqual([]);
    expect(ids('complementary', ask())).toEqual([]);
    expect(ids('trending', ask())).toEqual([]);
  });
  it('offers things to go with a product, not another of it', () => {
    const complements = new Map([
      ['laptop-two', 1],
      ['mouse', 0.5],
    ]);
    expect(ids('complementary', ask({ complements }))).toEqual(['mouse']);
  });
  it('gives a first visit to a new store the products its home page does not show yet', () => {
    const products = Array.from({ length: 12 }, (_, i) => raw(`p${i}`, 'computers'));
    const big = build({ products, categories: [] });
    const got = answer('new', ask({ about: [], placement: 'home', index: big }))!;
    expect(got.title).toBe('More to explore');
    expect(got.ranked.map((r) => r.product.id).toSorted()).toEqual(['p10', 'p11', 'p8', 'p9']);
  });
  it('finds the same brand by any spelling, and names it as the shop does', () => {
    const a = answer('brand', ask())!;
    expect(a.title).toBe('More from Apex');
    expect(a.ranked.map((r) => r.product.id)).toEqual(['mouse']);
  });
  it('never suggests what was just bought or is in the bag', () => {
    const interests = after(
      [T0, { type: 'purchase', product: index.byId.get('mouse')! }],
      [T0, { type: 'cart_add', product: index.byId.get('sleeve')! }],
    );
    const q = ask({ interests, about: [] });
    expect(ids('for-you', q)).not.toEqual(expect.arrayContaining(['mouse']));
    expect(ids('for-you', q)).not.toContain('sleeve');
    expect(ids('new', q)).toEqual(['laptop', 'laptop-two']);
  });
  it('knows a customer from their orders when there is nothing else', () => {
    const got = withOrders(null, [{ variantId: 'v-mouse', at }], index, T0)!;
    expect(got.categories.accessories).toBeGreaterThan(5);
    expect(got.bought.mouse).toBe(at.getTime());
  });
});
