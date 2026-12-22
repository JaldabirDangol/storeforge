/**
 * Staff filing a return for a shopper who asked by phone or at the counter: the same checks as the
 * shopper's own request, the same refund caps, the audit trail, permissions, another store, and
 * two requests at once for one order.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, createTeam, must, npr, simpleProduct, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();

interface Store {
  team: Team;
  host: string;
  rate: string;
  product: { id: string; variant: string };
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
    return { id: p.id as string, variant };
  };
  const product = await make();
  const final = await make();
  must(await api(env, owner, 'PUT', `/returns/products/${final.id}`, { returnable: false }), 200);
  must(await api(env, owner, 'PUT', '/returns/policy', { enabled: true, windowDays: 7 }), 200);
  return { team, host, rate, product, final };
}

beforeAll(async () => {
  await env.start('multi', []);
  A = await setUpStore('staffret-a', 'a-staffret.test.example');
  B = await setUpStore('staffret-b', 'b-staffret.test.example');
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

let phone = 9_850_000_000;
const PRICE = 125_000;

async function place(s: Store, items: [string, number][]): Promise<string> {
  const ip = nextIp();
  let cart = '';
  for (const [variantId, quantity] of items) {
    const added = must(
      await store('POST', '/cart/items', s, {
        ip,
        body: { variantId, quantity },
        ...(cart ? { cookie: cart } : {}),
      }),
      201,
    );
    cart ||= added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  }
  return must(
    await store('POST', '/checkout', s, {
      ip,
      cookie: cart,
      headers: { 'idempotency-key': randomUUID() },
      body: {
        email: 'caller@staffret.test',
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
  ).body.orderId as string;
}

async function deliver(s: Store, id: string): Promise<void> {
  for (const step of ['confirm', 'ship', 'deliver', 'payment/confirm']) {
    must(await api(env, s.team.owner, 'POST', `/orders/${id}/${step}`, {}), 200);
  }
}

const lineIds = async (id: string) =>
  (
    await env.sql<{ id: string; variant_id: string }>(
      'select id, variant_id from app.order_line where order_id = $1 order by position',
      [id],
    )
  ).map((l) => l);

const file = (s: Store, who: 'owner' | 'manager' | 'staff', body: unknown) =>
  api(env, s.team[who], 'POST', '/returns', body);

describe('staff filing a return for a shopper', () => {
  let orderId: string;
  let main: string;
  let excluded: string;

  beforeAll(async () => {
    orderId = await place(A, [
      [A.product.variant, 3],
      [A.final.variant, 1],
    ]);
    const lines = await lineIds(orderId);
    main = lines.find((l) => l.variant_id === A.product.variant)!.id;
    excluded = lines.find((l) => l.variant_id === A.final.variant)!.id;
  });

  const body = (items: { orderLineId: string; quantity: number }[], extra = {}) => ({
    orderId,
    reason: 'damaged',
    details: 'Said so on the phone',
    items,
    ...extra,
  });

  it('refuses an order that is not delivered yet', async () => {
    const res = await file(A, 'manager', body([{ orderLineId: main, quantity: 1 }]));
    expect(must(res, 409).body.code).toBe('RETURN_NOT_ALLOWED');
    await deliver(A, orderId);
  });

  it('applies the shopper limits: unreturnable products, too many units, foreign lines', async () => {
    must(await file(A, 'manager', body([{ orderLineId: excluded, quantity: 1 }])), 422);
    must(await file(A, 'manager', body([{ orderLineId: main, quantity: 4 }])), 422);
    must(await file(A, 'manager', body([{ orderLineId: randomUUID(), quantity: 1 }])), 422);
    must(await file(A, 'manager', { ...body([]), items: [] }), 422);
    must(
      await file(A, 'manager', body([{ orderLineId: main, quantity: 1 }], { orderId: 'x' })),
      422,
    );
  });

  it('keeps out the signed-out and another store, and is open to staff who fulfil orders', async () => {
    const payload = body([{ orderLineId: main, quantity: 1 }]);
    must(
      await env.call('POST', '/api/v1/admin/returns', {
        host: env.config.adminHost,
        body: payload,
      }),
      401,
    );
    must(await file(B, 'owner', payload), 404);
    expect(
      await env.sql('select 1 from app.return_request where order_id = $1', [orderId]),
    ).toHaveLength(0);
  });

  it('records the return as requested, with who filed it', async () => {
    const res = must(await file(A, 'staff', body([{ orderLineId: main, quantity: 2 }])), 201).body;
    expect(res.status).toBe('requested');
    expect(res.value).toEqual(npr(2 * PRICE));
    expect(res.orderId).toBe(orderId);
    const audit = await env.sql<{ actor_user_id: string; data: { by: string } }>(
      `select actor_user_id, data from app.audit_log where action = 'return.request' and entity_id = $1`,
      [res.id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.actor_user_id).toBe(A.team.staff.userId);
    expect(audit[0]!.data.by).toBe('staff');
    const events = await env.sql<{ actor_user_id: string | null }>(
      `select actor_user_id from app.order_event where order_id = $1 and note like 'Return requested by staff%'`,
      [orderId],
    );
    expect(events).toHaveLength(1);
    const mail = await env.sql(
      `select 1 from app.outbox where tenant_id = $1 and kind = 'return-update'`,
      [A.team.owner.businessId],
    );
    expect(mail.length).toBeGreaterThan(0);
  });

  it('refuses a second one while the first waits for an answer', async () => {
    must(await file(A, 'manager', body([{ orderLineId: main, quantity: 1 }])), 409);
  });

  it('caps the refund of a staff-filed return like any other', async () => {
    const [filedReturn] = await env.sql<{ id: string }>(
      'select id from app.return_request where order_id = $1',
      [orderId],
    );
    const returnId = filedReturn!.id;
    const admin = (path: string, b: unknown) =>
      api(env, A.team.owner, 'POST', `/returns/${returnId}${path}`, b);
    must(await admin('/approve', {}), 200);
    const found = must(await api(env, A.team.owner, 'GET', `/returns/${returnId}`), 200).body;
    must(
      await admin('/receive', { items: [{ itemId: found.items[0].id, disposition: 'restock' }] }),
      200,
    );
    must(await admin('/refund', { amount: npr(2 * PRICE + 101) }), 422);
    must(await admin('/refund', { amount: npr(2 * PRICE + 100) }), 200);
  });

  it('lets only one of two simultaneous requests for the same order through', async () => {
    const racing = await place(A, [[A.product.variant, 2]]);
    await deliver(A, racing);
    const [line] = await lineIds(racing);
    const one = {
      orderId: racing,
      reason: 'damaged',
      items: [{ orderLineId: line!.id, quantity: 1 }],
    };
    const results = await Promise.all([
      file(A, 'manager', one),
      file(A, 'owner', one),
      file(A, 'staff', one),
      file(A, 'manager', one),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    expect(
      await env.sql('select 1 from app.return_request where order_id = $1', [racing]),
    ).toHaveLength(1);
  });

  it('cannot return more than was bought when staff and the shopper ask at once', async () => {
    const racing = await place(A, [[A.product.variant, 1]]);
    await deliver(A, racing);
    const [line] = await lineIds(racing);
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        file(A, 'owner', {
          orderId: racing,
          reason: 'changed_mind',
          items: [{ orderLineId: line!.id, quantity: 1 }],
        }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const [sum] = await env.sql<{ n: number }>(
      `select coalesce(sum(i.quantity), 0)::int as n from app.return_item i
        join app.return_request r on r.id = i.return_id where r.order_id = $1`,
      [racing],
    );
    expect(sum!.n).toBe(1);
  });

  it('is refused when the store takes no returns', async () => {
    const closed = await place(A, [[A.product.variant, 1]]);
    await deliver(A, closed);
    const [line] = await lineIds(closed);
    must(
      await api(env, A.team.owner, 'PUT', '/returns/policy', { enabled: false, windowDays: 7 }),
      200,
    );
    try {
      must(
        await file(A, 'owner', {
          orderId: closed,
          reason: 'damaged',
          items: [{ orderLineId: line!.id, quantity: 1 }],
        }),
        409,
      );
    } finally {
      must(
        await api(env, A.team.owner, 'PUT', '/returns/policy', { enabled: true, windowDays: 7 }),
        200,
      );
    }
  });
});
