/**
 * The overview's key figures (roadmap task 27): revenue, orders and average order for the last 30
 * days against the 30 before, and cash on delivery still to collect. Checked against the order
 * list counted by hand, with cancelled orders, other stores' orders and the store's time zone at
 * the day boundary.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, nextIp, type Actor } from '../support/auth.js';
import { api, createTeam, must, npr, simpleProduct, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Team;
let b: Actor & { businessId: string };

interface Store {
  owner: Actor & { businessId: string };
  host: string;
  rate: string;
}
let storeA: Store;
let storeB: Store;

async function setUp(owner: Actor & { businessId: string }, host: string): Promise<Store> {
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
  await env.sql(
    'update app.tenant_settings set bank_transfer_instructions = $2 where tenant_id = $1',
    [owner.businessId, 'Nabil Bank 123'],
  );
  return { owner, host, rate };
}

/** A published product priced Rs 1,250 with plenty of stock. */
async function product(store: Store): Promise<string> {
  const p = must(await api(env, store.owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, store.owner, 'POST', `/products/${p.id}/publish`), 200);
  const id = p.variants[0].id as string;
  must(
    await api(env, store.owner, 'POST', `/inventory/variants/${id}/adjustments`, {
      delta: 100,
      reason: 'received',
    }),
    201,
  );
  return id;
}

let phone = 9_810_000_000;

/** A guest places an order; returns its id and total in paisa. */
async function place(
  store: Store,
  variantId: string,
  quantity: number,
  paymentMethod: 'cod' | 'bank_transfer' = 'cod',
): Promise<{ id: string; total: number }> {
  const ip = nextIp();
  const { host } = store;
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
        rateId: store.rate,
        paymentMethod,
      },
    }),
    201,
  ).body;
  const id = placed.orderId as string;
  const [row] = await env.sql<{ total: string }>('select total from app."order" where id = $1', [
    id,
  ]);
  return { id, total: Number(row!.total) };
}

/** Moves an order's placing time; `at` is SQL evaluated with `$2` = the store's time zone. */
async function placedAt(id: string, at: string, zone: string): Promise<void> {
  await env.sql(`update app."order" set created_at = ${at} where id = $1`, [id, zone]);
}

/** Local midnight that starts the day `days` before today in zone `$2`. */
const midnight = (days: number) =>
  `(((now() at time zone $2)::date - ${days})::timestamp at time zone $2)`;

const overview = async (actor: Actor) =>
  must(await api(env, actor, 'GET', '/overview/sales'), 200).body;

const localDay = async (zone: string, days: number) =>
  (
    await env.sql<{ d: string }>(`select ((now() at time zone $1)::date - $2::int)::text as d`, [
      zone,
      days,
    ])
  )[0]!.d;

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'kpi-a');
  b = await env.createOwner('owner-b@kpi.test', 'KPI Shop B');
  storeA = await setUp(a.owner, 'a-kpi.test.example');
  storeB = await setUp(b, 'b-kpi.test.example');
}, 180_000);

afterAll(async () => {
  await env.stop();
});

describe('empty store', () => {
  it('shows zeros, no average, and the last 30 days in the store time zone', async () => {
    const body = await overview(b);
    const zone = 'Asia/Kathmandu';
    expect(body).toEqual({
      timezone: zone,
      current: {
        from: await localDay(zone, 29),
        to: await localDay(zone, 0),
        revenue: npr(0),
        orders: 0,
        averageOrder: null,
      },
      previous: {
        from: await localDay(zone, 59),
        to: await localDay(zone, 30),
        revenue: npr(0),
        orders: 0,
        averageOrder: null,
      },
      cashToCollect: { amount: npr(0), orders: 0, withCourier: 0 },
    });
  });
});

