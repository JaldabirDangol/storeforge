/**
 * Checkout (roadmap task 21): server-side money, tampered input, idempotency and double submit,
 * the race for the last unit, discount codes, delivery matching, isolation between two stores,
 * the confirmation page's token and the confirmation mail queued with the order.
 */
import { ORDER_TOKEN_HEADER } from '@storeforge/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { subtotalOf, totalOf } from '../../src/modules/checkout/amounts.js';
import { AuthTestEnv, nextIp, type CallOptions, type CallResult } from '../support/auth.js';
import { api, must, npr, simpleProduct, type Owner } from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Owner;
let b: Owner;
const hostA = 'a-checkout.test.example';
const hostB = 'b-checkout.test.example';
let rateA: string;
let rateB: string;

beforeAll(async () => {
  await env.start('multi');
  a = await env.createOwner('owner-a@checkout.test', 'Checkout Shop A');
  b = await env.createOwner('owner-b@checkout.test', 'Checkout Shop B');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, $2, now()), ($3, $4, now())`,
    [a.businessId, hostA, b.businessId, hostB],
  );
  const zone = async (owner: Owner, regions: string[], amount: number) =>
    must(
      await api(env, owner, 'POST', '/shipping-zones', {
        name: `Zone ${regions.join() || 'all'}`,
        regions,
        rates: [{ name: 'Standard', amount: npr(amount) }],
      }),
      201,
    ).body.rates[0].id as string;
  rateA = await zone(a, ['Kathmandu'], 10_000);
  await zone(a, [], 25_000);
  rateB = await zone(b, [], 100);
}, 180_000);

afterAll(async () => {
  await env.stop();
});

async function product(stock: number, owner: Owner = a): Promise<string> {
  const p = must(await api(env, owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, owner, 'POST', `/products/${p.id}/publish`), 200);
  const id = p.variants[0].id as string;
  must(
    await api(env, owner, 'POST', `/inventory/variants/${id}/adjustments`, {
      delta: stock,
      reason: 'received',
    }),
    201,
  );
  return id;
}

/** A browser on one store with its own address and cart cookie. */
function shopper(host = hostA) {
  let cookie: string | undefined;
  const ip = nextIp();
  const call = async (method: string, path: string, o: CallOptions = {}): Promise<CallResult> => {
    const r = await env.call(method, `/api/v1/store${path}`, {
      host,
      origin: `https://${host}`,
      ip,
      ...(cookie ? { cookie } : {}),
      ...o,
    });
    const set = r.setCookies.find((c) => c.startsWith('__Host-store_cart='));
    if (set) cookie = set.split(';')[0];
    return r;
  };
  return {
    call,
    add: async (variantId: string, quantity = 1) =>
      must(await call('POST', '/cart/items', { body: { variantId, quantity } }), 201),
    place: (body: Record<string, unknown>, key: string = crypto.randomUUID()) =>
      call('POST', '/checkout', { body, headers: { 'idempotency-key': key } }),
  };
}

let phone = 9_800_000_000;
const form = (over: Record<string, unknown> = {}) => ({
  email: 'Buyer@Shop.test',
  name: 'Sita Sharma',
  phone: String(++phone),
  province: 'Bagmati',
  district: 'Kathmandu',
  municipality: 'Kathmandu',
  street: 'Ward 4, Baluwatar',
  rateId: rateA,
  paymentMethod: 'cod',
  ...over,
});

const stockOf = async (variantId: string) =>
  (
    await env.sql<{ available: number }>(
      'select available from app.inventory_level where variant_id = $1',
      [variantId],
    )
  )[0]!.available;
const orders = async () =>
  (await env.sql<{ n: number }>('select count(*)::int as n from app."order"'))[0]!.n;

describe('order money', () => {
  it('is exact integer arithmetic and refuses unsafe results', () => {
    expect(
      subtotalOf([
        { unitPrice: 333, quantity: 3 },
        { unitPrice: 1, quantity: 1 },
      ]),
    ).toBe(1000);
    expect(subtotalOf([])).toBe(0);
    expect(subtotalOf([{ unitPrice: Number.MAX_SAFE_INTEGER, quantity: 2 }])).toBeNull();
    expect(totalOf(1000, 100, 250)).toBe(1150);
    expect(totalOf(1000, 1000, 0)).toBe(0);
    expect(totalOf(1000, 1001, 0)).toBeNull();
    expect(totalOf(1000, -1, 0)).toBeNull();
    expect(totalOf(Number.MAX_SAFE_INTEGER, 0, 1)).toBeNull();
  });
});

