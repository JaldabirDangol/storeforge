/**
 * Returns of delivered items and review photos: who may ask (account or order link), the window
 * and per-product eligibility, the staff steps with stock and refunds, permissions, another store,
 * the mail at each step and account deletion.
 */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, createTeam, must, npr, simpleProduct, type Team } from '../support/catalog.js';
import { SECRET_MARKER, SVG, filesUnder, getBytes, jpegWithExif, png } from '../support/images.js';

const env = new AuthTestEnv();
const hostA = 'a-returns.test.example';
const hostB = 'b-returns.test.example';

interface Store {
  team: Team;
  host: string;
  rate: string;
  product: { id: string; slug: string; variant: string };
  final: { id: string; variant: string };
}
let A: Store;
let B: Store;

async function setUpStore(label: string, host: string): Promise<Store> {
  const team = await createTeam(env, label);
  const owner = team.owner;
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
    [owner.businessId, host],
  );
  await env.sql('update app.tenant_settings set contact_email = $2 where tenant_id = $1', [
    owner.businessId,
    `shop@${label}.test`,
  ]);
  const rate = must(
    await api(env, owner, 'POST', '/shipping-zones', {
      name: 'All',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(100) }],
    }),
    201,
  ).body.rates[0].id as string;
  const make = async () => {
    const p = must(await api(env, owner, 'POST', '/products', simpleProduct()), 201).body;
    must(await api(env, owner, 'POST', `/products/${p.id}/publish`), 200);
    const variant = p.variants[0].id as string;
    must(
      await api(env, owner, 'POST', `/inventory/variants/${variant}/adjustments`, {
        delta: 500,
        reason: 'received',
      }),
      201,
    );
    return { id: p.id as string, slug: p.slug as string, variant };
  };
  const product = await make();
  const final = await make();
  must(await api(env, owner, 'PUT', `/returns/products/${final.id}`, { returnable: false }), 200);
  must(await api(env, owner, 'PUT', '/returns/policy', { enabled: true, windowDays: 7 }), 200);
  return { team, host, rate, product, final };
}

beforeAll(async () => {
  await env.start('multi', [], {
    config: { sms: { driver: 'log', hourlyLimit: 1000, dailyLimit: 1000 } },
  });
  A = await setUpStore('returns-a', hostA);
  B = await setUpStore('returns-b', hostB);
}, 240_000);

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

let phone = 9_840_000_000;
const PRICE = 125_000;
const DELIVERY = 100;

interface Placed {
  id: string;
  token: string;
}

/** A cash on delivery order of the given variants. */
async function place(
  s: Store,
  email: string,
  items: [string, number][],
  extra: Record<string, unknown> = {},
  session?: string,
): Promise<Placed> {
  const ip = nextIp();
  let cart = '';
  for (const [variantId, quantity] of items) {
    const cookie = [cart, session].filter(Boolean).join('; ');
    const added = must(
      await store('POST', '/cart/items', s, {
        ip,
        body: { variantId, quantity },
        ...(cookie ? { cookie } : {}),
      }),
      201,
    );
    cart ||= added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  }
  const placed = must(
    await store('POST', '/checkout', s, {
      ip,
      cookie: [cart, session].filter(Boolean).join('; '),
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
        ...extra,
      },
    }),
    201,
  ).body;
  return { id: placed.orderId as string, token: placed.accessToken as string };
}

async function deliver(s: Store, id: string, pay = true): Promise<void> {
  const act = async (step: string, body: unknown = {}) =>
    must(await api(env, s.team.owner, 'POST', `/orders/${id}/${step}`, body), 200);
  await act('confirm');
  await act('ship');
  await act('deliver');
  if (pay) await act('payment/confirm');
}

const link = (o: Placed) => ({ headers: { 'x-order-token': o.token } });
const view = (s: Store, o: Placed) => store('GET', `/orders/${o.id}/returns`, s, link(o));
const ask = (s: Store, o: Placed, body: unknown) =>
  store('POST', `/orders/${o.id}/returns`, s, { ...link(o), body });
