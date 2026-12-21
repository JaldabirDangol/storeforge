/**
 * The storefront cart (roadmap task 20): guest cart cookie, server-side prices and totals, stock
 * check, unpublished and deleted variants, expiry, CSRF/Origin rules, limits and isolation
 * between two stores.
 */
import { MAX_CART_LINES } from '@storeforge/contracts';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, nextIp, type CallOptions, type CallResult } from '../support/auth.js';
import { api, must, npr, optionProduct, simpleProduct, type Owner } from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Owner;
let b: Owner;
const hostA = 'a-cart.test.example';
const hostB = 'b-cart.test.example';
const COOKIE = '__Host-store_cart';

beforeAll(async () => {
  await env.start('multi');
  a = await env.createOwner('owner-a@cart.test', 'Cart Shop A');
  b = await env.createOwner('owner-b@cart.test', 'Cart Shop B');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, $2, now()), ($3, $4, now())`,
    [a.businessId, hostA, b.businessId, hostB],
  );
}, 180_000);

afterAll(async () => {
  await env.stop();
});

interface Made {
  productId: string;
  variantIds: string[];
  title: string;
}

/** A published product with `stock` units of each variant. */
async function product(
  owner: Owner = a,
  { stock = 10, body = simpleProduct() as Record<string, unknown>, publish = true } = {},
): Promise<Made> {
  const p = must(await api(env, owner, 'POST', '/products', body), 201).body;
  if (publish) must(await api(env, owner, 'POST', `/products/${p.id}/publish`), 200);
  const variantIds = (p.variants as { id: string }[]).map((v) => v.id);
  for (const id of variantIds) {
    if (stock === 0) continue;
    must(
      await api(env, owner, 'POST', `/inventory/variants/${id}/adjustments`, {
        delta: stock,
        reason: 'received',
      }),
      201,
    );
  }
  return { productId: p.id as string, variantIds, title: p.title as string };
}

/** A browser on one store: keeps the cart cookie and sends the store's own Origin. */
function shopper(host = hostA) {
  let cookie: string | undefined;
  const call = async (method: string, path = '', o: CallOptions = {}): Promise<CallResult> => {
    const r = await env.call(method, `/api/v1/store/cart${path}`, {
      host,
      origin: `https://${host}`,
      ...(cookie ? { cookie } : {}),
      ...o,
    });
    const set = r.setCookies.find((c) => c.startsWith(`${COOKIE}=`));
    if (set) {
      const pair = set.split(';')[0]!;
      cookie = pair === `${COOKIE}=` ? undefined : pair;
    }
    return r;
  };
  return {
    call,
    get: () => call('GET'),
    add: (variantId: string, quantity?: number) =>
      call('POST', '/items', { body: { variantId, ...(quantity ? { quantity } : {}) } }),
    set: (itemId: string, quantity: number) =>
      call('PATCH', `/items/${itemId}`, { body: { quantity } }),
    remove: (itemId: string) => call('DELETE', `/items/${itemId}`),
    get cookie() {
      return cookie;
    },
    set cookie(value: string | undefined) {
      cookie = value;
    },
  };
}

const rows = async (table: 'cart' | 'cart_item') =>
  (await env.sql<{ n: number }>(`select count(*)::int as n from app.${table}`))[0]!.n;

