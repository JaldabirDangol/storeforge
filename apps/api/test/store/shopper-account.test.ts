/**
 * What a shopper does with their own account: saved addresses, the wishlist, reorder, cancelling
 * a pending order, the device list and deleting the account. Two stores on one install, so every
 * route is also tried across stores, and with another shopper of the same store.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, must, npr, simpleProduct, type Owner } from '../support/catalog.js';

const env = new AuthTestEnv();

interface Store {
  owner: Owner;
  host: string;
  rate: string;
  product: { id: string; slug: string };
  variant: string;
}
let A: Store;
let B: Store;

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
      rates: [{ name: 'Standard', amount: npr(100) }],
    }),
    201,
  ).body.rates[0].id as string;
  const product = must(await api(env, owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, owner, 'POST', `/products/${product.id}/publish`), 200);
  const variant = product.variants[0].id as string;
  must(
    await api(env, owner, 'POST', `/inventory/variants/${variant}/adjustments`, {
      delta: 100,
      reason: 'received',
    }),
    201,
  );
  return { owner, host, rate, product: { id: product.id, slug: product.slug }, variant };
}

beforeAll(async () => {
  await env.start('multi');
  A = await setUpStore('owner-a@account.test', 'Account Shop A', 'a-account.test.example');
  B = await setUpStore('owner-b@account.test', 'Account Shop B', 'b-account.test.example');
}, 180_000);

afterAll(async () => {
  await env.stop();
});

const store = (method: string, path: string, s: Store, o: CallOptions = {}) =>
  env.call(method, `/api/v1/store${path}`, {
    host: s.host,
    origin: `https://${s.host}`,
    ip: nextIp(),
    ...o,
  });

const mailed = async (email: string, kind: string) =>
  (
    await env.sql<{ code: string }>(
      `select payload->>'code' as code from app.outbox
        where kind = $2 and payload->>'to' = $1 order by id desc limit 1`,
      [email, kind],
    )
  )[0]?.code;

async function signIn(email: string, s: Store, headers: Record<string, string> = {}) {
  must(await store('POST', '/auth/code', s, { body: { email } }), 202);
  const code = await mailed(email, 'shopper-code');
  const r = must(await store('POST', '/auth/verify', s, { body: { email, code }, headers }), 200);
  const cookie = r.setCookies
    .find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!
    .split(';')[0]!;
  return { id: r.body.customer.id as string, cookie, email };
}

let phone = 9_820_000_000;

async function order(s: Store, email: string, session?: string, quantity = 2) {
  const added = must(
    await store('POST', '/cart/items', s, { body: { variantId: s.variant, quantity } }),
    201,
  );
  const cart = added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  const placed = must(
    await store('POST', '/checkout', s, {
      cookie: session ? `${cart}; ${session}` : cart,
      headers: { 'idempotency-key': randomUUID() },
      body: {
        email,
        name: 'Sita Sharma',
        phone: String(++phone),
        province: 'Bagmati',
        district: 'Kathmandu',
        municipality: 'Kathmandu',
        street: 'Ward 4',
        rateId: s.rate,
        paymentMethod: 'cod',
      },
    }),
    201,
  ).body;
  return { id: placed.orderId as string, token: placed.accessToken as string };
}

const stock = async (s: Store) =>
  (
    await env.sql<{ available: number }>(
      'select available from app.inventory_level where variant_id = $1',
      [s.variant],
    )
  )[0]!.available;

const address = (street: string, extra: Record<string, unknown> = {}) => ({
  name: 'Sita Sharma',
  phone: '9800000000',
  province: 'Bagmati',
  district: 'Kathmandu',
  municipality: 'Kathmandu',
  street,
  ...extra,
});

describe('without an SMS provider', () => {
  it('offers email only and answers phone sign-in with SMS_NOT_AVAILABLE', async () => {
    expect(must(await store('GET', '/auth/methods', A), 200).body.phone).toBe(false);
    const phone = '9801234567';
    for (const [path, body] of [
      ['/auth/phone/code', { phone }],
      ['/auth/phone/verify', { phone, code: '123456' }],
    ] as const) {
      const r = must(await store('POST', path, A, { body }), 409);
      expect(r.body.code).toBe('SMS_NOT_AVAILABLE');
    }
  });
});

describe('routes need a shopper session of this store', () => {
  it('answers 401 without one, with another store’s, and refuses a cross-site write', async () => {
    const atB = await signIn('other-store@account.test', B);
    const id = randomUUID();
    const routes: [string, string][] = [
      ['GET', '/me/addresses'],
      ['POST', '/me/addresses'],
      ['PATCH', `/me/addresses/${id}`],
      ['DELETE', `/me/addresses/${id}`],
      ['GET', '/me/wishlist'],
      ['POST', '/me/wishlist'],
      ['DELETE', `/me/wishlist/${A.product.slug}`],
      ['GET', '/me/sessions'],
      ['POST', '/me/sessions/sign-out-others'],
      ['DELETE', `/me/sessions/${id}`],
      ['POST', `/me/orders/${id}/cancel`],
      ['POST', `/me/orders/${id}/reorder`],
      ['POST', '/me/deletion/code'],
      ['POST', '/me/deletion'],
    ];
    for (const [method, path] of routes) {
      for (const cookie of [undefined, atB.cookie]) {
        const res = await store(method, path, A, cookie ? { cookie } : {});
        expect([method, path, res.status]).toEqual([method, path, 401]);
      }
      if (method === 'GET') continue;
      const foreign = await store(method, path, A, {
        cookie: atB.cookie,
        origin: 'https://evil.example',
      });
      expect([method, path, foreign.status]).toEqual([method, path, 403]);
    }
  });
});

describe('saved addresses', () => {
  it('keeps one default, and another shopper cannot see or change them', async () => {
    const me = await signIn('addresses@account.test', A);
    const other = await signIn('nosy@account.test', A);
    const at = (method: string, path: string, cookie: string, body?: unknown) =>
      store(method, `/me/addresses${path}`, A, { cookie, ...(body ? { body } : {}) });

    const first = must(await at('POST', '', me.cookie, address('One')), 201).body;
    expect(first.isDefault).toBe(true);
    const second = must(await at('POST', '', me.cookie, address('Two')), 201).body;
    expect(second.isDefault).toBe(false);
    must(await at('PATCH', `/${second.id}`, me.cookie, { isDefault: true }), 200);
    let list = must(await at('GET', '', me.cookie), 200).body.data;
    expect(
      list.map((a: { street: string; isDefault: boolean }) => [a.street, a.isDefault]),
    ).toEqual([
      ['Two', true],
      ['One', false],
    ]);

    expect(must(await at('GET', '', other.cookie), 200).body.data).toEqual([]);
    expect((await at('PATCH', `/${first.id}`, other.cookie, { street: 'Taken' })).status).toBe(404);
    expect((await at('DELETE', `/${first.id}`, other.cookie)).status).toBe(404);
    expect(
      (await at('POST', '', me.cookie, { ...address('x'), customerId: other.id })).status,
    ).toBe(422);

    must(await at('DELETE', `/${second.id}`, me.cookie), 204);
    list = must(await at('GET', '', me.cookie), 200).body.data;
    expect(list).toEqual([expect.objectContaining({ street: 'One', isDefault: true })]);

    for (let i = 0; i < 9; i += 1) must(await at('POST', '', me.cookie, address(`n${i}`)), 201);
    expect((await at('POST', '', me.cookie, address('eleventh'))).body.code).toBe('ADDRESS_LIMIT');
  });
});

describe('wishlist', () => {
  it('merges a browser list, ignores what is not for sale here, and is per shopper', async () => {
    const me = await signIn('wishes@account.test', A);
    const other = await signIn('wishes-other@account.test', A);
    const second = must(
      await api(env, A.owner, 'POST', '/products', simpleProduct({ title: 'Second thing' })),
      201,
    ).body;
    const call = (method: string, path: string, cookie: string, body?: unknown) =>
      store(method, `/me/wishlist${path}`, A, { cookie, ...(body ? { body } : {}) });

    // A draft and an unknown slug are dropped.
    let res = must(
      await call('POST', '', me.cookie, { slugs: [A.product.slug, second.slug, 'nothing-here'] }),
      200,
    );
    expect(res.body.slugs).toEqual([A.product.slug]);
    must(await api(env, A.owner, 'POST', `/products/${second.id}/publish`), 200);
    res = must(await call('POST', '', me.cookie, { slugs: [second.slug, A.product.slug] }), 200);
    expect(res.body.slugs.sort()).toEqual([A.product.slug, second.slug].sort());
    expect(must(await call('GET', '', other.cookie), 200).body.slugs).toEqual([]);

    must(await call('DELETE', `/${second.slug}`, me.cookie), 204);
    must(await call('DELETE', '/nothing-here', me.cookie), 204);
    expect(must(await call('GET', '', me.cookie), 200).body.slugs).toEqual([A.product.slug]);
  });
});

describe('cancelling an order', () => {
  it('restocks, records and mails once, only while pending and only one’s own', async () => {
    const me = await signIn('cancel@account.test', A);
    const other = await signIn('cancel-other@account.test', A);
    const before = await stock(A);
    const mine = await order(A, me.email, me.cookie);
    expect(await stock(A)).toBe(before - 2);
    const cancel = (id: string, cookie: string) =>
      store('POST', `/me/orders/${id}/cancel`, A, { cookie });

    expect((await cancel(mine.id, other.cookie)).status).toBe(404);
    const results = await Promise.all([cancel(mine.id, me.cookie), cancel(mine.id, me.cookie)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await stock(A)).toBe(before);
    const mail = await env.sql<{ by: boolean }>(
      `select (payload->'order'->>'cancelledByShopper')::boolean as by from app.outbox
        where kind = 'order-cancelled' and payload->>'to' = $1`,
      [me.email],
    );
    expect(mail).toEqual([{ by: true }]);

    const confirmed = await order(A, me.email, me.cookie);
    must(await api(env, A.owner, 'POST', `/orders/${confirmed.id}/confirm`), 200);
    expect((await cancel(confirmed.id, me.cookie)).body.code).toBe('ORDER_NOT_CANCELLABLE');
    const atB = await order(B, me.email);
    expect((await cancel(atB.id, me.cookie)).status).toBe(404);
  });

  it('records a refund when the order was already paid', async () => {
    const me = await signIn('cancel-paid@account.test', A);
    const paid = await order(A, me.email, me.cookie);
    must(await api(env, A.owner, 'POST', `/orders/${paid.id}/payment/confirm`, {}), 200);
    must(await store('POST', `/me/orders/${paid.id}/cancel`, A, { cookie: me.cookie }), 200);
    const owed = await env.sql<{ by: string | null }>(
      'select created_by_user_id as by from app.refund where order_id = $1',
      [paid.id],
    );
    expect(owed).toEqual([{ by: null }]);
  });
});

describe('reorder', () => {
  it('fills the bag as far as stock goes and says what was left out', async () => {
    const me = await signIn('reorder@account.test', A);
    const other = await signIn('reorder-other@account.test', A);
    const past = await order(A, me.email, me.cookie, 3);
    const reorder = (cookie: string) =>
      store('POST', `/me/orders/${past.id}/reorder`, A, { cookie });
    expect((await reorder(other.cookie)).status).toBe(404);

    const full = must(await reorder(me.cookie), 200);
    expect(full.body.cart.itemCount).toBe(3);
    expect(full.body.missed).toEqual([]);
    expect(full.setCookies.some((c) => c.startsWith('__Host-store_cart='))).toBe(true);

    const left = await stock(A);
    await env.sql('update app.inventory_level set available = 1 where variant_id = $1', [
      A.variant,
    ]);
    const short = must(await reorder(me.cookie), 200);
    expect(short.body.missed).toEqual([expect.objectContaining({ requested: 3, added: 1 })]);
    await env.sql('update app.inventory_level set available = $2 where variant_id = $1', [
      A.variant,
      left,
    ]);
  });
});

describe('devices', () => {
  it('lists sessions and signs out others, never another shopper’s', async () => {
    const phoneSession = await signIn('devices@account.test', A, { 'user-agent': 'Phone' });
    const laptop = await signIn('devices@account.test', A, { 'user-agent': 'Laptop' });
    const other = await signIn('devices-other@account.test', A);
    const list = async (cookie: string) =>
      must(await store('GET', '/me/sessions', A, { cookie }), 200).body.data as {
        id: string;
        userAgent: string | null;
        current: boolean;
      }[];

    const seen = await list(laptop.cookie);
    expect(seen.map((d) => [d.userAgent, d.current]).sort()).toEqual([
      ['Laptop', true],
      ['Phone', false],
    ]);
    const phoneId = seen.find((d) => !d.current)!.id;
    expect(
      (await store('DELETE', `/me/sessions/${phoneId}`, A, { cookie: other.cookie })).status,
    ).toBe(404);
    must(await store('POST', '/me/sessions/sign-out-others', A, { cookie: laptop.cookie }), 204);
    expect((await store('GET', '/me', A, { cookie: phoneSession.cookie })).status).toBe(401);
    expect(await list(laptop.cookie)).toHaveLength(1);
    expect((await store('GET', '/me', A, { cookie: other.cookie })).status).toBe(200);
  });
});

describe('deleting the account', () => {
  it('waits for open orders, needs its own code, erases personal data and keeps the books', async () => {
    const email = 'leaving@account.test';
    const me = await signIn(email, A);
    const elsewhere = await signIn(email, B);
    const open = await order(A, email, me.cookie);
    must(
      await store('POST', '/me/addresses', A, { cookie: me.cookie, body: address('Secret 1') }),
      201,
    );
    must(
      await store('POST', '/me/wishlist', A, {
        cookie: me.cookie,
        body: { slugs: [A.product.slug] },
      }),
      200,
    );
    const askCode = () => store('POST', '/me/deletion/code', A, { cookie: me.cookie });
    const remove = (code: string) =>
      store('POST', '/me/deletion', A, { cookie: me.cookie, body: { code } });

    expect((await askCode()).body.code).toBe('ACCOUNT_HAS_OPEN_ORDERS');
    must(await store('POST', `/me/orders/${open.id}/cancel`, A, { cookie: me.cookie }), 200);
    // A guest order with the same address, placed after signing in.
    const guest = await order(A, email);
    expect((await askCode()).body.code).toBe('ACCOUNT_HAS_OPEN_ORDERS');
    must(await api(env, A.owner, 'POST', `/orders/${guest.id}/cancel`, {}), 200);

    must(await askCode(), 202);
    const code = (await mailed(email, 'shopper-delete-code'))!;
    // A sign-in code does not delete, and the deletion code does not sign in.
    must(await store('POST', '/auth/code', A, { body: { email } }), 202);
    const signInCode = (await mailed(email, 'shopper-code'))!;
    if (signInCode !== code) {
      expect((await remove(signInCode)).body.code).toBe('INVALID_OR_EXPIRED_CODE');
      expect((await store('POST', '/auth/verify', A, { body: { email, code } })).status).toBe(400);
    }

    const totals = () =>
      env.sql(
        'select number, status, total, province from app."order" where id = any($1) order by 1',
        [[open.id, guest.id]],
      );
    const books = await totals();
    const done = must(await remove(code), 204);
    expect(done.setCookies.some((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=;`))).toBe(true);

    expect(await totals()).toEqual(books);
    const rows = await env.sql(
      `select customer_id, email, name, street, landmark from app."order" where id = any($1)`,
      [[open.id, guest.id]],
    );
    for (const row of rows) {
      expect(row).toEqual({
        customer_id: null,
        email: 'deleted-account@invalid',
        name: 'Deleted customer',
        street: '-',
        landmark: null,
      });
    }
    for (const table of ['customer_session', 'customer_address', 'wishlist_item']) {
      expect(await env.sql(`select 1 from app.${table} where customer_id = $1`, [me.id])).toEqual(
        [],
      );
    }
    expect(await env.sql('select 1 from app.customer where id = $1', [me.id])).toEqual([]);
    expect((await store('GET', '/me', A, { cookie: me.cookie })).status).toBe(401);
    expect(
      (await store('GET', `/orders/${open.id}`, A, { headers: { 'x-order-token': open.token } }))
        .status,
    ).toBe(404);
    // The same address at another store is another account.
    expect((await store('GET', '/me', B, { cookie: elsewhere.cookie })).status).toBe(200);
    // Signing up again starts empty.
    const again = await signIn(email, A);
    expect(again.id).not.toBe(me.id);
    expect(
      must(await store('GET', '/me/orders', A, { cookie: again.cookie }), 200).body.data,
    ).toEqual([]);
  });
});

describe('deleting the account while an order still needs the shopper', () => {
  const askCode = (cookie: string) => store('POST', '/me/deletion/code', A, { cookie });
  const staff = async (path: string, body: unknown = {}, method = 'POST') =>
    must(await api(env, A.owner, method, `/orders/${path}`, body), 200);
  const mailToErased = () =>
    env.sql(`select kind from app.outbox where payload->>'to' = 'deleted-account@invalid'`);

  it('waits for the parcel and the payment, and never mails an erased address', async () => {
    const me = await signIn('parcel@account.test', A);
    const { id } = await order(A, me.email, me.cookie);
    await staff(`${id}/confirm`);
    await staff(`${id}/ship`);
    expect((await askCode(me.cookie)).body.code).toBe('ACCOUNT_HAS_OPEN_ORDERS');

    // Delivered, but the cash has not been recorded.
    must(
      await api(env, A.owner, 'POST', '/bulk/orders/status', {
        action: 'deliver',
        orderIds: [id],
      }),
      200,
    );
    expect((await askCode(me.cookie)).body.code).toBe('ACCOUNT_HAS_OPEN_ORDERS');

    await staff(`${id}/payment/confirm`);
    must(await askCode(me.cookie), 202);
    const code = (await mailed(me.email, 'shopper-delete-code'))!;
    must(await store('POST', '/me/deletion', A, { cookie: me.cookie, body: { code } }), 204);

    // Staff may still correct the tracking number of a delivered order.
    await staff(`${id}/fulfillment`, { trackingNumber: 'LATE-1' }, 'PATCH');
    expect(await mailToErased()).toEqual([]);
  });
});