const admin = (method: string, path: string, body?: unknown, s: Store = A) =>
  api(env, s.team.owner, method, `/returns${path}`, body);

async function lines(s: Store, o: Placed) {
  return must(await view(s, o), 200).body.items as {
    orderLineId: string;
    maxQuantity: number;
    returnable: boolean;
  }[];
}

const stock = async (variant: string) =>
  (
    await env.sql<{ available: number }>(
      'select available from app.inventory_level where variant_id = $1',
      [variant],
    )
  )[0]!.available;

const mails = async (s: Store, kind: string) =>
  env.sql<{ to: string; step: string }>(
    `select payload->>'to' as to, payload->'returned'->>'step' as step from app.outbox
      where tenant_id = $1 and kind = $2 order by id`,
    [s.team.owner.businessId, kind],
  );

/** Multipart upload of one photo from the store's own pages. */
function upload(s: Store, path: string, data: Buffer, headers: Record<string, string> = {}) {
  let req = request(env.app.getHttpServer())
    .post(`/api/v1/store${path}`)
    .set('Host', s.host)
    .set('Origin', `https://${s.host}`)
    .set('X-Forwarded-For', nextIp());
  for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
  return req.attach('file', data, { filename: 'p.jpg', contentType: 'image/jpeg' });
}

async function signIn(email: string, s: Store) {
  must(await store('POST', '/auth/code', s, { body: { email } }), 202);
  const [row] = await env.sql<{ code: string }>(
    `select payload->>'code' as code from app.outbox
      where kind = 'shopper-code' and payload->>'to' = $1 order by id desc limit 1`,
    [email],
  );
  const r = must(await store('POST', '/auth/verify', s, { body: { email, code: row!.code } }), 200);
  return r.setCookies.find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!.split(';')[0]!;
}

