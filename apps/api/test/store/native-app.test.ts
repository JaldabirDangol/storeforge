/**
 * The shopper app on the api host: the store named in `X-Store-Id`, the session as a bearer token,
 * the guest cart in `X-Cart-Token`, and online payment whose return address stays on the store
 * host. Caddy strips cookies on the api host; these calls carry none, and no Origin either.
 */
import { CART_TOKEN_HEADER, ORDER_TOKEN_HEADER, STORE_ID_HEADER } from '@storeforge/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreTenantResolver } from '../../src/platform/tenancy/index.js';
import { AuthTestEnv, nextIp, type CallOptions, type CallResult } from '../support/auth.js';
import { api, must, npr, simpleProduct, type Owner } from '../support/catalog.js';

const API_HOST = 'api.native.test.example';
const KHALTI = { secretKey: 'not-a-real-khalti-key', mode: 'test' as const };
const CART = CART_TOKEN_HEADER.toLowerCase();

interface Sent {
  url: string;
  body: Record<string, unknown> | null;
}
const sent: Sent[] = [];
let lookup = 'Initiated';
let pidx = 0;
const realFetch = globalThis.fetch;

/** Khalti, faked at `fetch`, as in the payments suite. */
function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes('khalti.com')) return realFetch(input, init);
  const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : null;
  sent.push({ url, body });
  if (url.endsWith('/epayment/initiate/')) {
    pidx += 1;
    return Promise.resolve(
      Response.json({
        pidx: `pidx-${pidx}`,
        payment_url: `https://test-pay.khalti.com/?pidx=pidx-${pidx}`,
        expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
        expires_in: 1800,
      }),
    );
  }
  const ref = String(body?.pidx);
  const initiated = sent.find((s) => s.url.endsWith('/epayment/initiate/'));
  return Promise.resolve(
    Response.json({
      pidx: ref,
      total_amount: initiated?.body?.amount,
      status: lookup,
      transaction_id: lookup === 'Completed' ? `txn-${ref}` : null,
      fee: 0,
      refunded: false,
    }),
  );
}

interface Store {
  owner: Owner;
  host: string;
  rate: string;
  variant: string;
  slug: string;
  category: string;
}

const env = new AuthTestEnv();
let A: Store;
let B: Store;
/** A business whose only store host is not verified: no store yet. */
let unverified: Owner;

async function setUpStore(email: string, name: string, host: string): Promise<Store> {
  const owner = await env.createOwner(email, name);
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
    [owner.businessId, host],
  );
  const rate = must(
    await api(env, owner, 'POST', '/shipping-zones', {
      name: 'All',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(10000) }],
    }),
    201,
  ).body.rates[0].id as string;
  const category = must(
    await api(env, owner, 'POST', '/categories', { name: 'Shawls', published: true }),
    201,
  ).body;
  const product = must(
    await api(
      env,
      owner,
      'POST',
      '/products',
      simpleProduct({ title: `Pashmina ${name}`, categoryIds: [category.id] }),
    ),
    201,
  ).body;
  must(await api(env, owner, 'POST', `/products/${product.id}/publish`), 200);
  const variant = product.variants[0].id as string;
  must(
    await api(env, owner, 'POST', `/inventory/variants/${variant}/adjustments`, {
      delta: 100,
      reason: 'received',
    }),
    201,
  );
  must(await api(env, owner, 'PATCH', '/settings', { contactEmail: `shop@${host}` }), 200);
  return { owner, host, rate, variant, slug: product.slug, category: category.slug };
}

beforeAll(async () => {
  vi.stubGlobal('fetch', fakeFetch);
  await env.start('multi', [], {
    config: {
      apiHost: API_HOST,
      payments: { holdMinutes: 60, khalti: KHALTI },
      sms: { driver: 'log', hourlyLimit: 1000, dailyLimit: 1000 },
    },
  });
  A = await setUpStore('owner-a@native.test', 'Native Shop A', 'a-native.test.example');
  B = await setUpStore('owner-b@native.test', 'Native Shop B', 'b-native.test.example');
  must(await api(env, A.owner, 'PUT', '/settings/payments', { enabled: ['khalti'] }), 200);
  unverified = await env.createOwner('owner-c@native.test', 'Native Shop C');
  await env.sql(`insert into app.tenant_domain (tenant_id, host) values ($1, $2)`, [
    unverified.businessId,
    'c-native.test.example',
  ]);
}, 180_000);

