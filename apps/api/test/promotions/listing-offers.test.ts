/**
 * Offers on the storefront lists: conditional offers (tier, bundle, buy X get Y, spend and save)
 * shown as honest lines that never change a price; price filters, the price sort, the "on sale"
 * filter and the price range use the price after live offers; the cached lists follow an offer
 * that starts, ends or is switched off; and cost price reaches only staff who may read products.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv } from '../support/auth.js';
import { api, createTeam, must, npr, simpleProduct, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
let team: Team;
let other: Team;
const host = 'a-listing-offers.test.example';
const otherHost = 'b-listing-offers.test.example';
let categorySlug: string;
let categoryId: string;

/* eslint-disable @typescript-eslint/no-explicit-any */
const admin = async (method: string, path: string, data?: object, status = 200): Promise<any> =>
  must(await api(env, team.owner, method as 'POST', path, data), status).body;

const get = async (path: string, on = host): Promise<any> =>
  must(await env.call('GET', `/api/v1/store${path}`, { host: on, origin: null }), 200).body;
const list = (query = '') => get(`/categories/${categorySlug}${query}`);
const slugs = (page: any) => page.data.map((c: any) => c.slug) as string[];

async function product(title: string, price: number, extra: Record<string, unknown> = {}) {
  const made = await admin(
    'POST',
    '/products',
    simpleProduct({
      title,
      categoryIds: [categoryId],
      variants: [{ price: npr(price) }],
      ...extra,
    }),
    201,
  );
  await admin('POST', `/products/${made.id}/publish`, undefined, 200);
  return { id: made.id as string, slug: made.slug as string, variantId: made.variants[0].id };
}

const offer = (over: Record<string, unknown>) => ({
  name: 'Offer',
  active: true,
  startsAt: null,
  endsAt: null,
  perCustomerLimit: null,
  ...over,
});
const create = async (body: Record<string, unknown>) =>
  (await admin('POST', '/promotions', body, 201)).id as string;
const switchOff = (id: string, body: Record<string, unknown>) =>
  admin('PUT', `/promotions/${id}`, { ...body, active: false });

let cheap: Awaited<ReturnType<typeof product>>;
let dear: Awaited<ReturnType<typeof product>>;

