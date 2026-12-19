/**
 * Order management (roadmap task 23): the list and its filters, allowed and illegal status
 * changes, permissions per role, two stores apart, cancel with restock exactly once (also under
 * concurrent requests), payment confirmation and what the shopper sees, including the order
 * mail each change queues (task 26).
 */
import { ORDER_TOKEN_HEADER } from '@storeforge/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, nextIp, type Actor, type CallResult } from '../support/auth.js';
import {
  api,
  createTeam,
  must,
  npr,
  simpleProduct,
  type Owner,
  type Team,
} from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Team;
let b: Owner;
const host = 'a-orders.test.example';
let rate: string;

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'orders-a');
  b = await env.createOwner('owner-b@orders.test', 'Orders Shop B');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
    [a.owner.businessId, host],
  );
  rate = must(
    await api(env, a.owner, 'POST', '/shipping-zones', {
      name: 'All',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(100) }],
    }),
    201,
  ).body.rates[0].id as string;
  await env.sql(
    'update app.tenant_settings set bank_transfer_instructions = $2 where tenant_id = $1',
    [a.owner.businessId, 'Nabil Bank 123'],
  );
}, 180_000);

afterAll(async () => {
  await env.stop();
});

async function product(stock: number): Promise<string> {
  const p = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, a.owner, 'POST', `/products/${p.id}/publish`), 200);
  const id = p.variants[0].id as string;
  must(
    await api(env, a.owner, 'POST', `/inventory/variants/${id}/adjustments`, {
      delta: stock,
      reason: 'received',
    }),
    201,
  );
  return id;
}

let phone = 9_800_000_000;

/** A guest places one order on store A. */
async function place(variantId: string, over: Record<string, unknown> = {}, quantity = 2) {
  const ip = nextIp();
  const call = (method: string, path: string, o: Record<string, unknown> = {}) =>
    env.call(method, `/api/v1/store${path}`, { host, origin: `https://${host}`, ip, ...o });
  const added = must(await call('POST', '/cart/items', { body: { variantId, quantity } }), 201);
  const cookie = added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  const placed = must(
    await call('POST', '/checkout', {
      cookie,
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: {
        email: 'buyer@shop.test',
        name: 'Sita Sharma',
        phone: String(++phone),
        province: 'Bagmati',
        district: 'Kathmandu',
        municipality: 'Kathmandu',
        street: 'Ward 4',
        rateId: rate,
        paymentMethod: 'cod',
        ...over,
      },
    }),
    201,
  ).body;
  return {
    id: placed.orderId as string,
    number: placed.number as number,
    seen: async () =>
      must(
        await call('GET', `/orders/${placed.orderId}`, {
          headers: { [ORDER_TOKEN_HEADER]: placed.accessToken },
        }),
        200,
      ).body,
  };
}

const act = (actor: Actor, id: string, action: string, body: object = {}): Promise<CallResult> =>
  api(env, actor, 'POST', `/orders/${id}/${action}`, body);
const stockOf = async (variantId: string) =>
  (
    await env.sql<{ available: number }>(
      'select available from app.inventory_level where variant_id = $1',
      [variantId],
    )
  )[0]!.available;
const count = async (text: string, id: string) =>
  (await env.sql<{ n: number }>(`select count(*)::int as n from ${text}`, [id]))[0]!.n;

describe('status changes', () => {
  it('walks an order to delivered and shows the shopper the tracking number', async () => {
    const o = await place(await product(5));
    expect(must(await act(a.staff, o.id, 'ship'), 409).body.code).toBe('INVALID_ORDER_STATE');
    must(await act(a.staff, o.id, 'deliver'), 409);
    expect(must(await act(a.staff, o.id, 'confirm'), 200).body.status).toBe('confirmed');
    must(await act(a.staff, o.id, 'confirm'), 409);
    must(await act(a.staff, o.id, 'ship', { courier: 'Upaya', trackingNumber: 'UP-1' }), 200);
    must(await act(a.staff, o.id, 'ship'), 409);
    must(
      await api(env, a.staff, 'PATCH', `/orders/${o.id}/fulfillment`, { trackingNumber: 'UP-2' }),
      200,
    );
    expect(await o.seen()).toMatchObject({
      status: 'confirmed',
      fulfillment: { status: 'out_for_delivery', courier: 'Upaya', trackingNumber: 'UP-2' },
    });
    const done = must(await act(a.staff, o.id, 'deliver'), 200).body;
    expect(done).toMatchObject({ status: 'fulfilled', fulfillment: { status: 'delivered' } });
    expect(done.events.map((e: { type: string }) => e.type)).toEqual([
      'placed',
      'confirmed',
      'shipped',
      'tracking_updated',
      'delivered',
    ]);
    must(await act(a.manager, o.id, 'cancel'), 409);
    expect(await count('app.audit_log where entity_id = $1', o.id)).toBe(5);
  });

  it('SEC-WH-07 confirms a payment once, with a reference for a bank transfer', async () => {
    const o = await place(await product(5), { paymentMethod: 'bank_transfer' });
    expect(must(await act(a.manager, o.id, 'payment/confirm'), 422).body.code).toBe(
      'REFERENCE_REQUIRED',
    );
    const paid = must(
      await act(a.manager, o.id, 'payment/confirm', { reference: 'TXN-9' }),
      200,
    ).body;
    expect(paid.payment).toMatchObject({ status: 'paid', reference: 'TXN-9' });
    must(await act(a.manager, o.id, 'payment/confirm', { reference: 'TXN-9' }), 409);
    expect((await o.seen()).payment.status).toBe('paid');
    expect(
      await count(`app.audit_log where entity_id = $1 and action = 'payment.confirm'`, o.id),
    ).toBe(1);
    const [row] = await env.sql<{ actor: string; at: Date }>(
      `select actor_user_id as actor, created_at as at from app.audit_log
        where entity_id = $1 and action = 'payment.confirm'`,
      [o.id],
    );
    expect(row).toMatchObject({ actor: a.manager.userId, at: expect.any(Date) });
  });
});