describe('a guest cart', () => {
  it('is empty without a cookie and reading creates nothing', async () => {
    const before = await rows('cart');
    const r = must(await shopper().get(), 200);
    expect(r.body).toEqual({
      lines: [],
      itemCount: 0,
      subtotal: npr(0),
      discounts: [],
      freeShipping: false,
      total: npr(0),
      readyForCheckout: false,
      expiresAt: null,
    });
    expect(r.setCookies).toEqual([]);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(await rows('cart')).toBe(before);
  });

  it('adds, changes and removes lines, pricing them on the server, and survives a reload', async () => {
    const tee = await product(a, { body: optionProduct() });
    const mug = await product(a);
    const s = shopper();
    const first = must(await s.add(tee.variantIds[2]!, 2), 201);
    expect(first.body).toMatchObject({
      itemCount: 2,
      subtotal: npr(5000),
      readyForCheckout: true,
      lines: [
        {
          variantId: tee.variantIds[2],
          productTitle: tee.title,
          variantLabel: 'M / Red',
          quantity: 2,
          unitPrice: npr(2500),
          compareAtPrice: null,
          lineTotal: npr(5000),
          status: 'ok',
          availableQuantity: null,
          image: null,
        },
      ],
    });
    const cookie = first.setCookies.find((c) => c.startsWith(`${COOKIE}=`))!;
    for (const attr of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=2592000']) {
      expect(cookie).toContain(attr);
    }
    expect(cookie).not.toMatch(/Domain=/i);

    // Adding the same variant again adds to the line.
    must(await s.add(tee.variantIds[2]!), 201);
    const two = must(await s.add(mug.variantIds[0]!), 201);
    expect(two.body).toMatchObject({ itemCount: 4, subtotal: npr(7500 + 125000) });
    const [teeLine, mugLine] = two.body.lines;

    const changed = must(await s.set(teeLine.id, 1), 200);
    expect(changed.body.subtotal).toEqual(npr(2500 + 125000));
    const removed = must(await s.remove(mugLine.id), 200);
    expect(removed.body.lines).toHaveLength(1);
    expect(must(await s.get(), 200).body).toEqual(removed.body);

    // Only a hash of the token is stored.
    const token = s.cookie!.split('=')[1]!;
    const stored = await env.sql<{ token_hash: string }>('select token_hash from app.cart');
    const hashes = stored.map((r) => r.token_hash);
    expect(hashes).toContain(createHash('sha256').update(token).digest('hex'));
    expect(hashes).not.toContain(token);
  });

  it('follows later price changes and shows the product image', async () => {
    const p = await product(a);
    const s = shopper();
    must(await s.add(p.variantIds[0]!, 2), 201);
    must(
      await api(env, a, 'PATCH', `/products/${p.productId}/variants/${p.variantIds[0]}`, {
        price: npr(1000),
        compareAtPrice: npr(1500),
      }),
      200,
    );
    const key = 'ab'.repeat(16);
    await env.sql(
      `insert into app.product_image
         (tenant_id, id, product_id, asset_key, width, height, source_format, variants)
       values ($1, gen_random_uuid(), $2, $3, 800, 800, 'png', $4)`,
      [
        a.businessId,
        p.productId,
        key,
        JSON.stringify([
          { width: 800, height: 800, format: 'webp', bytes: 1 },
          { width: 320, height: 320, format: 'webp', bytes: 1 },
        ]),
      ],
    );
    const r = must(await s.get(), 200);
    expect(r.body.subtotal).toEqual(npr(2000));
    expect(r.body.lines[0]).toMatchObject({
      unitPrice: npr(1000),
      compareAtPrice: npr(1500),
      image: { url: `/api/v1/store/media/${key}/w320.webp`, width: 320 },
    });
  });

  it('creates an empty cart once, and never adopts a token it did not issue', async () => {
    const s = shopper();
    must(await s.call('POST'), 201);
    const cookie = s.cookie;
    const before = await rows('cart');
    must(await s.call('POST'), 201);
    expect(s.cookie).toBe(cookie);
    expect(await rows('cart')).toBe(before);

    const planted = `${COOKIE}=${'A'.repeat(43)}`;
    const victim = shopper();
    victim.cookie = planted;
    must(await victim.call('POST'), 201);
    expect(victim.cookie).not.toBe(planted);
  });

  it('refuses client prices, bad quantities and unknown fields', async () => {
    const p = await product(a);
    const variantId = p.variantIds[0];
    const before = await rows('cart');
    for (const body of [
      {},
      { variantId: 'x' },
      { variantId, quantity: 0 },
      { variantId, quantity: -1 },
      { variantId, quantity: 1.5 },
      { variantId, quantity: 1000 },
      { variantId, unitPrice: npr(1) },
      { variantId, tenantId: a.businessId },
    ]) {
      const r = await shopper().call('POST', '/items', { body });
      expect(r.status, JSON.stringify(body)).toBe(422);
    }
    expect((await shopper().set('not-a-uuid', 1)).status).toBe(422);
    expect(await rows('cart')).toBe(before);
  });

  it('caps the number of different items', async () => {
    const p = await product(a);
    const s = shopper();
    must(await s.call('POST'), 201);
    const hash = createHash('sha256').update(s.cookie!.split('=')[1]!).digest('hex');
    await env.sql(
      `insert into app.cart_item (tenant_id, id, cart_id, variant_id, product_title, quantity)
       select c.tenant_id, gen_random_uuid(), c.id, null, 'gone', 1
         from app.cart c, generate_series(1, $2) where c.token_hash = $1`,
      [hash, MAX_CART_LINES],
    );
    const r = await s.add(p.variantIds[0]!);
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('CART_FULL');
  });
});

