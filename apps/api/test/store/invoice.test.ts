/**
 * The printable invoice (roadmap task 24): it carries the order's own snapshot, not today's
 * catalog; every role that reads orders can open it; another store's order is a 404; and the
 * logo it shows is served only for the store's current logo.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, nextIp } from '../support/auth.js';
import {
  ADMIN,
  api,
  createTeam,
  must,
  npr,
  simpleProduct,
  type Owner,
  type Team,
} from '../support/catalog.js';
import { getBytes, png } from '../support/images.js';

const env = new AuthTestEnv();
let a: Team;
let b: Owner;
const host = 'a-invoice.test.example';
let rate: string;

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'invoice-a');
  b = await env.createOwner('owner-b@invoice.test', 'Invoice Shop B');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
    [a.owner.businessId, host],
  );
  await env.sql(
    `update app.tenant_settings set contact_email = 'hello@shop-a.test', contact_phone = '01-5550100'
       where tenant_id = $1`,
    [a.owner.businessId],
  );
  rate = must(
    await api(env, a.owner, 'POST', '/shipping-zones', {
      name: 'Valley',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(10000) }],
    }),
    201,
  ).body.rates[0].id as string;
}, 180_000);

afterAll(async () => {
  await env.stop();
});

/** A published product with stock; returns its id and its one variant's id. */
async function product() {
  const p = must(
    await api(env, a.owner, 'POST', '/products', simpleProduct({ title: 'Dhaka topi' })),
    201,
  ).body;
  must(await api(env, a.owner, 'POST', `/products/${p.id}/publish`), 200);
  const variantId = p.variants[0].id as string;
  must(
    await api(env, a.owner, 'POST', `/inventory/variants/${variantId}/adjustments`, {
      delta: 10,
      reason: 'received',
    }),
    201,
  );
  return { productId: p.id as string, variantId };
}

/** A guest places a cash on delivery order of two units on store A. */
async function place(variantId: string): Promise<{ id: string; number: number }> {
  const ip = nextIp();
  const call = (method: string, path: string, o: Record<string, unknown> = {}) =>
    env.call(method, `/api/v1/store${path}`, { host, origin: `https://${host}`, ip, ...o });
  const added = must(await call('POST', '/cart/items', { body: { variantId, quantity: 2 } }), 201);
  const cookie = added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  const placed = must(
    await call('POST', '/checkout', {
      cookie,
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: {
        email: 'sita@buyer.test',
        name: 'Sita Sharma',
        phone: '9800000001',
        province: 'Bagmati',
        district: 'Lalitpur',
        municipality: 'Lalitpur',
        street: 'Ward 3, Pulchowk',
        landmark: 'Near the bus stop',
        rateId: rate,
        paymentMethod: 'cod',
      },
    }),
    201,
  ).body;
  return { id: placed.orderId as string, number: placed.number as number };
}

const invoiceOf = (actor: Owner | Team['staff'], id: string) =>
  api(env, actor, 'GET', `/orders/${id}/invoice`);

