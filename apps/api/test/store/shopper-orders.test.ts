/**
 * Order history and claiming guest orders at sign-in (roadmap task 22; authentication.md,
 * Issue 5, "Claiming"): only after a correct code, only orders with no customer, only the same
 * email in any letter case, only this store. Two stores on one install; orders are placed through
 * the cart and codes are read from the outbox, as the worker would.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, must, npr, simpleProduct, type Owner } from '../support/catalog.js';

const env = new AuthTestEnv();
const hostA = 'a-history.test.example';
const hostB = 'b-history.test.example';
interface Store {
  owner: Owner;
  host: string;
  rate: string;
  variant: string;
  unit: number;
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
      delta: 500,
      reason: 'received',
    }),
    201,
  );
  return { owner, host, rate, variant, unit: product.variants[0].price.amount as number };
}

beforeAll(async () => {
  await env.start('multi');
  A = await setUpStore('owner-a@history.test', 'History Shop A', hostA);
  B = await setUpStore('owner-b@history.test', 'History Shop B', hostB);
}, 180_000);

afterAll(async () => {
  await env.stop();
});

/** A browser call to a store: same origin, its own client address unless given. */
const store = (method: string, path: string, s: Store, o: CallOptions = {}) =>
  env.call(method, `/api/v1/store${path}`, { host: s.host, origin: `https://${s.host}`, ...o });

let phone = 9_810_000_000;

/**
 * Orders `quantity` of the store's product with `email`; as a guest, or as the shopper whose
 * session cookie is given.
 */