describe('placing an order', () => {
  it('SEC-INPUT-06 prices on the server, rejecting tampered fields, and opens with its token only', async () => {
    const variant = await product(5);
    const s = shopper();
    await s.add(variant, 2);
    const unit = (await s.call('GET', '/cart')).body.lines[0].unitPrice.amount as number;
    for (const tampered of [{ total: 1 }, { unitPrice: 1 }, { discountAmount: 999 }]) {
      must(await s.place({ ...form(), ...tampered }), 422);
    }
    const r = must(await s.place(form()), 201);
    expect(await stockOf(variant)).toBe(3);
    expect((await s.call('GET', '/cart')).body.lines).toEqual([]);

    const view = (token: string, host = hostA) =>
      shopper(host).call('GET', `/orders/${r.body.orderId}`, {
        headers: { [ORDER_TOKEN_HEADER]: token },
      });
    expect(must(await view(r.body.accessToken), 200).body).toMatchObject({
      number: r.body.number,
      status: 'pending',
      email: 'buyer@shop.test',
      subtotal: npr(unit * 2),
      discount: null,
      delivery: { rateName: 'Standard', price: npr(10_000) },
      total: npr(unit * 2 + 10_000),
      payment: { method: 'cod', status: 'pending', instructions: null },
      lines: [{ quantity: 2, unitPrice: npr(unit), lineTotal: npr(unit * 2) }],
    });
    must(await view('wrong'), 404);
    must(await view(r.body.accessToken, hostB), 404);

    const ledger = await env.sql<{ delta: number }>(
      'select delta from app.inventory_movement where reference_id = $1',
      [r.body.orderId],
    );
    expect(ledger).toEqual([{ delta: -2 }]);
    const audit = await env.sql<{ data: unknown }>(
      "select data from app.audit_log where action = 'order.place' and entity_id = $1",
      [r.body.orderId],
    );
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0]!.data)).not.toContain('Sita');
  });

  it('SEC-INPUT-06 refuses bad input, another store’s rate and a rate outside the address', async () => {
    const variant = await product(5);
    const s = shopper();
    await s.add(variant);
    const before = await orders();
    must(await s.call('POST', '/checkout', { body: form() }), 400);
    must(await s.place(form({ phone: 'x' })), 422);
    must(await s.place(form({ email: undefined })), 422);
    must(await s.place(form({ rateId: rateB })), 422);
    must(await s.place(form({ district: 'Pokhara', province: 'Gandaki' })), 422);
    must(await s.place(form({ paymentMethod: 'bank_transfer' })), 422);
    expect(must(await s.place(form({ expectedTotal: 1 })), 409).body.code).toBe('PRICE_CHANGED');
    expect(must(await shopper().place(form()), 409).body.code).toBe('CART_EMPTY');
    expect(await orders()).toBe(before);
    expect(await stockOf(variant)).toBe(5);
  });

  it('cannot order another store’s cart', async () => {
    const variant = await product(5);
    const s = shopper(hostA);
    await s.add(variant);
    const theirs = await s.call('POST', '/checkout', {
      host: hostB,
      origin: `https://${hostB}`,
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: form({ rateId: rateB }),
    });
    expect(must(theirs, 409).body.code).toBe('CART_EMPTY');
    expect(await stockOf(variant)).toBe(5);
  });

  it('SEC-INPUT-07 places one order however often it is submitted', async () => {
    const variant = await product(10);
    const s = shopper();
    await s.add(variant);
    const before = await orders();
    const body = form();
    const key = crypto.randomUUID();
    const together = await Promise.all([s.place(body, key), s.place(body, key)]);
    expect(together.map((r) => r.status)).toContain(201);
    const first = together.find((r) => r.status === 201)!;
    const again = must(await s.place(body, key), 201);
    expect(again.body).toEqual(first.body);
    expect(again.headers['idempotent-replayed']).toBe('true');
    must(await s.place({ ...body, name: 'Someone else' }, key), 422);

    // Two tabs, two keys, one cart.
    await s.add(variant);
    const tabs = await Promise.all([s.place(form()), s.place(form())]);
    expect(tabs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await orders()).toBe(before + 2);
    expect(await stockOf(variant)).toBe(8);
  });

  it('sells the last unit once', async () => {
    const variant = await product(1);
    const buyers = [shopper(), shopper(), shopper()];
    for (const s of buyers) await s.add(variant);
    const before = await orders();
    const results = await Promise.all(buyers.map((s) => s.place(form())));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await orders()).toBe(before + 1);
    expect(await stockOf(variant)).toBe(0);
    const numbers = await env.sql<{ number: number }>(
      'select number from app."order" where tenant_id = $1 order by number',
      [a.businessId],
    );
    expect(numbers.map((n) => n.number)).toEqual(numbers.map((_, i) => i + 1));
  });

  it('quotes and redeems a discount code; a refused code places nothing', async () => {
    must(
      await api(env, a, 'POST', '/discounts', {
        code: 'ONCE10',
        type: 'percent',
        percentOff: 10,
        usageLimit: 1,
      }),
      201,
    );
    const variant = await product(5);
    const s = shopper();
    await s.add(variant);
    const quote = must(
      await s.call('POST', '/checkout/quote', {
        body: { province: 'Bagmati', district: 'kathmandu', rateId: rateA, discountCode: 'once10' },
      }),
      200,
    ).body;
    const off = Math.floor(quote.subtotal.amount / 10);
    expect(quote).toMatchObject({
      discount: { code: 'ONCE10', amount: npr(off) },
      total: npr(quote.subtotal.amount - off + 10_000),
      paymentMethods: ['cod'],
    });
    expect(quote.deliveryOptions).toHaveLength(1);
    const body = form({ discountCode: 'ONCE10', expectedTotal: quote.total.amount });
    must(await s.place(body), 201);
    await s.add(variant);
    const refused = must(await s.place(form({ discountCode: 'ONCE10' })), 422);
    expect(refused.body.code).toBe('DISCOUNT_NOT_APPLICABLE');
    expect(await stockOf(variant)).toBe(4);
  });

  it('queues one confirmation mail with the order, whose link opens it (task 26)', async () => {
    const placedMail = async () =>
      env.sql<{ to: string; url: string; number: number }>(
        `select payload->>'to' as to, payload->>'url' as url,
                (payload->'order'->>'number')::int as number
           from app.outbox where tenant_id = $1 and kind = 'order-placed'`,
        [a.businessId],
      );
    const before = (await placedMail()).length;
    const variant = await product(5);
    const s = shopper();
    await s.add(variant);
    const key = crypto.randomUUID();
    const body = form();
    const r = must(await s.place(body, key), 201);
    // The same request again returns the stored order and queues nothing more.
    must(await s.place(body, key), 201);
    // A checkout that fails writes no mail: it is part of the order's transaction.
    must(await s.place(form()), 409);

    const queued = (await placedMail()).filter((m) => m.number === r.body.number);
    expect(queued).toHaveLength(1);
    expect((await placedMail()).length).toBe(before + 1);
    expect(queued[0]!.to).toBe('buyer@shop.test');
    const link = new URL(queued[0]!.url);
    expect(link.origin).toBe(`https://${hostA}`);
    expect(link.pathname).toBe(`/orders/${r.body.orderId}`);
    expect(link.search).toBe('');
    const token = link.hash.slice(1);
    expect(token).toBe(r.body.accessToken);
    must(
      await s.call('GET', `/orders/${r.body.orderId}`, {
        headers: { [ORDER_TOKEN_HEADER]: token },
      }),
      200,
    );
  });

  it('offers bank transfer with the text the shopper was shown', async () => {
    await env.sql(
      'update app.tenant_settings set bank_transfer_instructions = $2 where tenant_id = $1',
      [a.businessId, 'Nabil Bank 123'],
    );
    const variant = await product(2);
    const s = shopper();
    await s.add(variant);
    const r = must(await s.place(form({ paymentMethod: 'bank_transfer' })), 201);
    const seen = await s.call('GET', `/orders/${r.body.orderId}`, {
      headers: { [ORDER_TOKEN_HEADER]: r.body.accessToken },
    });
    expect(seen.body.payment.instructions).toBe('Nabil Bank 123');
  });

  it('SEC-IDOR-03 a status link opens only its own order, and only for 30 days', async () => {
    const variant = await product(5);
    const place = async () => {
      const s = shopper();
      await s.add(variant);
      return must(await s.place(form()), 201).body as { orderId: string; accessToken: string };
    };
    const mine = await place();
    const other = await place();
    const view = (orderId: string, token?: string) =>
      shopper().call('GET', `/orders/${orderId}`, {
        ...(token ? { headers: { [ORDER_TOKEN_HEADER]: token } } : {}),
      });
    must(await view(mine.orderId, mine.accessToken), 200);
    must(await view(mine.orderId), 404);
    must(await view(mine.orderId, other.accessToken), 404);
    await env.sql(`update app."order" set created_at = now() - interval '31 days' where id = $1`, [
      mine.orderId,
    ]);
    must(await view(mine.orderId, mine.accessToken), 404);
  });

  it('SEC-ABUSE-07 limits cash on delivery orders per phone number', async () => {
    const variant = await product(20);
    const s = shopper();
    const body = form();
    for (let i = 0; i < 5; i++) {
      await s.add(variant);
      must(await s.place(body), 201);
    }
    await s.add(variant);
    must(await s.place(body), 429);
  });
});