describe('a guest with the order link', () => {
  let order: Placed;
  let returnId: string;

  it('cannot ask before delivery, or without the right link', async () => {
    order = await place(A, 'guest@returns.test', [
      [A.product.variant, 3],
      [A.final.variant, 1],
    ]);
    expect(must(await view(A, order), 200).body.blocked).toBe('not_delivered');
    must(await view(A, { ...order, token: 'x'.repeat(43) }), 404);
    must(await view(B, order), 404);
    await deliver(A, order.id);
    const state = must(await view(A, order), 200).body;
    expect(state.blocked).toBeNull();
    expect(state.items.map((i: { maxQuantity: number }) => i.maxQuantity)).toEqual([3, 0]);
  });

  it('refuses a product that cannot be returned, too many units and foreign lines', async () => {
    const [first, excluded] = await lines(A, order);
    const body = (orderLineId: string, quantity: number) => ({
      reason: 'damaged',
      items: [{ orderLineId, quantity }],
    });
    must(await ask(A, order, body(excluded!.orderLineId, 1)), 422);
    must(await ask(A, order, body(first!.orderLineId, 4)), 422);
    must(await ask(A, order, body(randomUUID(), 1)), 422);
  });

  it('asks once, attaches a photo, and is mailed with the store told', async () => {
    const [first] = await lines(A, order);
    const body = {
      reason: 'damaged',
      details: 'Torn at the seam',
      items: [{ orderLineId: first!.orderLineId, quantity: 2 }],
    };
    const state = must(await ask(A, order, body), 201).body;
    returnId = state.returns[0].id;
    expect(state.blocked).toBe('pending');
    must(await ask(A, order, body), 409);

    const photos = `/orders/${order.id}/returns/${returnId}/photos`;
    const token = { 'x-order-token': order.token };
    expect((await upload(A, photos, await jpegWithExif(), token)).status).toBe(201);
    expect((await upload(A, photos, SVG, token)).status).toBe(422);
    expect((await upload(A, photos, await png(), { 'x-order-token': 'wrong' })).status).toBe(404);

    expect((await mails(A, 'return-update')).map((m) => m.step)).toEqual(['requested']);
    expect((await mails(A, 'return-new'))[0]?.to).toBe('shop@returns-a.test');
  });

  it('keeps staff without the permission, and another store, out', async () => {
    const staff = A.team.staff;
    must(await api(env, staff, 'POST', `/returns/${returnId}/refund`, { amount: npr(1) }), 403);
    must(await api(env, staff, 'PUT', '/returns/policy', { enabled: false, windowDays: 1 }), 403);
    must(await api(env, A.team.manager, 'GET', `/returns/${returnId}`), 200);
    must(await admin('GET', `/${returnId}`, undefined, B), 404);
    must(await admin('POST', `/${returnId}/approve`, {}, B), 404);
    expect(must(await admin('GET', '', undefined, B), 200).body.data).toEqual([]);
  });

  it('serves the photo to staff only, re-encoded', async () => {
    const found = must(await admin('GET', `/${returnId}`), 200).body;
    expect(found.photos).toHaveLength(1);
    const path = found.photos[0] as string;
    const mine = await getBytes(env, env.config.adminHost, path, A.team.owner.cookie);
    expect(mine.status).toBe(200);
    expect(mine.body.includes(SECRET_MARKER)).toBe(false);
    expect((await getBytes(env, env.config.adminHost, path)).status).toBe(401);
    expect((await getBytes(env, env.config.adminHost, path, B.team.owner.cookie)).status).toBe(404);
  });

  it('is approved, received and restocked, then refunded no more than was paid', async () => {
    must(await admin('POST', `/${returnId}/receive`, { items: [] }), 422);
    must(await admin('POST', `/${returnId}/refund`, { amount: npr(1) }), 409);
    must(await admin('POST', `/${returnId}/approve`, { note: 'Send it back' }), 200);
    must(await admin('POST', `/${returnId}/approve`, {}), 409);
    const found = must(await admin('GET', `/${returnId}`), 200).body;
    expect(found.value).toEqual(npr(2 * PRICE));
    expect(found.maxRefund).toEqual(npr(2 * PRICE + DELIVERY));

    const before = await stock(A.product.variant);
    const items = [{ itemId: found.items[0].id, disposition: 'restock' }];
    must(await admin('POST', `/${returnId}/receive`, { items }), 200);
    expect(await stock(A.product.variant)).toBe(before + 2);
    must(await admin('POST', `/${returnId}/receive`, { items }), 409);
    expect(await stock(A.product.variant)).toBe(before + 2);

    must(
      await admin('POST', `/${returnId}/refund`, { amount: npr(2 * PRICE + DELIVERY + 1) }),
      422,
    );
    must(
      await admin('POST', `/${returnId}/refund`, { amount: { amount: 1, currency: 'USD' } }),
      422,
    );
    // Delivery included.
    must(await admin('POST', `/${returnId}/refund`, { amount: npr(2 * PRICE + DELIVERY) }), 200);
    must(await admin('POST', `/${returnId}/refund`, { amount: npr(1) }), 409);
    const paid = must(await admin('POST', `/${returnId}/refund/paid`, { reference: 'TX1' }), 200);
    expect(paid.body.refund.reference).toBe('TX1');
    must(await admin('POST', `/${returnId}/refund/paid`, {}), 409);

    // The order's own cancellation refund is something else.
    const placed = must(await api(env, A.team.owner, 'GET', `/orders/${order.id}`), 200).body;
    expect(placed.refund).toBeNull();
    must(await api(env, A.team.owner, 'POST', `/orders/${order.id}/refund/paid`, {}), 409);
    expect((await mails(A, 'return-update')).map((m) => m.step)).toEqual([
      'requested',
      'approved',
      'received',
      'completed',
      'refund_sent',
    ]);
  });

  it('can return what is left, without the delivery charge a second time', async () => {
    const [first] = await lines(A, order);
    expect(first!.maxQuantity).toBe(1);
    const state = must(
      await ask(A, order, {
        reason: 'changed_mind',
        items: [{ orderLineId: first!.orderLineId, quantity: 1 }],
      }),
      201,
    ).body;
    const second = state.returns[1].id as string;
    must(await admin('POST', `/${second}/approve`, {}), 200);
    const found = must(await admin('GET', `/${second}`), 200).body;
    expect(found.maxRefund).toEqual(npr(PRICE));
    const before = await stock(A.product.variant);
    must(
      await admin('POST', `/${second}/receive`, {
        items: [{ itemId: found.items[0].id, disposition: 'write_off' }],
      }),
      200,
    );
    expect(await stock(A.product.variant)).toBe(before);
    const closed = must(await admin('POST', `/${second}/refund`, { amount: npr(0) }), 200);
    expect(closed.body).toMatchObject({ status: 'completed', refund: null });
    expect(must(await view(A, order), 200).body.blocked).toBe('nothing_left');
  });
});