describe('figures from real orders', () => {
  it('matches the order list counted by hand, without cancelled or other stores orders', async () => {
    const zone = 'Asia/Kathmandu';
    const variant = await product(storeA);
    const today1 = await place(storeA, variant, 2); // COD, shipped below
    const today2 = await place(storeA, variant, 1, 'bank_transfer');
    const cancelled = await place(storeA, variant, 3);
    const firstDay = await place(storeA, variant, 1); // COD, paid below
    const lastPrevious = await place(storeA, variant, 1);
    const tooOld = await place(storeA, variant, 1);
    await placedAt(firstDay.id, midnight(29), zone);
    await placedAt(lastPrevious.id, `${midnight(29)} - interval '1 second'`, zone);
    await placedAt(tooOld.id, `${midnight(59)} - interval '1 second'`, zone);

    // Store B's orders and actions never reach store A's figures.
    const otherVariant = await product(storeB);
    const other = await place(storeB, otherVariant, 4);

    must(await api(env, a.manager, 'POST', `/orders/${cancelled.id}/cancel`, {}), 200);
    must(await api(env, a.staff, 'POST', `/orders/${today1.id}/confirm`), 200);
    must(await api(env, a.staff, 'POST', `/orders/${today1.id}/ship`, { courier: 'Upaya' }), 200);
    must(await api(env, a.manager, 'POST', `/orders/${firstDay.id}/payment/confirm`, {}), 200);

    const body = await overview(a.staff);
    const current = today1.total + today2.total + firstDay.total;
    expect(body.current).toMatchObject({
      revenue: npr(current),
      orders: 3,
      averageOrder: npr(Math.round(current / 3)),
    });
    expect(body.previous).toMatchObject({
      revenue: npr(lastPrevious.total),
      orders: 1,
      averageOrder: npr(lastPrevious.total),
    });
    // Unpaid cash on delivery, whenever placed: today1 (with the courier), lastPrevious, tooOld.
    expect(body.cashToCollect).toEqual({
      amount: npr(today1.total + lastPrevious.total + tooOld.total),
      orders: 3,
      withCourier: 1,
    });

    // The same days in the order list, cancelled orders left out, give the same figures.
    const listed = must(
      await api(
        env,
        a.owner,
        'GET',
        `/orders?from=${body.current.from}&to=${body.current.to}&limit=100`,
      ),
      200,
    ).body.data as { status: string; total: { amount: number } }[];
    const counted = listed.filter((o) => o.status !== 'cancelled');
    expect(counted).toHaveLength(body.current.orders);
    expect(counted.reduce((sum, o) => sum + o.total.amount, 0)).toBe(body.current.revenue.amount);

    const seenByB = await overview(b);
    expect(seenByB.current).toMatchObject({ revenue: npr(other.total), orders: 1 });
    expect(seenByB.cashToCollect).toEqual({ amount: npr(other.total), orders: 1, withCourier: 0 });
  });

  it("counts days in the store's own time zone", async () => {
    // Far from Kathmandu and UTC, so counting in either would put these orders in other periods.
    const zone = 'America/Los_Angeles';
    await env.sql('update app.tenant_settings set timezone = $2 where tenant_id = $1', [
      b.businessId,
      zone,
    ]);
    await env.sql(`update app."order" set status = 'cancelled' where tenant_id = $1`, [
      b.businessId,
    ]);
    const variant = await product(storeB);
    const inside = await place(storeB, variant, 1);
    const outside = await place(storeB, variant, 2);
    await placedAt(inside.id, midnight(29), zone);
    await placedAt(outside.id, `${midnight(29)} - interval '1 millisecond'`, zone);

    const body = await overview(b);
    expect(body.timezone).toBe(zone);
    expect(body.current).toMatchObject({
      from: await localDay(zone, 29),
      to: await localDay(zone, 0),
      revenue: npr(inside.total),
      orders: 1,
    });
    expect(body.previous).toMatchObject({ revenue: npr(outside.total), orders: 1 });
  });

  it('rounds the average order half up to a whole paisa', async () => {
    const { average } = await import('../../src/modules/orders/sales-overview.service.js');
    expect(average('10', 4)).toBe(3); // 2.5 → 3
    expect(average('9', 4)).toBe(2); // 2.25 → 2
    expect(average('11', 4)).toBe(3); // 2.75 → 3
    expect(average('9007199254740991', 1)).toBe(9007199254740991);
  });
});

describe('SEC-AUTHZ and SEC-IDOR for the overview', () => {
  it('is a 401 without a session', async () => {
    const r = await env.call('GET', '/api/v1/admin/overview/sales', {});
    expect(r.status).toBe(401);
  });

  it('every role that can read orders can read it', async () => {
    for (const actor of [a.owner, a.admin, a.manager, a.staff]) await overview(actor);
  });
});
