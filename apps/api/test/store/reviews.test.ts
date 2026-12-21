/** Product reviews: only a shopper who received the product writes one; staff can hide it. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, must, npr, simpleProduct, type Owner } from '../support/catalog.js';

const env = new AuthTestEnv();
const host = 'reviews.example.test';
let owner: Owner;
let rate: string;
let slug: string;
let variant: string;

const store = (method: string, path: string, o: CallOptions = {}) =>
  env.call(method, `/api/v1/store${path}`, { host, origin: `https://${host}`, ...o });

beforeAll(async () => {
  await env.start('multi');
  owner = await env.createOwner('owner@reviews.test', 'Review Shop');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
    [owner.businessId, host],
  );
  rate = must(
    await api(env, owner, 'POST', '/shipping-zones', {
      name: 'All',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(100) }],
    }),
    201,
  ).body.rates[0].id as string;
  const product = must(await api(env, owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, owner, 'POST', `/products/${product.id}/publish`), 200);
  slug = product.slug as string;
  variant = product.variants[0].id as string;
  must(
    await api(env, owner, 'POST', `/inventory/variants/${variant}/adjustments`, {
      delta: 10,
      reason: 'received',
    }),
    201,
  );
}, 180_000);

afterAll(async () => {
  await env.stop();
});

async function signIn(email: string) {
  must(await store('POST', '/auth/code', { ip: nextIp(), body: { email } }), 202);
  const [row] = await env.sql<{ code: string }>(
    `select payload->>'code' as code from app.outbox
      where kind = 'shopper-code' and payload->>'to' = $1 order by id desc limit 1`,
    [email],
  );
  const r = must(await store('POST', '/auth/verify', { body: { email, code: row!.code } }), 200);
  return r.setCookies.find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!.split(';')[0]!;
}

/** Places a cash order as the signed-in shopper and has staff deliver it. */
async function buy(email: string, session: string) {
  const ip = nextIp();
  const added = must(
    await store('POST', '/cart/items', {
      ip,
      cookie: session,
      body: { variantId: variant, quantity: 1 },
    }),
    201,
  );
  const cart = added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  const placed = must(
    await store('POST', '/checkout', {
      ip,
      cookie: `${cart}; ${session}`,
      headers: { 'idempotency-key': randomUUID() },
      body: {
        email,
        name: 'Sita Sharma',
        phone: '9810000001',
        province: 'Bagmati',
        district: 'Kathmandu',
        municipality: 'Kathmandu',
        street: 'Ward 4',
        rateId: rate,
        paymentMethod: 'cod',
      },
    }),
    201,
  ).body;
  return placed.orderId as string;
}

const written = { rating: 4, title: 'Good', body: 'Wears well.', authorName: 'Sita' };

describe('product reviews', () => {
  it('takes one only from a shopper who received the product, and lets staff hide it', async () => {
    must(await store('GET', `/me/reviews/${slug}`), 401);
    const session = await signIn('buyer@reviews.test');
    const put = () => store('PUT', `/me/reviews/${slug}`, { cookie: session, body: written });
    must(await put(), 403);
    const order = await buy('buyer@reviews.test', session);
    // Ordered is not received.
    must(await put(), 403);
    for (const step of ['confirm', 'ship', 'deliver']) {
      const sent = await api(env, owner, 'POST', `/orders/${order}/${step}`, {});
      expect(sent.status, step).toBeLessThan(300);
    }
    expect(must(await put(), 200).body.review).toEqual({ ...written, hidden: false, photos: [] });
    // Writing again replaces it.
    must(
      await store('PUT', `/me/reviews/${slug}`, {
        cookie: session,
        body: { ...written, rating: 5 },
      }),
      200,
    );

    const page = async () => must(await store('GET', `/products/${slug}`), 200).body;
    expect((await page()).reviews).toMatchObject({
      summary: { average: 5, count: 1 },
      stars: [0, 0, 0, 0, 1],
      latest: [{ title: 'Good', authorName: 'Sita' }],
    });

    // Sorting by rating reads the reviews, so it sees one written a moment ago.
    const newer = must(
      await api(env, owner, 'POST', '/products', simpleProduct({ title: 'Product unrated' })),
      201,
    ).body;
    must(await api(env, owner, 'POST', `/products/${newer.id}/publish`), 200);
    const found = must(await store('GET', '/search?q=product&sort=-rating'), 200).body.data;
    expect(found.map((p: { slug: string }) => p.slug)).toEqual([slug, newer.slug]);

    const [review] = must(await api(env, owner, 'GET', '/reviews'), 200).body.data;
    must(await api(env, owner, 'PATCH', `/reviews/${review.id}`, { hidden: true }), 200);
    expect((await page()).reviews).toMatchObject({ summary: null, latest: [] });
    // The author cannot bring it back by writing again.
    expect(must(await put(), 200).body.review.hidden).toBe(true);

    const other = await env.createOwner('other@reviews.test', 'Other Shop');
    must(await api(env, other, 'PATCH', `/reviews/${review.id}`, { hidden: false }), 404);
    expect(must(await api(env, other, 'GET', '/reviews'), 200).body.data).toEqual([]);
  });
});