describe('stock', () => {
  it('refuses more than is available with 409, leaving the cart as it was', async () => {
    const p = await product(a, { stock: 3 });
    const none = await product(a, { stock: 0 });
    const s = shopper();
    const before = await rows('cart');
    const out = await s.add(none.variantIds[0]!);
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    expect(out.setCookies).toEqual([]);
    expect(await rows('cart')).toBe(before);

    const line = must(await s.add(p.variantIds[0]!, 2), 201).body.lines[0];
    const over = await s.add(p.variantIds[0]!, 2);
    expect(over.status).toBe(409);
    expect(over.body.detail).toBe('Only 3 left.');
    expect((await s.set(line.id, 4)).status).toBe(409);
    expect(must(await s.get(), 200).body.lines[0].quantity).toBe(2);
    must(await s.set(line.id, 3), 200);
  });

  it('flags lines that became short, allows lowering them, and reserves nothing', async () => {
    const p = await product(a, { stock: 5 });
    const id = p.variantIds[0]!;
    const s = shopper();
    must(await s.add(id, 5), 201);
    must(await shopper().add(id, 5), 201);
    const adjust = (delta: number) =>
      api(env, a, 'POST', `/inventory/variants/${id}/adjustments`, { delta, reason: 'damaged' });
    must(await adjust(-3), 201);
    let r = must(await s.get(), 200);
    expect(r.body.lines[0]).toMatchObject({ status: 'insufficient_stock', availableQuantity: 2 });
    expect(r.body.readyForCheckout).toBe(false);
    r = must(await s.set(r.body.lines[0].id, 4), 200);
    expect(r.body.lines[0].status).toBe('insufficient_stock');
    must(await adjust(-2), 201);
    r = must(await s.get(), 200);
    expect(r.body.lines[0]).toMatchObject({ status: 'out_of_stock', availableQuantity: 0 });
    expect(r.body.subtotal).toEqual(npr(0));
  });
});

describe('unpublished, archived and deleted variants', () => {
  it('cannot be added: 404, like an id that never existed', async () => {
    const draft = await product(a, { publish: false });
    const archived = await product(a);
    must(await api(env, a, 'DELETE', `/products/${archived.productId}`), 204);
    const foreign = await product(b);
    for (const id of [
      draft.variantIds[0]!,
      archived.variantIds[0]!,
      foreign.variantIds[0]!,
      '00000000-0000-7000-8000-000000000000',
    ]) {
      const r = await shopper().add(id);
      expect(r.status).toBe(404);
      expect(r.body.code).toBe('NOT_FOUND');
    }
  });

  it('stay in the cart as unavailable lines that cannot grow and can be removed', async () => {
    const hidden = await product(a);
    const deleted = await product(a, { body: optionProduct() });
    const s = shopper();
    must(await s.add(hidden.variantIds[0]!), 201);
    must(await s.add(deleted.variantIds[0]!, 2), 201);
    must(await api(env, a, 'POST', `/products/${hidden.productId}/unpublish`), 200);
    // A draft's later title is not shown to shoppers.
    must(
      await api(env, a, 'PATCH', `/products/${hidden.productId}`, { title: 'Secret new name' }),
      200,
    );
    must(
      await api(
        env,
        a,
        'DELETE',
        `/products/${deleted.productId}/variants/${deleted.variantIds[0]}`,
      ),
      204,
    );
    const r = must(await s.get(), 200);
    expect(r.body).toMatchObject({ subtotal: npr(0), readyForCheckout: false, itemCount: 3 });
    expect(r.body.lines).toMatchObject([
      {
        status: 'unavailable',
        variantId: hidden.variantIds[0],
        productTitle: hidden.title,
        productSlug: null,
        unitPrice: null,
        lineTotal: null,
      },
      { status: 'unavailable', variantId: null, variantLabel: 'S / Red' },
    ]);
    const grow = await s.set(r.body.lines[1].id, 3);
    expect(grow.status).toBe(409);
    expect(grow.body.code).toBe('ITEM_UNAVAILABLE');
    must(await s.set(r.body.lines[1].id, 1), 200);
    must(await s.remove(r.body.lines[0].id), 200);
    expect(must(await s.remove(r.body.lines[1].id), 200).body.lines).toEqual([]);
  });
});

describe('expiry', () => {
  it('treats an expired cart as gone, clears the cookie and purges it on the next new cart', async () => {
    const p = await product(a);
    const s = shopper();
    const line = must(await s.add(p.variantIds[0]!), 201).body.lines[0];
    const old = s.cookie!;
    const hash = createHash('sha256').update(old.split('=')[1]!).digest('hex');
    await env.sql(
      `update app.cart set expires_at = now() - interval '1 second' where token_hash = $1`,
      [hash],
    );
    expect((await s.set(line.id, 2)).status).toBe(404);
    const r = must(await s.get(), 200);
    expect(r.body).toMatchObject({ lines: [], expiresAt: null });
    expect(s.cookie).toBeUndefined();

    s.cookie = old;
    const fresh = must(await s.add(p.variantIds[0]!), 201);
    expect(fresh.body.itemCount).toBe(1);
    expect(s.cookie).not.toBe(old);
    expect(await env.sql('select 1 from app.cart where token_hash = $1', [hash])).toEqual([]);
  });

  it('moves forward with every change', async () => {
    const p = await product(a);
    const s = shopper();
    must(await s.add(p.variantIds[0]!), 201);
    await env.sql(`update app.cart set expires_at = now() + interval '1 hour'`);
    const r = must(await s.add(p.variantIds[0]!), 201);
    expect(Date.parse(r.body.expiresAt)).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  });
});