describe('invoice', () => {
  it("shows the store and the order's snapshot, even after the product changes", async () => {
    const { productId, variantId } = await product();
    const o = await place(variantId);
    // The catalog changes after the order: the invoice must not follow it.
    await env.sql(`update app.product set title = 'Renamed topi' where id = $1`, [productId]);
    await env.sql(`update app.product_variant set price_amount = 999900 where id = $1`, [
      variantId,
    ]);

    const invoice = must(await invoiceOf(a.staff, o.id), 200).body;
    expect(invoice).toMatchObject({
      store: {
        name: 'invoice-a shop',
        email: 'hello@shop-a.test',
        phone: '01-5550100',
        logoUrl: null,
      },
      timezone: 'Asia/Kathmandu',
      number: o.number,
      status: 'pending',
      customer: {
        name: 'Sita Sharma',
        email: 'sita@buyer.test',
        phone: '9800000001',
        district: 'Lalitpur',
        street: 'Ward 3, Pulchowk',
        landmark: 'Near the bus stop',
      },
      lines: [
        {
          productTitle: 'Dhaka topi',
          quantity: 2,
          unitPrice: npr(125000),
          lineTotal: npr(250000),
        },
      ],
      subtotal: npr(250000),
      discount: null,
      delivery: { zoneName: 'Valley', rateName: 'Standard', price: npr(10000) },
      total: npr(260000),
      payment: { method: 'cod', status: 'pending', reference: null, confirmedAt: null },
      refund: null,
    });
    // Staff notes and the history stay off a document that goes to the customer.
    expect(invoice).not.toHaveProperty('events');
  });

  it('shows the payment once it is received, and a cancelled order as cancelled', async () => {
    const { variantId } = await product();
    const o = await place(variantId);
    must(await api(env, a.manager, 'POST', `/orders/${o.id}/payment/confirm`, {}), 200);
    const paid = must(await invoiceOf(a.staff, o.id), 200).body;
    expect(paid.payment.status).toBe('paid');
    expect(paid.payment.confirmedAt).toEqual(expect.any(String));

    must(await api(env, a.manager, 'POST', `/orders/${o.id}/cancel`, {}), 200);
    const gone = must(await invoiceOf(a.staff, o.id), 200).body;
    expect(gone.status).toBe('cancelled');
    expect(gone.refund).toEqual({ amount: gone.total, paidAt: null });
  });

  it('passes an https logo through', async () => {
    const { variantId } = await product();
    const o = await place(variantId);
    await env.sql(
      `insert into app.storefront_theme (tenant_id, logo_ref) values ($1, 'https://cdn.test/logo.png')
         on conflict (tenant_id) do update set logo_ref = excluded.logo_ref`,
      [a.owner.businessId],
    );
    try {
      expect(must(await invoiceOf(a.staff, o.id), 200).body.store.logoUrl).toBe(
        'https://cdn.test/logo.png',
      );
    } finally {
      await env.sql('update app.storefront_theme set logo_ref = null where tenant_id = $1', [
        a.owner.businessId,
      ]);
    }
  });

  it('serves an uploaded logo to staff who cannot open settings, and only the current one', async () => {
    const { variantId } = await product();
    const o = await place(variantId);
    const uploaded = await request(env.app.getHttpServer())
      .post(`${ADMIN}/settings/theme/logo`)
      .set('Host', env.config.adminHost)
      .set('Origin', env.config.adminOrigin)
      .set('X-Forwarded-For', nextIp())
      .set('Cookie', a.owner.cookie)
      .attach('file', await png(400, 200), { filename: 'logo.png', contentType: 'image/png' });
    expect(uploaded.status).toBe(201);

    const logoUrl = must(await invoiceOf(a.staff, o.id), 200).body.store.logoUrl as string;
    expect(logoUrl).toMatch(/^\/api\/v1\/admin\/orders\/invoice-logo\/[0-9a-f]{32}\/w\d+\.webp$/);
    // Staff may not read settings, so the settings preview route is closed to them.
    must(await api(env, a.staff, 'GET', '/settings/theme'), 403);

    const logo = await getBytes(env, env.config.adminHost, logoUrl, a.staff.cookie);
    expect(logo.status).toBe(200);
    expect(logo.headers['content-type']).toBe('image/webp');
    expect(logo.headers['cache-control']).toBe('private, max-age=3600');

    // Another store, no session, or an asset that is not the current logo: nothing.
    expect((await getBytes(env, env.config.adminHost, logoUrl, b.cookie)).status).toBe(404);
    expect((await getBytes(env, env.config.adminHost, logoUrl)).status).toBe(401);
    const other = logoUrl.replace(/[0-9a-f]{32}/, '0'.repeat(32));
    expect((await getBytes(env, env.config.adminHost, other, a.staff.cookie)).status).toBe(404);
  });
});

describe('SEC-AUTHZ and SEC-IDOR for the invoice', () => {
  it('is a 401 without a session', async () => {
    const r = await env.call(
      'GET',
      `${ADMIN}/orders/00000000-0000-4000-8000-000000000000/invoice`,
      {},
    );
    expect(r.status).toBe(401);
  });

  it('every role can open it; another store gets a 404', async () => {
    const { variantId } = await product();
    const o = await place(variantId);
    for (const actor of [a.owner, a.admin, a.manager, a.staff]) {
      must(await invoiceOf(actor, o.id), 200);
    }
    must(await invoiceOf(b, o.id), 404);
    must(await api(env, a.staff, 'GET', '/orders/not-a-uuid/invoice'), 422);
  });
});