async function order(s: Store, email: string, quantity = 1, session?: string) {
  const ip = nextIp();
  const added = must(
    await store('POST', '/cart/items', s, {
      ip,
      body: { variantId: s.variant, quantity },
      ...(session ? { cookie: session } : {}),
    }),
    201,
  );
  const cart = added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  const placed = must(
    await store('POST', '/checkout', s, {
      ip,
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
  return { id: placed.orderId as string, number: placed.number as number };
}

/** Asks for a code and reads it from the outbox. */
async function askCode(email: string, s: Store): Promise<string> {
  must(await store('POST', '/auth/code', s, { ip: nextIp(), body: { email } }), 202);
  const rows = await env.sql<{ code: string }>(
    `select payload->>'code' as code from app.outbox
      where kind = 'shopper-code' and payload->>'to' = $1 order by id desc limit 1`,
    [email.toLowerCase()],
  );
  return rows[0]!.code;
}

const verify = (email: string, code: string, s: Store) =>
  store('POST', '/auth/verify', s, { body: { email, code } });

async function signIn(email: string, s: Store) {
  const r = must(await verify(email, await askCode(email, s), s), 200);
  const cookie = r.setCookies
    .find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!
    .split(';')[0]!;
  return { id: r.body.customer.id as string, cookie };
}

const ownerOf = async (orderId: string) =>
  (
    await env.sql<{ customer_id: string | null }>(
      'select customer_id from app."order" where id = $1',
      [orderId],
    )
  )[0]!.customer_id;

const history = (cookie: string, s: Store = A, query = '') =>
  store('GET', `/me/orders${query}`, s, { cookie });

describe('claiming guest orders at sign-in', () => {
  it('claims this store’s same-email guest orders, only after a correct code', async () => {
    const email = 'claim@history.test';
    const first = await order(A, 'Claim@History.test', 2);
    const second = await order(A, email, 3);
    // The checkout stores the address lower-case; older or imported rows may not be.
    await env.sql(`update app."order" set email = 'CLAIM@history.TEST' where id = $1`, [first.id]);
    const otherEmail = await order(A, 'someone-else@history.test');
    const otherStore = await order(B, email);
    const taken = await order(A, email);
    const someoneElse = await signIn('taken@history.test', A);
    await env.sql('update app."order" set customer_id = $2 where id = $1', [
      taken.id,
      someoneElse.id,
    ]);

    const code = await askCode(email, A);
    const refused = await verify(email, code === '000000' ? '000001' : '000000', A);
    expect(refused.status).toBe(400);
    for (const o of [first, second]) expect(await ownerOf(o.id)).toBeNull();

    const r = must(await verify('Claim@History.TEST', code, A), 200);
    const me = r.body.customer.id as string;
    expect(await ownerOf(first.id)).toBe(me);
    expect(await ownerOf(second.id)).toBe(me);
    expect(await ownerOf(otherEmail.id)).toBeNull();
    expect(await ownerOf(otherStore.id)).toBeNull();
    expect(await ownerOf(taken.id)).toBe(someoneElse.id);

    const cookie = r.setCookies
      .find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!
      .split(';')[0]!;
    const list = must(await history(cookie), 200);
    expect(list.headers['cache-control']).toBe('no-store');
    expect(list.body.data.map((o: { id: string }) => o.id)).toEqual([second.id, first.id]);
    expect(list.body.data[0]).toEqual({
      id: second.id,
      number: second.number,
      status: 'pending',
      createdAt: expect.any(String),
      fulfillmentStatus: null,
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      itemCount: 3,
      total: npr(A.unit * 3 + 100),
    });
    expect(list.body.data[1].itemCount).toBe(2);
    expect(list.body.page).toEqual({ nextCursor: null, hasMore: false });

    // Store A's session is nothing at store B, and B's order stays B's.
    must(await history(cookie, B), 401);
    const atB = await signIn(email, B);
    expect(atB.id).not.toBe(me);
    expect(await ownerOf(otherStore.id)).toBe(atB.id);
    const listB = must(await history(atB.cookie, B), 200);
    expect(listB.body.data.map((o: { id: string }) => o.id)).toEqual([otherStore.id]);
  });

  it('claims an order once; a later sign-in changes nothing', async () => {
    const email = 'twice@history.test';
    const placed = await order(A, email);
    const one = await signIn(email, A);
    expect(await ownerOf(placed.id)).toBe(one.id);
    const updatedAt = () =>
      env.sql<{ at: string }>('select updated_at::text as at from app."order" where id = $1', [
        placed.id,
      ]);
    const claimedAt = await updatedAt();
    // The same address signs in again: the order already has a customer, so it is not touched.
    const two = await signIn(email, A);
    expect(two.id).toBe(one.id);
    expect(await ownerOf(placed.id)).toBe(one.id);
    expect(await updatedAt()).toEqual(claimedAt);
  });
});

describe('order history', () => {
  it('needs a shopper session of this store', async () => {
    for (const path of ['/me/orders', `/me/orders/${randomUUID()}`]) {
      for (const o of [{}, { cookie: `${SHOPPER_SESSION_COOKIE}=nonsense` }]) {
        const r = await store('GET', path, A, o);
        expect(r.status).toBe(401);
        expect(r.body.code).toBe('UNAUTHENTICATED');
      }
    }
  });

  it('opens the shopper’s own order and no one else’s', async () => {
    const mine = await signIn('mine@history.test', A);
    const theirs = await signIn('theirs@history.test', A);
    const placed = await order(A, 'ignored@history.test', 2, mine.cookie);
    const other = await order(A, 'ignored@history.test', 1, theirs.cookie);
    expect(await ownerOf(placed.id)).toBe(mine.id);

    const got = must(
      await store('GET', `/me/orders/${placed.id}`, A, { cookie: mine.cookie }),
      200,
    );
    expect(got.headers['cache-control']).toBe('no-store');
    expect(got.body).toMatchObject({
      id: placed.id,
      number: placed.number,
      email: 'mine@history.test',
      lines: [{ quantity: 2, unitPrice: npr(A.unit), lineTotal: npr(A.unit * 2) }],
      payment: { method: 'cod', status: 'pending', instructions: null },
      fulfillment: null,
    });
    for (const id of [other.id, randomUUID()]) {
      const r = await store('GET', `/me/orders/${id}`, A, { cookie: mine.cookie });
      expect(r.status).toBe(404);
      expect(r.body.code).toBe('NOT_FOUND');
    }
    const list = must(await history(mine.cookie), 200);
    expect(list.body.data.map((o: { id: string }) => o.id)).toEqual([placed.id]);
  });

  it('starts a payment only for the shopper’s own, online-payable order', async () => {
    const mine = await signIn('payer@history.test', A);
    const theirs = await signIn('not-payer@history.test', A);
    const placed = await order(A, 'ignored@history.test', 1, mine.cookie);
    const pay = (cookie: string) =>
      store('POST', `/me/orders/${placed.id}/pay`, A, {
        cookie,
        headers: { 'idempotency-key': randomUUID() },
      });
    must(await pay(theirs.cookie), 404);
    // Cash on delivery: there is nothing to pay online.
    expect(must(await pay(mine.cookie), 409).body.code).toBe('PAYMENT_NOT_POSSIBLE');
  });

  it('pages newest first with a cursor', async () => {
    const email = 'pages@history.test';
    const older = await order(A, email);
    const shopper = await signIn(email, A);
    const newer = await order(A, email, 1, shopper.cookie);

    const one = must(await history(shopper.cookie, A, '?limit=1'), 200).body;
    expect(one.data.map((o: { id: string }) => o.id)).toEqual([newer.id]);
    expect(one.page.hasMore).toBe(true);
    expect(typeof one.page.nextCursor).toBe('string');

    const cursor = encodeURIComponent(one.page.nextCursor as string);
    const two = must(await history(shopper.cookie, A, `?limit=1&cursor=${cursor}`), 200).body;
    expect(two.data.map((o: { id: string }) => o.id)).toEqual([older.id]);
    expect(two.page).toEqual({ nextCursor: null, hasMore: false });

    must(await history(shopper.cookie, A, '?limit=51'), 422);
    must(await history(shopper.cookie, A, '?cursor=nonsense'), 422);
  });
});