describe('isolation between stores (SEC-TEN-02, SEC-IDOR)', () => {
  it('does not find store A’s cart or lines with store A’s cookie on store B', async () => {
    const p = await product(a);
    const s = shopper();
    const line = must(await s.add(p.variantIds[0]!), 201).body.lines[0];
    const onB = shopper(hostB);
    onB.cookie = s.cookie;
    expect((await onB.set(line.id, 2)).status).toBe(404);
    expect((await onB.remove(line.id)).status).toBe(404);
    expect(must(await onB.get(), 200).body).toMatchObject({ lines: [], expiresAt: null });
    expect(must(await s.get(), 200).body.lines).toHaveLength(1);
  });

  it('does not let one shopper touch another’s line', async () => {
    const p = await product(a);
    const one = shopper();
    const two = shopper();
    const line = must(await one.add(p.variantIds[0]!), 201).body.lines[0];
    must(await two.add(p.variantIds[0]!), 201);
    expect((await two.set(line.id, 2)).status).toBe(404);
    expect((await two.remove(line.id)).status).toBe(404);
    expect((await shopper().remove(line.id)).status).toBe(404);
    expect(must(await one.get(), 200).body.lines[0].quantity).toBe(1);
  });

  it('is a 404 on the dashboard host', async () => {
    const r = await env.call('GET', '/api/v1/store/cart', { host: env.config.adminHost });
    expect(r.status).toBe(404);
  });
});

describe('origin rules (SEC-CSRF-01 to 03)', () => {
  it('refuses cookie writes without the store’s own origin, and writes nothing', async () => {
    const p = await product(a);
    const s = shopper();
    const line = must(await s.add(p.variantIds[0]!), 201).body.lines[0];
    const bad: CallOptions[] = [
      { origin: null },
      { origin: 'https://evil.example' },
      { origin: env.config.adminOrigin },
      { origin: `https://${hostB}` },
      { headers: { 'Sec-Fetch-Site': 'same-site' } },
      { headers: { 'Sec-Fetch-Site': 'cross-site' } },
    ];
    for (const o of bad) {
      const r = await s.call('PATCH', `/items/${line.id}`, { body: { quantity: 2 }, ...o });
      expect(r.status, JSON.stringify(o)).toBe(403);
      expect(r.body.code).toBe('ORIGIN_NOT_ALLOWED');
      expect((await s.call('DELETE', `/items/${line.id}`, o)).status).toBe(403);
    }
    expect(must(await s.get(), 200).body.lines[0].quantity).toBe(1);
    must(
      await s.call('PATCH', `/items/${line.id}`, {
        body: { quantity: 2 },
        origin: null,
        headers: { 'Sec-Fetch-Site': 'same-origin' },
      }),
      200,
    );
  });

  it('refuses another site’s first write too, so it cannot replace a cart', async () => {
    const before = await rows('cart');
    for (const o of [
      { origin: 'https://evil.example' },
      { headers: { 'Sec-Fetch-Site': 'cross-site' } },
    ] satisfies CallOptions[]) {
      const r = await shopper().call('POST', '', o);
      expect(r.status).toBe(403);
      expect(r.setCookies).toEqual([]);
    }
    expect(await rows('cart')).toBe(before);
    // No ambient credentials and no browser headers: a native client or script.
    must(await shopper().call('POST', '', { origin: null }), 201);
  });
});

describe('limits (SEC-ABUSE-08)', () => {
  it('limits new carts per address, not other addresses', async () => {
    const ip = nextIp();
    for (let i = 0; i < 60; i += 1) must(await shopper().call('POST', '', { ip }), 201);
    const r = await shopper().call('POST', '', { ip });
    expect(r.status).toBe(429);
    expect(r.body.code).toBe('RATE_LIMITED');
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    must(await shopper().call('POST'), 201);
    must(await shopper(hostB).call('POST', '', { ip }), 201);
  }, 60_000);

  it('limits changes per address', async () => {
    const ip = nextIp();
    const s = shopper();
    must(await s.call('POST', '', { ip }), 201);
    for (let i = 1; i < 120; i += 1) must(await s.call('POST', '', { ip }), 201);
    expect((await s.call('POST', '', { ip })).status).toBe(429);
    expect((await s.call('GET', '', { ip })).status).toBe(200);
  }, 60_000);
});