describe('cancel', () => {
  it('restocks once and gives the discount use back once, however many ask', async () => {
    must(
      await api(env, a.owner, 'POST', '/discounts', {
        code: 'BACK10',
        type: 'percent',
        percentOff: 10,
        usageLimit: 1,
      }),
      201,
    );
    const variant = await product(5);
    const o = await place(variant, { discountCode: 'BACK10' });
    expect(await stockOf(variant)).toBe(3);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => act(a.manager, o.id, 'cancel', { reason: 'No answer' })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect(await stockOf(variant)).toBe(5);
    expect(
      await count(
        `app.inventory_movement where reference_id = $1 and reason = 'order_cancelled'`,
        o.id,
      ),
    ).toBe(1);
    expect(await count(`app.order_event where order_id = $1 and type = 'cancelled'`, o.id)).toBe(1);
    expect(await count('app.refund where order_id = $1', o.id)).toBe(0);
    const [code] = await env.sql<{ used_count: number }>(
      `select used_count from app.discount where code = 'BACK10'`,
    );
    expect(code!.used_count).toBe(0);
    must(await act(a.staff, o.id, 'confirm'), 409);
    must(await act(a.manager, o.id, 'payment/confirm'), 409);
  });

  it('records a refund for a paid order', async () => {
    const o = await place(await product(5));
    must(await act(a.manager, o.id, 'payment/confirm'), 200);
    const gone = must(await act(a.manager, o.id, 'cancel'), 200).body;
    expect(gone.refund.amount).toEqual(gone.total);
  });
});

/** The order mail queued for one order, oldest first: kind and the order copy in the row. */
const mails = async (id: string) =>
  env.sql<{ kind: string; to: string; url: string | null; order: Record<string, unknown> }>(
    `select o.kind, o.payload->>'to' as to, o.payload->>'url' as url, o.payload->'order' as order
       from app.outbox o join app."order" r on r.tenant_id = o.tenant_id
      where r.id = $1 and o.kind like 'order-%' and (o.payload->'order'->>'number')::int = r.number
      order by o.created_at, o.id`,
    [id],
  );