afterAll(async () => {
  await env.stop();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  sent.length = 0;
  lookup = 'Initiated';
});

/** What the app sends: api host, the store id, no cookie, no Origin, no Fetch Metadata. */
function native(
  method: string,
  path: string,
  store: Store | string | null,
  o: CallOptions = {},
): Promise<CallResult> {
  const id = typeof store === 'string' || store === null ? store : store.owner.businessId;
  return env.call(method, `/api/v1/store${path}`, {
    host: API_HOST,
    origin: null,
    ip: nextIp(),
    ...o,
    headers: { ...(id === null ? {} : { [STORE_ID_HEADER]: id }), ...o.headers },
  });
}

/** The browser on the store host, for comparison. */
const browser = (method: string, path: string, s: Store, o: CallOptions = {}) =>
  env.call(method, `/api/v1/store${path}`, {
    host: s.host,
    origin: `https://${s.host}`,
    ip: nextIp(),
    ...o,
  });

const codeFor = async (to: string, kind: string) =>
  (
    await env.sql<{ code: string }>(
      `select payload->>'code' as code from app.outbox
        where kind = $2 and payload->>'to' = $1 order by id desc limit 1`,
      [to, kind],
    )
  )[0]!.code;

async function signIn(email: string, s: Store): Promise<{ token: string; id: string }> {
  must(await native('POST', '/auth/code', s, { body: { email } }), 202);
  const code = await codeFor(email, 'shopper-code');
  const r = must(
    await native('POST', '/auth/verify', s, {
      body: { email, code },
      headers: { 'X-Client': 'native' },
    }),
    200,
  );
  expect(r.setCookies).toEqual([]);
  return { token: r.body.token as string, id: r.body.customer.id as string };
}

let phone = 9_840_000_000;
const address = (rate: string) => ({
  name: 'Sita Sharma',
  phone: String(++phone),
  province: 'Bagmati',
  district: 'Kathmandu',
  municipality: 'Kathmandu',
  street: 'Ward 4',
  rateId: rate,
});

/** Adds to a new cart on the api host and places the order; returns it and the cart token. */
async function placeNative(
  s: Store,
  paymentMethod: 'cod' | 'khalti',
  bearer?: string,
): Promise<{ id: string; accessToken: string; cart: string }> {
  const added = must(
    await native('POST', '/cart/items', s, {
      body: { variantId: s.variant, quantity: 2 },
      ...(bearer ? { bearer } : {}),
    }),
    201,
  );
  const cart = added.headers[CART] as string;
  const placed = must(
    await native('POST', '/checkout', s, {
      headers: { [CART_TOKEN_HEADER]: cart, 'idempotency-key': randomUUID() },
      body: { email: 'buyer@native.test', ...address(s.rate), paymentMethod },
      ...(bearer ? { bearer } : {}),
    }),
    201,
  ).body;
  return { id: placed.orderId as string, accessToken: placed.accessToken as string, cart };
}

