/**
 * Automatic offers end to end: the same price on the listing, product page, cart, quote and order,
 * flash sale stock under competing checkouts and after cancelling, limits per customer, first-order
 * and free delivery codes, refunds of a discounted line, permissions and another store.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, nextIp, type CallOptions, type CallResult } from '../support/auth.js';
import { api, createTeam, must, npr, simpleProduct, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
let team: Team;
let other: Team;
const host = 'a-offers.test.example';
const otherHost = 'b-offers.test.example';
let rate: string;

beforeAll(async () => {
  await env.start('multi');
  team = await createTeam(env, 'offers-a');
  other = await createTeam(env, 'offers-b');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, $2, now()), ($3, $4, now())`,
    [team.owner.businessId, host, other.owner.businessId, otherHost],
  );
  rate = must(
    await api(env, team.owner, 'POST', '/shipping-zones', {
      name: 'Everywhere',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(10_000) }],
    }),
    201,
  ).body.rates[0].id as string;
}, 180_000);

afterAll(async () => {
  await env.stop();
});

async function product(price = 100_000, stock = 50) {
  const body = simpleProduct();
  body.variants[0]!.price = npr(price);
  const p = must(await api(env, team.owner, 'POST', '/products', body), 201).body;
  must(await api(env, team.owner, 'POST', `/products/${p.id}/publish`), 200);
  const variant = p.variants[0].id as string;
  must(
    await api(env, team.owner, 'POST', `/inventory/variants/${variant}/adjustments`, {
      delta: stock,
      reason: 'received',
    }),
    201,
  );
  return { id: p.id as string, slug: p.slug as string, variant };
}

const offer = (over: Record<string, unknown>) => ({
  name: 'Offer',
  active: true,
  startsAt: null,
  endsAt: null,
  perCustomerLimit: null,
  ...over,
});
const flashSale = (productId: string, over: Record<string, unknown> = {}) =>
  offer({
    kind: 'flash_sale',
    name: 'Dashain flash',
    endsAt: new Date(Date.now() + 3_600_000).toISOString(),
    target: { type: 'products', productIds: [productId] },
    value: { type: 'percent', percentOff: 40 },
    stockLimit: null,
    ...over,
  });

async function create(body: Record<string, unknown>): Promise<string> {
  return must(await api(env, team.owner, 'POST', '/promotions', body), 201).body.id as string;
}
const off = async (id: string, body: Record<string, unknown>) =>
  must(await api(env, team.owner, 'PUT', `/promotions/${id}`, { ...body, active: false }), 200);

function shopper(on = host) {
  let cookie: string | undefined;
  const ip = nextIp();
  const call = async (method: string, path: string, o: CallOptions = {}): Promise<CallResult> => {
    const r = await env.call(method, `/api/v1/store${path}`, {
      host: on,
      origin: `https://${on}`,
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
      must(await call('POST', '/cart/items', { body: { variantId, quantity } }), 201).body,
    quote: async (body: Record<string, unknown> = {}) =>
      must(
        await call('POST', '/checkout/quote', {
          body: { province: 'Bagmati', district: 'Kathmandu', rateId: rate, ...body },
        }),
        200,
      ).body,
    place: (body: Record<string, unknown> = {}) =>
      call('POST', '/checkout', {
        body: form(body),
        headers: { 'idempotency-key': crypto.randomUUID() },
      }),
  };
}

let phone = 9_810_000_000;
const form = (over: Record<string, unknown> = {}) => ({
  email: `buyer${phone}@shop.test`,
  name: 'Sita Sharma',
  phone: String(++phone),
  province: 'Bagmati',
  district: 'Kathmandu',
  municipality: 'Kathmandu',
  street: 'Ward 4',
  rateId: rate,
  paymentMethod: 'cod',
  ...over,
});

const sold = async (id: string) =>
  must(await api(env, team.owner, 'GET', `/promotions/${id}`), 200).body.unitsSold as number;

describe('one price everywhere', () => {
  it('shows the sale on the listing and page, and charges it through to the order', async () => {
    const p = await product();
    const body = flashSale(p.id, { stockLimit: 10 });
    const id = await create(body);

    const page = must(await shopper().call('GET', `/products/${p.slug}`), 200).body;
    expect(page.variants[0]).toMatchObject({
      price: npr(60_000),
      compareAtPrice: npr(100_000),
      sale: { name: 'Dashain flash', remaining: 10 },
    });
    const home = must(await shopper().call('GET', '/home'), 200).body;
    const section = home.sections.find((s: { type: string }) => s.type === 'sale');
    expect(section.sales[0].products[0]).toMatchObject({ slug: p.slug, priceFrom: npr(60_000) });

    const s = shopper();
    const cart = await s.add(p.variant, 2);
    expect(cart).toMatchObject({ subtotal: npr(200_000), total: npr(120_000) });
    expect(cart.lines[0].discount).toEqual(npr(80_000));
    const quote = await s.quote();
    expect(quote.total).toEqual(npr(130_000));

    const placed = must(await s.place({ expectedTotal: 130_000 }), 201).body;
    expect(await sold(id)).toBe(2);
    const order = must(await api(env, team.owner, 'GET', `/orders/${placed.orderId}`), 200).body;
    expect(order).toMatchObject({
      subtotal: npr(200_000),
      total: npr(130_000),
      discount: null,
      discounts: [{ kind: 'flash_sale', name: 'Dashain flash', amount: npr(80_000) }],
    });
    // Editing the offer later does not rewrite the order.
    await off(id, body);
    expect(
      must(await api(env, team.owner, 'GET', `/orders/${placed.orderId}`), 200).body.total,
    ).toEqual(npr(130_000));

    // Cancelling gives the sale stock back, once.
    must(await api(env, team.owner, 'POST', `/orders/${placed.orderId}/cancel`, {}), 200);
    expect(await sold(id)).toBe(0);
    must(await api(env, team.owner, 'DELETE', `/promotions/${id}`), 409);
  });

  it('never sells past the sale stock when two checkouts race', async () => {
    const p = await product();
    const body = flashSale(p.id, { stockLimit: 1 });
    const id = await create(body);
    const [a, b] = [shopper(), shopper()];
    await a.add(p.variant);
    await b.add(p.variant);
    const results = await Promise.all([
      a.place({ expectedTotal: 70_000 }),
      b.place({ expectedTotal: 70_000 }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await sold(id)).toBe(1);
    // Sold out: full price again, and no sale badge.
    expect((await shopper().add(p.variant)).total).toEqual(npr(100_000));
    await off(id, body);
  });
});

describe('codes and limits', () => {
  it('waives delivery for a free delivery code and only on a first order', async () => {
    const p = await product();
    must(
      await api(env, team.owner, 'POST', '/discounts', {
        code: 'WELCOME',
        type: 'free_shipping',
        firstOrderOnly: true,
      }),
      201,
    );
    const contact = { email: 'first@shop.test', phone: '9800000001' };
    const s = shopper();
    await s.add(p.variant);
    const quote = await s.quote({ discountCode: 'welcome', ...contact });
    expect(quote).toMatchObject({ freeShipping: true, delivery: npr(0), total: npr(100_000) });
    const placed = must(await s.place({ ...contact, discountCode: 'WELCOME' }), 201).body;
    const order = must(await api(env, team.owner, 'GET', `/orders/${placed.orderId}`), 200).body;
    expect(order).toMatchObject({
      total: npr(100_000),
      delivery: { price: npr(0) },
      discounts: [{ kind: 'free_shipping', name: 'WELCOME', amount: npr(10_000) }],
    });

    await s.add(p.variant);
    // Either detail is enough to recognise the customer.
    const again = await s.quote({ discountCode: 'WELCOME', phone: '+977 9800000001' });
    expect(again).toMatchObject({ discountError: 'not_first_order', total: npr(110_000) });
    const refused = must(await s.place({ email: 'First@shop.test', discountCode: 'WELCOME' }), 422);
    expect(refused.body.errors[0].code).toBe('not_first_order');
  });

  it('limits a code per customer and returns the use when the order is cancelled', async () => {
    const p = await product();
    must(
      await api(env, team.owner, 'POST', '/discounts', {
        code: 'ONCE',
        type: 'percent',
        percentOff: 10,
        perCustomerLimit: 1,
      }),
      201,
    );
    const contact = { email: 'once@shop.test', discountCode: 'ONCE' };
    const s = shopper();
    await s.add(p.variant);
    const placed = must(await s.place(contact), 201).body;
    await s.add(p.variant);
    expect(must(await s.place(contact), 422).body.errors[0].code).toBe('already_used');
    must(await api(env, team.owner, 'POST', `/orders/${placed.orderId}/cancel`, {}), 200);
    must(await s.place(contact), 201);
  });

  it('keeps an offer with a customer limit away from guests', async () => {
    const p = await product();
    const body = flashSale(p.id, { perCustomerLimit: 1 });
    const id = await create(body);
    expect((await shopper().add(p.variant)).total).toEqual(npr(100_000));
    await off(id, body);
  });

  it('records each line’s own discount, so a return refunds what was paid', async () => {
    const reduced = await product(100_000);
    const full = await product(100_000);
    const body = offer({
      kind: 'product_discount',
      target: { type: 'products', productIds: [reduced.id] },
      value: { type: 'percent', percentOff: 50 },
    });
    const id = await create(body);
    const s = shopper();
    await s.add(reduced.variant);
    await s.add(full.variant);
    const placed = must(await s.place(), 201).body;
    const lines = await env.sql<{ discount_amount: string }>(
      'select discount_amount from app.order_line where order_id = $1 order by position',
      [placed.orderId],
    );
    expect(lines.map((l) => Number(l.discount_amount))).toEqual([50_000, 0]);
    await off(id, body);
  });
});

describe('managing offers', () => {
  it('needs discounts:manage and stays inside the store', async () => {
    const p = await product();
    const body = flashSale(p.id);
    must(await api(env, team.staff, 'GET', '/promotions'), 403);
    must(await api(env, team.staff, 'POST', '/promotions', body), 403);
    const id = await create(body);
    must(await api(env, other.owner, 'GET', `/promotions/${id}`), 404);
    must(await api(env, other.owner, 'PUT', `/promotions/${id}`, body), 404);
    must(await api(env, other.owner, 'DELETE', `/promotions/${id}`), 404);
    expect(must(await api(env, other.owner, 'GET', '/promotions'), 200).body.data).toHaveLength(0);
    must(await api(env, team.owner, 'DELETE', `/promotions/${id}`), 204);
  });

  it('refuses a wrong currency and an end before the start', async () => {
    const bad = offer({
      kind: 'order_discount',
      minimumSubtotal: { amount: 1, currency: 'USD' },
      value: { type: 'percent', percentOff: 5 },
      startsAt: '2030-01-02T00:00:00.000Z',
      endsAt: '2030-01-01T00:00:00.000Z',
    });
    const r = must(await api(env, team.owner, 'POST', '/promotions', bad), 422);
    expect(r.body.errors.map((e: { path: string }) => e.path).sort()).toEqual([
      'endsAt',
      'minimumSubtotal.currency',
    ]);
  });
});