beforeAll(async () => {
  await env.start('multi');
  team = await createTeam(env, 'lo-a');
  other = await createTeam(env, 'lo-b');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, $2, now()), ($3, $4, now())`,
    [team.owner.businessId, host, other.owner.businessId, otherHost],
  );
  const cat = await admin('POST', '/categories', { name: 'Listing offers', published: true }, 201);
  categoryId = cat.id;
  categorySlug = cat.slug;
  cheap = await product('Cheap Tee', 80_000, { brand: 'Alpha' });
  dear = await product('Dear Tee', 100_000, { brand: 'Beta' });
}, 240_000);

afterAll(async () => {
  await env.stop();
});

describe('conditional offers on lists', () => {
  it('states tier, buy X get Y, bundle and spend-and-save without changing the price', async () => {
    const before = await list();
    const price = (slug: string) => before.data.find((c: any) => c.slug === slug).priceFrom;
    expect(before.data.every((c: any) => !c.deals || c.deals.length === 0)).toBe(true);

    const tier = await create(
      offer({
        kind: 'quantity_tier',
        name: 'Multi-buy',
        target: { type: 'products', productIds: [dear.id] },
        tiers: [
          { minQuantity: 2, percentOff: 5 },
          { minQuantity: 4, percentOff: 10 },
        ],
      }),
    );
    const bxgy = await create(
      offer({
        kind: 'buy_x_get_y',
        name: 'Third free',
        target: { type: 'products', productIds: [cheap.id] },
        buyQuantity: 2,
        getQuantity: 1,
        percentOff: 100,
      }),
    );
    const bundle = await create(
      offer({
        kind: 'bundle',
        name: 'Tee pair',
        items: [
          { productId: cheap.id, quantity: 1 },
          { productId: dear.id, quantity: 1 },
        ],
        price: npr(150_000),
      }),
    );
    const spend = await create(
      offer({
        kind: 'order_discount',
        name: 'Spend more',
        minimumSubtotal: npr(500_000),
        value: { type: 'percent', percentOff: 10 },
      }),
    );

    const page = await list();
    const deals = (slug: string) => page.data.find((c: any) => c.slug === slug).deals;
    // At most two lines a card, the more specific first.
    expect(deals(cheap.slug)).toEqual([
      { kind: 'bundle', name: 'Tee pair', text: expect.stringContaining('2 items together for') },
      { kind: 'buy_x_get_y', name: 'Third free', text: 'Buy 2, get 1 free' },
    ]);
    expect(deals(dear.slug)).toHaveLength(2);
    expect(deals(dear.slug)[0].kind).toBe('bundle');
    expect(deals(dear.slug)[1]).toEqual({
      kind: 'quantity_tier',
      name: 'Multi-buy',
      text: 'Buy 2+, save 5% · Buy 4+, save 10%',
    });
    // None of them lowers the price on the card.
    for (const p of [cheap, dear]) {
      const card = page.data.find((c: any) => c.slug === p.slug);
      expect(card.priceFrom).toEqual(price(p.slug));
      expect(card.sale).toBeUndefined();
    }

    // Search shows them too; the spend-and-save line appears when the card has room.
    const found = await get('/search?q=tee');
    expect(found.data.find((c: any) => c.slug === cheap.slug).deals.length).toBeGreaterThan(0);

    // An offer that is switched off disappears from the next read.
    const body = (await admin('GET', `/promotions/${bundle}`)).settings;
    await switchOff(bundle, body);
    const after = await list();
    expect(
      after.data.find((c: any) => c.slug === cheap.slug).deals.map((d: any) => d.kind),
    ).toEqual(['buy_x_get_y', 'order_discount']);
    for (const id of [tier, bxgy, spend]) {
      await switchOff(id, (await admin('GET', `/promotions/${id}`)).settings);
    }
    expect((await list()).data.every((c: any) => (c.deals ?? []).length === 0)).toBe(true);
  });

  it('keeps an offer with a customer limit away from guests', async () => {
    const id = await create(
      offer({
        kind: 'quantity_tier',
        name: 'Members',
        perCustomerLimit: 1,
        target: { type: 'all' },
        tiers: [{ minQuantity: 2, percentOff: 5 }],
      }),
    );
    expect((await list()).data.every((c: any) => (c.deals ?? []).length === 0)).toBe(true);
    await switchOff(id, (await admin('GET', `/promotions/${id}`)).settings);
  });

  it('shows nothing from another store', async () => {
    const id = await create(
      offer({
        kind: 'order_discount',
        name: 'Mine',
        minimumSubtotal: null,
        value: { type: 'percent', percentOff: 10 },
      }),
    );
    const cat = must(
      await api(env, other.owner, 'POST', '/categories', { name: 'Theirs', published: true }),
      201,
    ).body;
    const made = must(
      await api(
        env,
        other.owner,
        'POST',
        '/products',
        simpleProduct({ title: 'Their Tee', categoryIds: [cat.id] }),
      ),
      201,
    ).body;
    must(await api(env, other.owner, 'POST', `/products/${made.id}/publish`), 200);
    const theirs = await get(`/categories/${cat.slug}`, otherHost);
    expect(theirs.data[0].deals ?? []).toEqual([]);
    await switchOff(id, (await admin('GET', `/promotions/${id}`)).settings);
  });
});

describe('prices after offers', () => {
  const discount = (target: object, percentOff = 50, over: Record<string, unknown> = {}) =>
    offer({
      kind: 'product_discount',
      name: 'Half off',
      target,
      value: { type: 'percent', percentOff },
      ...over,
    });

  it('filters, sorts and counts "on sale" by the price shoppers pay', async () => {
    // dear: 100000 -> 50000, cheap stays 80000.
    expect(slugs(await list('?sort=price'))).toEqual([cheap.slug, dear.slug]);
    expect(slugs(await list('?onSale=true'))).toEqual([]);
    expect((await list()).facets.onSale).toBe(false);

    const body = discount({ type: 'products', productIds: [dear.id] });
    const id = await create(body);

    const sorted = await list('?sort=price');
    expect(slugs(sorted)).toEqual([dear.slug, cheap.slug]);
    expect(sorted.data[0].priceFrom).toEqual(npr(50_000));
    expect(slugs(await list('?sort=-price'))).toEqual([cheap.slug, dear.slug]);
    // 60000 and up leaves the discounted tee out; up to 60000 leaves only it.
    expect(slugs(await list('?minPrice=60000'))).toEqual([cheap.slug]);
    expect(slugs(await list('?maxPrice=60000'))).toEqual([dear.slug]);
    expect(slugs(await list('?minPrice=50000&maxPrice=50000'))).toEqual([dear.slug]);
    expect(slugs(await list('?onSale=true'))).toEqual([dear.slug]);
    const facets = (await list()).facets;
    expect(facets.onSale).toBe(true);
    expect(facets.price).toEqual({ min: npr(50_000), max: npr(80_000) });
    // Search follows the same price.
    expect(slugs(await get('/search?q=tee&maxPrice=60000'))).toEqual([dear.slug]);

    // Pages by cursor keep the order of the discounted prices.
    const first = await list('?sort=price&limit=1');
    expect(slugs(first)).toEqual([dear.slug]);
    const second = await list(`?sort=price&limit=1&cursor=${first.page.nextCursor}`);
    expect(slugs(second)).toEqual([cheap.slug]);

    // Switched off: the next read is back on the shelf prices, with no catalog change.
    await switchOff(id, body);
    expect(slugs(await list('?sort=price'))).toEqual([cheap.slug, dear.slug]);
    expect(slugs(await list('?minPrice=60000'))).toEqual([dear.slug, cheap.slug]);
    expect(slugs(await list('?onSale=true'))).toEqual([]);
    expect((await list()).facets.price).toEqual({ min: npr(80_000), max: npr(100_000) });
  });

  it('follows an offer that has not started and one that ends', async () => {
    const soon = new Date(Date.now() + 2500).toISOString();
    const ends = await create(
      discount({ type: 'products', productIds: [dear.id] }, 50, { endsAt: soon }),
    );
    expect(slugs(await list('?maxPrice=60000'))).toEqual([dear.slug]);
    await new Promise((r) => setTimeout(r, 3000));
    // The offer ended by itself: nothing changed in the catalog, yet the list moved.
    expect(slugs(await list('?maxPrice=60000'))).toEqual([]);
    expect(slugs(await list('?sort=price'))).toEqual([cheap.slug, dear.slug]);
    await admin('DELETE', `/promotions/${ends}`, undefined, 204);

    const later = await create(
      discount({ type: 'products', productIds: [dear.id] }, 50, {
        startsAt: new Date(Date.now() + 2500).toISOString(),
      }),
    );
    expect(slugs(await list('?maxPrice=60000'))).toEqual([]);
    await new Promise((r) => setTimeout(r, 3000));
    expect(slugs(await list('?maxPrice=60000'))).toEqual([dear.slug]);
    await switchOff(later, (await admin('GET', `/promotions/${later}`)).settings);
  });

  it('applies brand, category and fixed-amount offers like the cards do', async () => {
    const brand = await create(
      discount({ type: 'brands', brands: ['alpha'] }, 25, { name: 'Alpha week' }),
    );
    // 80000 less 25%; the brand is matched whatever its case.
    const card = (await list()).data.find((c: any) => c.slug === cheap.slug);
    expect(card.priceFrom).toEqual(npr(60_000));
    expect(slugs(await list('?maxPrice=60000'))).toEqual([cheap.slug]);
    await switchOff(brand, (await admin('GET', `/promotions/${brand}`)).settings);

    const fixed = await create(
      offer({
        kind: 'product_discount',
        name: 'Rs 300 off',
        target: { type: 'categories', categoryIds: [categoryId] },
        value: { type: 'fixed', amountOff: npr(30_000) },
      }),
    );
    expect(slugs(await list('?maxPrice=50000'))).toEqual([cheap.slug]);
    expect(slugs(await list('?maxPrice=70000'))).toEqual([dear.slug, cheap.slug]);
    expect((await list()).data.find((c: any) => c.slug === dear.slug).priceFrom).toEqual(
      npr(70_000),
    );
    await switchOff(fixed, (await admin('GET', `/promotions/${fixed}`)).settings);
  });
});

describe('cost price', () => {
  it('is saved per variant and shown only to roles that read products', async () => {
    const made = await admin(
      'POST',
      '/products',
      simpleProduct({ variants: [{ price: npr(90_000), costPrice: npr(55_000) }] }),
      201,
    );
    const variantId = made.variants[0].id as string;
    expect(made.variants[0].costPrice).toEqual(npr(55_000));

    const read = async (actor: typeof team.manager) =>
      api(env, actor, 'GET', `/products/${made.id}`);
    expect(must(await read(team.manager), 200).body.variants[0].costPrice).toEqual(npr(55_000));
    expect(must(await read(team.admin), 200).body.variants[0].costPrice).toEqual(npr(55_000));
    must(await read(team.staff), 403);
    must(await api(env, team.staff, 'GET', `/products/${made.id}/variants`), 403);
    must(await api(env, other.owner, 'GET', `/products/${made.id}`), 404);

    const etag = (await read(team.manager)).headers.etag as string;
    must(
      await api(
        env,
        team.manager,
        'PATCH',
        `/products/${made.id}/variants/${variantId}`,
        { costPrice: npr(60_000) },
        { 'if-match': etag },
      ),
      200,
    );
    expect(must(await read(team.owner), 200).body.variants[0].costPrice).toEqual(npr(60_000));
    // Staff cannot change it, and another store's owner cannot reach the variant.
    must(
      await api(
        env,
        team.staff,
        'PATCH',
        `/products/${made.id}/variants/${variantId}`,
        { costPrice: npr(1) },
        { 'if-match': etag },
      ),
      403,
    );
    // Never on the storefront.
    const pub = JSON.stringify(await get(`/categories/${categorySlug}`));
    expect(pub).not.toContain('costPrice');
    // Cleared with null.
    const fresh = (await read(team.manager)).headers.etag as string;
    const cleared = must(
      await api(
        env,
        team.manager,
        'PATCH',
        `/products/${made.id}/variants/${variantId}`,
        { costPrice: null },
        { 'if-match': fresh },
      ),
      200,
    );
    expect(JSON.stringify(cleared.body)).toContain('"costPrice":null');
  });
});