describe('the rules', () => {
  it('shares a discount, refuses a refund of unpaid money, and closes the window', async () => {
    must(
      await api(env, A.team.owner, 'POST', '/discounts', {
        code: 'TEN',
        type: 'percent',
        percentOff: 10,
      }),
      201,
    );
    const order = await place(A, 'late@returns.test', [[A.product.variant, 2]], {
      discountCode: 'TEN',
    });
    await deliver(A, order.id, false);
    const [line] = await lines(A, order);
    const state = must(
      await ask(A, order, {
        reason: 'other',
        items: [{ orderLineId: line!.orderLineId, quantity: 1 }],
      }),
      201,
    ).body;
    const id = state.returns[0].id as string;
    must(await admin('POST', `/${id}/approve`, {}), 200);
    const found = must(await admin('GET', `/${id}`), 200).body;
    expect(found.value).toEqual(npr(PRICE * 0.9));
    expect(found.maxRefund).toEqual(npr(0));
    must(
      await admin('POST', `/${id}/receive`, {
        items: [{ itemId: found.items[0].id, disposition: 'restock' }],
      }),
      200,
    );
    must(await admin('POST', `/${id}/refund`, { amount: npr(1) }), 409);
    must(await api(env, A.team.owner, 'POST', `/orders/${order.id}/payment/confirm`, {}), 200);
    must(await admin('POST', `/${id}/refund`, { amount: npr(PRICE * 0.9 + DELIVERY) }), 200);

    await env.sql(
      `update app.fulfillment set delivered_at = now() - interval '8 days' where order_id = $1`,
      [order.id],
    );
    expect(must(await view(A, order), 200).body.blocked).toBe('window_closed');
    must(
      await ask(A, order, {
        reason: 'other',
        items: [{ orderLineId: line!.orderLineId, quantity: 1 }],
      }),
      409,
    );
  });

  it('keeps eligibility as it was at purchase, and can be switched off', async () => {
    const order = await place(A, 'keep@returns.test', [[A.product.variant, 1]]);
    await deliver(A, order.id);
    await admin('PUT', `/products/${A.product.id}`, { returnable: false });
    expect((await lines(A, order))[0]!.returnable).toBe(true);
    await admin('PUT', `/products/${A.product.id}`, { returnable: true });
    must(await admin('PUT', '/policy', { enabled: false, windowDays: 7 }), 200);
    expect(must(await view(A, order), 200).body.blocked).toBe('disabled');
    must(await admin('PUT', '/policy', { enabled: true, windowDays: 7 }), 200);
  });

  it('opens an old link only while a return still needs it', async () => {
    const order = await place(A, 'old@returns.test', [[A.product.variant, 1]]);
    await deliver(A, order.id);
    await env.sql(`update app."order" set created_at = now() - interval '40 days' where id = $1`, [
      order.id,
    ]);
    must(await view(A, order), 200);
    await env.sql(
      `update app.fulfillment set delivered_at = now() - interval '39 days' where order_id = $1`,
      [order.id],
    );
    must(await view(A, order), 404);
  });
});