describe('the store from X-Store-Id', () => {
  it('serves the public store routes of the store it names', async () => {
    for (const s of [A, B]) {
      const onHost = must(await browser('GET', '/storefront', s), 200).body;
      const onApi = must(await native('GET', '/storefront', s), 200).body;
      expect(onApi).toEqual(onHost);
    }
    expect(must(await native('GET', '/storefront', A), 200).body.name).not.toBe(
      must(await native('GET', '/storefront', B), 200).body.name,
    );
    const home = must(await native('GET', '/home', A), 200).body;
    expect(JSON.stringify(home)).toContain(A.slug);
    expect(JSON.stringify(home)).not.toContain(B.slug);
    must(await native('GET', `/products/${A.slug}`, A), 200);
    // Another store's product is not found through this store's id.
    must(await native('GET', `/products/${B.slug}`, A), 404);
    const category = must(await native('GET', `/categories/${A.category}`, A), 200).body;
    expect(JSON.stringify(category)).toContain(A.slug);
    const found = must(await native('GET', '/search?q=pashmina', A), 200).body;
    expect(JSON.stringify(found)).toContain(A.slug);
    expect(JSON.stringify(found)).not.toContain(B.slug);
    // Letter case of the id does not matter.
    must(await native('GET', '/storefront', A.owner.businessId.toUpperCase()), 200);
  });

  it('answers a missing, malformed, unknown or unverified id like an unknown host', async () => {
    const unknownHost = await env.call('GET', '/api/v1/store/storefront', {
      host: 'nobody.test.example',
      origin: null,
    });
    expect(unknownHost.status).toBe(404);
    for (const id of [
      null,
      '',
      'not-a-uuid',
      `{${A.owner.businessId}}`,
      A.owner.businessId.replace(/-/g, ''),
      `${A.owner.businessId},${B.owner.businessId}`,
      randomUUID(),
      unverified.businessId,
    ]) {
      const r = await native('GET', '/storefront', id);
      expect(r.status, String(id)).toBe(404);
      expect(r.body.code).toBe('NOT_FOUND');
      expect(r.body.title).toBe(unknownHost.body.title);
    }
    // Unknown ids are cached briefly, like unknown hosts; a host verified later then counts.
    await env.sql(`update app.tenant_domain set verified_at = now() where tenant_id = $1`, [
      unverified.businessId,
    ]);
    must(await native('GET', '/storefront', unverified.businessId), 404);
    env.app.get(StoreTenantResolver).clear();
    must(await native('GET', '/storefront', unverified.businessId), 200);
    await env.sql(`update app.tenant_domain set verified_at = null where tenant_id = $1`, [
      unverified.businessId,
    ]);
    env.app.get(StoreTenantResolver).clear();
  });

  it('is never read on a store host, and store routes never answer on the dashboard host', async () => {
    const r = must(
      await browser('GET', '/storefront', A, {
        headers: { [STORE_ID_HEADER]: B.owner.businessId },
      }),
      200,
    );
    expect(r.body).toEqual(must(await browser('GET', '/storefront', A), 200).body);
    const dashboard = await env.call('GET', '/api/v1/store/storefront', {
      host: env.config.adminHost,
      origin: null,
      headers: { [STORE_ID_HEADER]: A.owner.businessId },
    });
    expect(dashboard.status).toBe(404);
  });

  it('lets a native write through without Origin or Fetch Metadata, but not a foreign page', async () => {
    must(await native('POST', '/cart', A), 201);
    const foreign: Record<string, string>[] = [
      { Origin: 'https://evil.example' },
      { 'Sec-Fetch-Site': 'cross-site' },
      { Origin: `https://${A.host}` },
    ];
    for (const headers of foreign) {
      const r = await native('POST', '/cart', A, { headers });
      expect(r.status, JSON.stringify(headers)).toBe(403);
      expect(r.body.code).toBe('ORIGIN_NOT_ALLOWED');
    }
  });
});

describe('the cart token in X-Cart-Token', () => {
  it('is issued, read and renewed through the header, never a cookie', async () => {
    const added = must(
      await native('POST', '/cart/items', A, { body: { variantId: A.variant, quantity: 1 } }),
      201,
    );
    const token = added.headers[CART] as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(added.setCookies).toEqual([]);
    const headers = { [CART_TOKEN_HEADER]: token };

    const cart = must(await native('GET', '/cart', A, { headers }), 200);
    expect(cart.body.itemCount).toBe(1);
    // A live cart read changes nothing, so no header comes back.
    expect(cart.headers[CART]).toBeUndefined();

    const more = must(
      await native('POST', '/cart/items', A, {
        headers,
        body: { variantId: A.variant, quantity: 2 },
      }),
      201,
    );
    expect(more.headers[CART]).toBe(token);
    expect(more.body.itemCount).toBe(3);
    const itemId = more.body.lines[0].id as string;
    const patched = must(
      await native('PATCH', `/cart/items/${itemId}`, A, { headers, body: { quantity: 5 } }),
      200,
    );
    expect(patched.headers[CART]).toBe(token);
    const removed = must(await native('DELETE', `/cart/items/${itemId}`, A, { headers }), 200);
    expect(removed.headers[CART]).toBe(token);
    expect(removed.body.itemCount).toBe(0);

    // A cart cookie means nothing on the api host.
    const viaCookie = must(
      await native('GET', '/cart', A, { cookie: `__Host-store_cart=${token}` }),
      200,
    );
    expect(viaCookie.body.expiresAt).toBeNull();
  });

  it('ignores a malformed token and tells the app to forget a cart that is gone', async () => {
    for (const bad of ['short', `${'a'.repeat(43)}!`, 'b'.repeat(44)]) {
      const r = must(
        await native('GET', '/cart', A, { headers: { [CART_TOKEN_HEADER]: bad } }),
        200,
      );
      expect(r.body.expiresAt).toBeNull();
      expect(r.headers[CART]).toBeUndefined();
    }
    const token = must(
      await native('POST', '/cart/items', A, { body: { variantId: A.variant } }),
      201,
    ).headers[CART] as string;
    // Store A's cart is not store B's.
    const elsewhere = must(
      await native('GET', '/cart', B, { headers: { [CART_TOKEN_HEADER]: token } }),
      200,
    );
    expect(elsewhere.body.itemCount).toBe(0);
    expect(elsewhere.headers[CART]).toBe('');
    // Expired: the same empty header.
    await env.sql(`update app.cart set expires_at = now() - interval '1 minute'`);
    const expired = must(
      await native('GET', '/cart', A, { headers: { [CART_TOKEN_HEADER]: token } }),
      200,
    );
    expect(expired.body.expiresAt).toBeNull();
    expect(expired.headers[CART]).toBe('');
  });

  it('leaves the browser on the store host with its cookie', async () => {
    const added = must(
      await browser('POST', '/cart/items', A, { body: { variantId: A.variant } }),
      201,
    );
    expect(added.headers[CART]).toBeUndefined();
    expect(added.setCookies.some((c) => c.startsWith('__Host-store_cart='))).toBe(true);
    // The header is not read on a store host.
    const token = added.setCookies[0]!.split(';')[0]!.split('=')[1]!;
    const r = must(
      await browser('GET', '/cart', A, { headers: { [CART_TOKEN_HEADER]: token } }),
      200,
    );
    expect(r.body.expiresAt).toBeNull();
  });
});