describe('order mail (task 26)', () => {
  it('queues one mail per change the shopper hears about, with the order as it then stood', async () => {
    const o = await place(await product(5));
    must(await act(a.staff, o.id, 'confirm'), 200);
    must(await act(a.staff, o.id, 'ship', { courier: 'Upaya', trackingNumber: 'UP-1' }), 200);
    // Saving the same details again changes nothing and sends nothing.
    must(
      await api(env, a.staff, 'PATCH', `/orders/${o.id}/fulfillment`, { trackingNumber: 'UP-1' }),
      200,
    );
    must(
      await api(env, a.staff, 'PATCH', `/orders/${o.id}/fulfillment`, { trackingNumber: 'UP-2' }),
      200,
    );
    must(await api(env, a.staff, 'POST', `/orders/${o.id}/notes`, { note: 'Called her' }), 200);
    must(await act(a.staff, o.id, 'deliver'), 200);
    must(await act(a.manager, o.id, 'payment/confirm'), 200);

    const queued = await mails(o.id);
    expect(queued.map((m) => m.kind)).toEqual([
      'order-placed',
      'order-confirmed',
      'order-shipped',
      'order-tracking-updated',
      'order-delivered',
      'order-payment-confirmed',
    ]);
    expect(queued.every((m) => m.to === 'buyer@shop.test')).toBe(true);
    // Only the confirmation carries the status link: later mail cannot rebuild its token.
    expect(queued[0]!.url).toMatch(new RegExp(`^https://${host}/orders/${o.id}#[\\w-]{43}$`));
    expect(queued.slice(1).every((m) => m.url === null)).toBe(true);
    expect(queued[0]!.order).toMatchObject({
      number: o.number,
      name: 'Sita Sharma',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      courier: null,
    });
    expect(queued[2]!.order).toMatchObject({ courier: 'Upaya', trackingNumber: 'UP-1' });
    expect(queued[3]!.order).toMatchObject({ trackingNumber: 'UP-2' });
    expect(queued[5]!.order).toMatchObject({ paymentStatus: 'paid' });
    // No street address, phone number or staff note in the row.
    const text = JSON.stringify(queued);
    expect(text).not.toContain('Ward 4');
    expect(text).not.toContain(String(phone));
    expect(text).not.toContain('Called her');
  });

  it('tells the shopper about a cancel without the staff reason, and queues nothing for a refused change', async () => {
    const o = await place(await product(5));
    must(await act(a.manager, o.id, 'cancel', { reason: 'Customer seemed fake' }), 200);
    must(await act(a.manager, o.id, 'cancel'), 409);
    must(await act(a.staff, o.id, 'confirm'), 409);
    const queued = await mails(o.id);
    expect(queued.map((m) => m.kind)).toEqual(['order-placed', 'order-cancelled']);
    expect(JSON.stringify(queued)).not.toContain('fake');
  });

  it("writes store B's mail under store B only", async () => {
    const o = await place(await product(5));
    must(await act(b, o.id, 'confirm'), 404);
    const [row] = await env.sql<{ n: number }>(
      `select count(*)::int as n from app.outbox where tenant_id = $1 and kind like 'order-%'`,
      [b.businessId],
    );
    expect(row!.n).toBe(0);
    expect((await mails(o.id)).map((m) => m.kind)).toEqual(['order-placed']);
  });
});

describe('list', () => {
  it('searches, filters and pages', async () => {
    const variant = await product(20);
    const first = await place(variant, { name: 'Zed_Unique' }, 1);
    const second = await place(variant, { paymentMethod: 'bank_transfer' }, 1);
    const list = async (query: string) =>
      must(await api(env, a.staff, 'GET', `/orders?${query}`), 200).body;
    const ids = async (query: string) => (await list(query)).data.map((o: { id: string }) => o.id);

    expect(await ids('q=zed_')).toEqual([first.id]);
    expect(await ids(`q=%23${second.number}`)).toContain(second.id);
    expect(await ids('q=%25')).toEqual([]);
    expect(await ids('paymentMethod=bank_transfer&status=pending')).toContain(second.id);
    expect(await ids('paymentMethod=bank_transfer')).not.toContain(first.id);
    expect(await ids('fulfillment=to_ship')).toContain(first.id);
    expect(await ids('fulfillment=delivered')).not.toContain(first.id);
    expect(await ids('to=2000-01-01')).toEqual([]);
    expect(await ids('from=2000-01-01')).toContain(first.id);

    const page = await list('limit=1');
    expect(page.data[0].id).toBe(second.id);
    const next = await list(`limit=1&cursor=${page.page.nextCursor}`);
    expect(next.data[0].id).toBe(first.id);
    must(await api(env, a.staff, 'GET', '/orders?sort=total'), 422);
  });
});

describe('SEC-AUTHZ and SEC-IDOR for orders', () => {
  it('is a 401 without a session', async () => {
    const r = await env.call('GET', '/api/v1/admin/orders', {});
    expect(r.status).toBe(401);
  });

  it('staff can fulfil but neither cancel nor confirm a payment', async () => {
    const o = await place(await product(5));
    must(await act(a.staff, o.id, 'cancel'), 403);
    must(await act(a.staff, o.id, 'payment/confirm'), 403);
    for (const actor of [a.owner, a.admin, a.manager, a.staff]) {
      must(await act(actor, o.id, 'notes', { note: 'Seen' }), 200);
    }
  });

  it("another store's order is a 404 on every route and stays as it was", async () => {
    const o = await place(await product(5));
    must(await api(env, b, 'GET', `/orders/${o.id}`), 404);
    for (const action of ['confirm', 'ship', 'deliver', 'cancel', 'payment/confirm']) {
      must(await act(b, o.id, action), 404);
    }
    must(await act(b, o.id, 'notes', { note: 'x' }), 404);
    must(await api(env, b, 'PATCH', `/orders/${o.id}/fulfillment`, {}), 404);
    expect(must(await api(env, b, 'GET', '/orders'), 200).body.data).toEqual([]);
    expect(must(await api(env, a.owner, 'GET', `/orders/${o.id}`), 200).body.status).toBe(
      'pending',
    );
  });
});