describe('a signed-in shopper', () => {
  const email = 'member@returns.test';
  let cookie: string;
  let order: Placed;
  let returnId: string;

  const mine = (method: string, path = '', body?: unknown, session = cookie) =>
    store(method, `/me/orders/${order.id}/returns${path}`, A, {
      cookie: session,
      ...(body === undefined ? {} : { body }),
    });

  it('asks from the account; another shopper sees nothing', async () => {
    cookie = await signIn(email, A);
    order = await place(A, email, [[A.product.variant, 1]], {}, cookie);
    await deliver(A, order.id);
    const [line] = (must(await mine('GET'), 200).body as { items: { orderLineId: string }[] })
      .items;
    const other = await signIn('other@returns.test', A);
    must(await mine('GET', '', undefined, other), 404);
    const state = must(
      await mine('POST', '', {
        reason: 'wrong_item',
        items: [{ orderLineId: line!.orderLineId, quantity: 1 }],
      }),
      201,
    ).body;
    returnId = state.returns[0].id;
    must(await mine('POST', `/${returnId}/cancel`, undefined, other), 404);
  });

  it('adds photos to a review, shown until staff hide it', async () => {
    const path = `/me/reviews/${A.product.slug}`;
    expect((await upload(A, `${path}/photos`, await png(), { cookie })).status).toBe(404);
    const review = { rating: 4, title: 'Good', body: 'Fits', authorName: 'Sita' };
    must(await store('PUT', path, A, { cookie, body: review }), 200);
    const added = await upload(A, `${path}/photos`, await jpegWithExif(), { cookie });
    expect(added.status).toBe(201);
    const url = added.body.review.photos[0].url as string;
    expect((await getBytes(env, hostA, url)).status).toBe(200);
    expect((await getBytes(env, hostB, url)).status).toBe(404);

    const [row] = must(await api(env, A.team.owner, 'GET', '/reviews'), 200).body.data;
    must(await api(env, A.team.owner, 'PATCH', `/reviews/${row.id}`, { hidden: true }), 200);
    expect((await getBytes(env, hostA, url)).status).toBe(404);
    const dashboard = must(await api(env, A.team.owner, 'GET', '/reviews'), 200).body.data[0];
    const staff = await getBytes(
      env,
      env.config.adminHost,
      dashboard.photos[0],
      A.team.owner.cookie,
    );
    expect(staff.status).toBe(200);
  });

  it('cannot delete the account with a return open; afterwards the photos are gone', async () => {
    const photo = await upload(
      A,
      `/me/orders/${order.id}/returns/${returnId}/photos`,
      await png(),
      {
        cookie,
      },
    );
    expect(photo.status).toBe(201);
    const refused = must(await store('POST', '/me/deletion/code', A, { cookie }), 409);
    expect(refused.body.code).toBe('ACCOUNT_HAS_OPEN_ORDERS');

    must(await mine('POST', `/${returnId}/cancel`), 200);
    const files = () =>
      filesUnder(env.config.storage.driver === 'disk' ? env.config.storage.mediaDir : '').filter(
        (f) => f.includes(A.team.owner.businessId) && /(return|review)-photos/.test(f),
      );
    const before = files().length;
    must(await store('POST', '/me/deletion/code', A, { cookie }), 202);
    const [row] = await env.sql<{ code: string }>(
      `select payload->>'code' as code from app.outbox
        where kind = 'shopper-delete-code' order by id desc limit 1`,
    );
    must(await store('POST', '/me/deletion', A, { cookie, body: { code: row!.code } }), 204);
    // The review's photo and the return's.
    expect(files()).toHaveLength(before - 2);
    const [kept] = await env.sql<{ details: string | null }>(
      'select details from app.return_request where id = $1',
      [returnId],
    );
    expect(kept!.details).toBeNull();
  });
});