describe('a shopper in the app', () => {
  it('signs in by email for a bearer token that works at this store only, and signs out', async () => {
    const me = await signIn('app-user@native.test', A);
    expect(must(await native('GET', '/me', A, { bearer: me.token }), 200).body.id).toBe(me.id);
    // The same token sent with another store's id is no session there.
    must(await native('GET', '/me', B, { bearer: me.token }), 401);
    must(await native('GET', '/me', A), 401);

    must(await native('POST', '/auth/logout', A, { bearer: me.token }), 204);
    must(await native('GET', '/me', A, { bearer: me.token }), 401);
    const [session] = await env.sql<{ revoked: boolean }>(
      `select revoked_at is not null as revoked from app.customer_session where customer_id = $1`,
      [me.id],
    );
    expect(session).toEqual({ revoked: true });
  });

  it('signs in by phone for a bearer token', async () => {
    const number = '+9779841555001';
    must(await native('POST', '/auth/phone/code', A, { body: { phone: number } }), 202);
    const r = must(
      await native('POST', '/auth/phone/verify', A, {
        body: { phone: number, code: await codeFor(number, 'sms-code') },
        headers: { 'X-Client': 'native' },
      }),
      200,
    );
    expect(r.setCookies).toEqual([]);
    expect(r.body).toEqual({ customer: expect.any(Object), token: expect.any(String) });
    must(await native('GET', '/me', A, { bearer: r.body.token }), 200);
  });

  it('checks out, opens the order and reorders into a cart named by the header', async () => {
    const me = await signIn('app-buyer@native.test', A);
    const quote = must(
      await native('POST', '/cart/items', A, {
        bearer: me.token,
        body: { variantId: A.variant, quantity: 1 },
      }),
      201,
    );
    const cart = quote.headers[CART] as string;
    const quoted = must(
      await native('POST', '/checkout/quote', A, {
        bearer: me.token,
        headers: { [CART_TOKEN_HEADER]: cart },
        body: {},
      }),
      200,
    ).body;
    expect(quoted.lines).toHaveLength(1);
    // Without the header the app has no cart.
    const none = await native('POST', '/checkout/quote', A, { bearer: me.token, body: {} });
    expect(JSON.stringify(none.body)).not.toContain(A.variant);

    const placed = must(
      await native('POST', '/checkout', A, {
        bearer: me.token,
        headers: { [CART_TOKEN_HEADER]: cart, 'idempotency-key': randomUUID() },
        body: { ...address(A.rate), paymentMethod: 'cod' },
      }),
      201,
    ).body;
    const order = must(
      await native('GET', `/orders/${placed.orderId}`, A, {
        headers: { [ORDER_TOKEN_HEADER]: placed.accessToken },
      }),
      200,
    ).body;
    expect(order.id).toBe(placed.orderId);
    must(
      await native('GET', `/orders/${placed.orderId}`, B, {
        headers: { [ORDER_TOKEN_HEADER]: placed.accessToken },
      }),
      404,
    );
    must(await native('GET', `/me/orders/${placed.orderId}`, A, { bearer: me.token }), 200);

    // The order mail's status link points at the store host, not at the api host.
    const [mail] = await env.sql<{ url: string }>(
      `select payload->>'url' as url from app.outbox where kind = 'order-placed'
        and payload->'order'->>'number' = $1 and tenant_id = $2`,
      [String(order.number), A.owner.businessId],
    );
    expect(mail!.url).toMatch(new RegExp(`^https://${A.host.replace(/\./g, '\\.')}/orders/`));

    const reordered = must(
      await native('POST', `/me/orders/${placed.orderId}/reorder`, A, { bearer: me.token }),
      200,
    );
    const fresh = reordered.headers[CART] as string;
    expect(fresh).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(reordered.setCookies).toEqual([]);
    const bag = must(
      await native('GET', '/cart', A, { headers: { [CART_TOKEN_HEADER]: fresh } }),
      200,
    ).body;
    expect(bag.itemCount).toBe(1);
  });
});