const report = async (s: Store) =>
  must(await api(env, s.team.owner, 'GET', '/reports/sales'), 200).body as {
    revenue: { amount: number };
    days: { revenue: { amount: number } }[];
    profit: { sales: { amount: number }; cost: { amount: number } };
  };
const overviewRevenue = async (s: Store) =>
  must(await api(env, s.team.owner, 'GET', '/overview/sales'), 200).body.current.revenue
    .amount as number;

async function byPhone(number: string, s: Store) {
  const code = async () =>
    (
      await env.sql<{ code: string }>(
        `select payload->>'code' as code from app.outbox
          where kind = 'sms-code' and payload->>'to' = $1 order by id desc limit 1`,
        [number],
      )
    )[0]!.code;
  must(await store('POST', '/auth/phone/code', s, { body: { phone: number } }), 202);
  const r = must(
    await store('POST', '/auth/phone/verify', s, {
      body: { phone: number, code: await code() },
    }),
    200,
  );
  const cookie = r.setCookies
    .find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!
    .split(';')[0]!;
  return { cookie, code };
}

describe('phone-only shoppers, reports and the order page', () => {
  it('takes a refund off sales and lists the return on the order', async () => {
    const number = '+9779812345678';
    const shopper = await byPhone(number, A);
    const order = await place(
      A,
      'typed@returns.test',
      [[A.product.variant, 1]],
      {},
      shopper.cookie,
    );
    await deliver(A, order.id);
    await env.sql('update app.order_line set unit_cost = 50000 where order_id = $1', [order.id]);
    const before = await report(A);
    const overview = await overviewRevenue(A);

    const [line] = await lines(A, order);
    const asked = must(
      await store('POST', `/me/orders/${order.id}/returns`, A, {
        cookie: shopper.cookie,
        body: { reason: 'damaged', items: [{ orderLineId: line!.orderLineId, quantity: 1 }] },
      }),
      201,
    ).body;
    const id = asked.returns[0].id as string;
    expect((await mails(A, 'return-update')).at(-1)).toMatchObject({ to: 'typed@returns.test' });

    // An open return holds the account, which has no address of its own.
    const askToErase = async () => {
      await env.sql('delete from app.rate_limit');
      return store('POST', '/me/deletion/code', A, { cookie: shopper.cookie });
    };
    expect((await askToErase()).status).toBe(409);

    must(await admin('POST', `/${id}/approve`, {}), 200);
    const found = must(await admin('GET', `/${id}`), 200).body;
    must(
      await admin('POST', `/${id}/receive`, {
        items: [{ itemId: found.items[0].id, disposition: 'restock' }],
      }),
      200,
    );
    must(await admin('POST', `/${id}/refund`, { amount: npr(PRICE) }), 200);

    const after = await report(A);
    expect(after.revenue.amount).toBe(before.revenue.amount - PRICE);
    expect(after.days.at(-1)!.revenue.amount).toBe(before.days.at(-1)!.revenue.amount - PRICE);
    expect(await overviewRevenue(A)).toBe(overview - PRICE);
    expect(after.profit.sales.amount).toBe(before.profit.sales.amount - PRICE);
    expect(after.profit.cost.amount).toBe(before.profit.cost.amount - 50_000);
    const detail = must(await api(env, A.team.owner, 'GET', `/orders/${order.id}`), 200).body;
    expect(detail.returns).toMatchObject([{ id, status: 'completed' }]);

    must(await admin('POST', `/${id}/refund/paid`, {}), 200);
    must(await askToErase(), 202);
    must(
      await store('POST', '/me/deletion', A, {
        cookie: shopper.cookie,
        body: { code: await shopper.code() },
      }),
      204,
    );
  });
});