describe('paying from the app', () => {
  it('hands the provider a return address on the store host, which ends on the order page', async () => {
    const o = await placeNative(A, 'khalti');
    const token = { [ORDER_TOKEN_HEADER]: o.accessToken };
    const started = must(
      await native('POST', `/orders/${o.id}/pay`, A, {
        headers: { ...token, 'idempotency-key': randomUUID() },
      }),
      200,
    ).body;
    expect(started).toMatchObject({ type: 'redirect' });
    const [attempt] = await env.sql<{ id: string }>(
      'select id from app.payment_attempt where order_id = $1',
      [o.id],
    );
    expect(sent[0]!.body).toMatchObject({
      return_url: `https://${A.host}/api/v1/store/payments/${attempt!.id}/return`,
      website_url: `https://${A.host}`,
    });

    // The WebView follows the provider back to the store host and stops at the order page.
    lookup = 'Completed';
    const back = must(
      await env.call('GET', `/api/v1/store/payments/${attempt!.id}/return?pidx=x`, {
        host: A.host,
        origin: null,
      }),
      303,
    );
    expect(back.headers.location).toBe(`https://${A.host}/orders/${o.id}?payment=paid`);
    const seen = must(await native('GET', `/orders/${o.id}`, A, { headers: token }), 200).body;
    expect(seen.payment.status).toBe('paid');
  });

  it('works for a signed-in shopper from the order history too', async () => {
    const me = await signIn('app-payer@native.test', A);
    const o = await placeNative(A, 'khalti', me.token);
    must(
      await native('POST', `/me/orders/${o.id}/pay`, A, {
        bearer: me.token,
        headers: { 'idempotency-key': randomUUID() },
      }),
      200,
    );
    const [attempt] = await env.sql<{ id: string }>(
      'select id from app.payment_attempt where order_id = $1',
      [o.id],
    );
    expect(sent[0]!.body!.return_url).toBe(
      `https://${A.host}/api/v1/store/payments/${attempt!.id}/return`,
    );
    // Another store's id does not reach the order.
    must(
      await native('POST', `/me/orders/${o.id}/pay`, B, {
        bearer: me.token,
        headers: { 'idempotency-key': randomUUID() },
      }),
      401,
    );
  });
});

describe('a single-store install', () => {
  const single = new AuthTestEnv();
  let owner: Owner;
  let other: string;

  beforeAll(async () => {
    await single.start('single', [], { config: { apiHost: API_HOST } });
    owner = await single.createOwner('owner@single-native.test', 'Single Native Shop');
    // A second business with a verified host of its own: not this install's store.
    other = randomUUID();
    await single.sql(
      `insert into app.organization (id, name, slug) values ($1, 'Other', 'other')`,
      [other],
    );
    await single.sql(
      `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, 'other.test.example', now())`,
      [other],
    );
  }, 120_000);

  afterAll(async () => {
    await single.stop();
  });

  const get = (id: string) =>
    single.call('GET', '/api/v1/store/storefront', {
      host: API_HOST,
      origin: null,
      headers: { [STORE_ID_HEADER]: id },
    });

  it('takes only the store of STORE_HOST', async () => {
    const onHost = must(
      await single.call('GET', '/api/v1/store/storefront', {
        host: single.config.storeHost,
        origin: null,
      }),
      200,
    ).body;
    expect(must(await get(owner.businessId), 200).body).toEqual(onHost);
    expect((await get(other)).status).toBe(404);
    expect((await get(randomUUID())).status).toBe(404);
  });
});
