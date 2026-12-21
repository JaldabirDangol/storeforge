/**
 * Low stock alerts, CSV import and export, bulk price and stock changes, bulk order actions and
 * the sales report: what they do, who may do it, and that another store is never touched.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCsv } from '../../src/platform/http/csv.js';
import { AuthTestEnv, nextIp, type Actor } from '../support/auth.js';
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
const HOST = 'bulk.test.example';
let rate: string;

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'bulk-a');
  b = await env.createOwner('owner-b@bulk.test', 'Bulk B');
  await env.sql(
    'insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())',
    [a.owner.businessId, HOST],
  );
  await env.sql('update app.tenant_settings set contact_email = $2 where tenant_id = $1', [
    a.owner.businessId,
    'shop@bulk-a.test',
  ]);
  rate = must(
    await api(env, a.owner, 'POST', '/shipping-zones', {
      name: 'All',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(10_000) }],
    }),
    201,
  ).body.rates[0].id;
}, 180_000);

afterAll(async () => {
  await env.stop();
});

async function publishedProduct(overrides: Record<string, unknown> = {}, stock = 0) {
  const p = must(
    await api(env, a.owner, 'POST', '/products', simpleProduct(overrides)),
    201,
  ).body;
  must(await api(env, a.owner, 'POST', `/products/${p.id}/publish`), 200);
  const variantId = p.variants[0].id as string;
  if (stock > 0) await adjust(variantId, stock);
  return { id: p.id as string, variantId, slug: p.slug as string, title: p.title as string };
}

async function adjust(variantId: string, delta: number) {
  must(
    await api(env, a.owner, 'POST', `/inventory/variants/${variantId}/adjustments`, {
      delta,
      reason: delta > 0 ? 'received' : 'damaged',
    }),
    201,
  );
}

let phone = 9_820_000_000;
async function place(variantId: string, quantity: number, name = 'Sita Sharma'): Promise<string> {
  const ip = nextIp();
  const call = (path: string, o: Record<string, unknown>) =>
    env.call('POST', `/api/v1/store${path}`, { host: HOST, origin: `https://${HOST}`, ip, ...o });
  const added = must(await call('/cart/items', { body: { variantId, quantity } }), 201);
  return must(
    await call('/checkout', {
      cookie: added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0],
      headers: { 'idempotency-key': randomUUID() },
      body: {
        email: 'buyer@shop.test',
        name,
        phone: String(++phone),
        province: 'Bagmati',
        district: 'Kathmandu',
        municipality: 'Kathmandu',
        street: 'Ward 4',
        rateId: rate,
        paymentMethod: 'cod',
      },
    }),
    201,
  ).body.orderId;
}

const alerts = async () =>
  (
    await env.sql<{ items: { title: string; available: number }[] }>(
      `select payload->'stock'->'items' as items from app.outbox
        where kind = 'low-stock' and tenant_id = $1 order by created_at, id`,
      [a.owner.businessId],
    )
  ).map((r) => r.items);

const stockOf = async (variantId: string) =>
  must(await api(env, a.owner, 'GET', `/inventory/variants/${variantId}`), 200).body.available;

const movements = async (variantId: string) =>
  must(await api(env, a.owner, 'GET', `/inventory/variants/${variantId}/movements`), 200).body
    .data as { delta: number; reason: string; note: string | null }[];

describe('low stock', () => {
  it('lists what is low and mails each variant once until restocked', async () => {
    const p = await publishedProduct({ title: 'Lamp' }, 8);
    expect(await alerts()).toEqual([]);
    await place(p.variantId, 3); // 5 left: the default threshold
    expect(await alerts()).toEqual([[expect.objectContaining({ title: 'Lamp', available: 5 })]]);
    await adjust(p.variantId, -1);
    expect(await alerts()).toHaveLength(1);

    const list = must(await api(env, a.staff, 'GET', '/inventory/low-stock'), 200).body;
    expect(list).toMatchObject({ threshold: 5, total: 1 });
    expect(list.data[0]).toMatchObject({ variantId: p.variantId, available: 4 });

    await adjust(p.variantId, 10);
    expect(must(await api(env, a.staff, 'GET', '/inventory/low-stock'), 200).body.total).toBe(0);
    await adjust(p.variantId, -12);
    expect(await alerts()).toHaveLength(2);

    // Raising the threshold tells about what is newly low, not about what was already told.
    const other = await publishedProduct({ title: 'Rug' }, 20);
    must(
      await api(env, a.owner, 'PUT', '/inventory/alert-settings', {
        threshold: 25,
        emailEnabled: true,
      }),
      200,
    );
    const sent = await alerts();
    expect(sent).toHaveLength(3);
    expect(sent[2]).toEqual([expect.objectContaining({ title: 'Rug', available: 20 })]);
    await adjust(other.variantId, -1);
    expect(await alerts()).toHaveLength(3);
  });

  it('lets staff read the settings but only settings:manage change them', async () => {
    must(await api(env, a.staff, 'GET', '/inventory/alert-settings'), 200);
    for (const actor of [a.manager, a.staff]) {
      must(
        await api(env, actor, 'PUT', '/inventory/alert-settings', {
          threshold: 1,
          emailEnabled: false,
        }),
        403,
      );
    }
    expect(must(await api(env, b, 'GET', '/inventory/low-stock'), 200).body.total).toBe(0);
    expect(must(await api(env, b, 'GET', '/inventory/alert-settings'), 200).body).toEqual({
      threshold: 5,
      emailEnabled: true,
    });
  });
});

const HEADER =
  'handle,title,option1_name,option1_value,sku,price,compare_at_price,cost_price,stock';
const importCsv = (actor: Actor, csv: string, dryRun = false) =>
  api(env, actor, 'POST', '/bulk/products/import', { csv, dryRun });
const productCount = async (tenantId: string) =>
  Number(
    (
      await env.sql<{ n: string }>('select count(*) as n from app.product where tenant_id = $1', [
        tenantId,
      ])
    )[0]!.n,
  );

describe('CSV import and export', () => {
  const file = [
    HEADER,
    'csv-tee,CSV Tee,Size,S,TEE-S,500,,200,4',
    'csv-tee,,Size,M,TEE-M,550.50,600,,0',
    ',"=Formula, mug",,,MUG-1,100,,,7',
  ].join('\n');

  it('checks without writing, then creates drafts with stock through the ledger', async () => {
    const before = await productCount(a.owner.businessId);
    const dry = must(await importCsv(a.manager, file, true), 200).body;
    expect(dry).toEqual({
      dryRun: true,
      applied: false,
      rows: 3,
      productsCreated: 2,
      productsUpdated: 0,
      variantsUpdated: 0,
      errors: [],
    });
    expect(await productCount(a.owner.businessId)).toBe(before);

    const done = must(await importCsv(a.manager, file), 200).body;
    expect(done).toMatchObject({ applied: true, productsCreated: 2, errors: [] });
    const rows = await env.sql<{ sku: string; cost_amount: string | null; available: number }>(
      `select v.sku, v.cost_amount, coalesce(l.available, 0) as available
         from app.product_variant v left join app.inventory_level l
           on l.tenant_id = v.tenant_id and l.variant_id = v.id
        where v.tenant_id = $1 and v.sku in ('TEE-S', 'TEE-M', 'MUG-1') order by v.sku`,
      [a.owner.businessId],
    );
    expect(rows).toEqual([
      { sku: 'MUG-1', cost_amount: null, available: 7 },
      { sku: 'TEE-M', cost_amount: null, available: 0 },
      { sku: 'TEE-S', cost_amount: '20000', available: 4 },
    ]);

    const exported = await api(env, a.manager, 'GET', '/bulk/products/export');
    expect(exported.status).toBe(200);
    expect(exported.headers['content-type']).toContain('text/csv');
    const text = exported.text as string;
    expect(text).toContain(`"'=Formula, mug"`);
    // The export goes back in unchanged.
    const again = must(await importCsv(a.manager, text, true), 200).body;
    expect(again).toMatchObject({ errors: [], productsCreated: 0, productsUpdated: 0 });
    expect(parseCsv(text)[0]).toContain('cost_price');
  });

  it('updates an existing product, and records the stock change', async () => {
    const done = must(
      await importCsv(a.owner, `${HEADER}\ncsv-tee,CSV Tee v2,Size,S,TEE-S,450,,210,9`),
      200,
    ).body;
    expect(done).toMatchObject({
      applied: true,
      productsCreated: 0,
      productsUpdated: 1,
      variantsUpdated: 1,
      errors: [],
    });
    const [row] = await env.sql<{ id: string; price_amount: string; title: string }>(
      `select v.id, v.price_amount, p.title from app.product_variant v
         join app.product p on p.tenant_id = v.tenant_id and p.id = v.product_id
        where v.tenant_id = $1 and v.sku = 'TEE-S'`,
      [a.owner.businessId],
    );
    expect(row).toMatchObject({ price_amount: '45000', title: 'CSV Tee v2' });
    expect(await movements(row!.id)).toContainEqual(
      expect.objectContaining({ delta: 5, reason: 'recount', note: 'CSV import' }),
    );
  });

  it('reports every bad row and then writes nothing', async () => {
    const before = await productCount(a.owner.businessId);
    const bad = [
      HEADER,
      'ok-product,Fine,,,OK-1,10,,,1',
      'bad-price,Bad,,,BP-1,ten,,,1',
      'taken-sku,Taken,,,MUG-1,10,,,',
      'low-was,Low,,,LW-1,10,5,,',
      'csv-tee,,Size,XL,TEE-XL,1,,,',
    ].join('\n');
    const r = must(await importCsv(a.owner, bad), 200).body;
    expect(r.applied).toBe(false);
    expect(r.errors.map((e: { row: number; column: string | null }) => [e.row, e.column])).toEqual([
      [3, 'price'],
      [4, null],
      [5, 'compare_at_price'],
      [6, 'sku'],
    ]);
    expect(await productCount(a.owner.businessId)).toBe(before);
    const unknown = must(await importCsv(a.owner, 'handle,nope\nx,1'), 200).body;
    expect(unknown.errors).toEqual([{ row: 1, column: 'nope', message: 'Unknown column' }]);
  });

  it('never matches or changes another store’s products', async () => {
    const mine = await productCount(a.owner.businessId);
    const r = must(await importCsv(b, `${HEADER}\ncsv-tee,Theirs,,,TEE-S,1,,,`), 200).body;
    expect(r).toMatchObject({ applied: true, productsCreated: 1, productsUpdated: 0 });
    expect(await productCount(a.owner.businessId)).toBe(mine);
    const text = (await api(env, b, 'GET', '/bulk/products/export')).text as string;
    expect(parseCsv(text)).toHaveLength(2);
  });

  it('is closed to staff', async () => {
    must(await importCsv(a.staff, file, true), 403);
    must(await api(env, a.staff, 'GET', '/bulk/products/export'), 403);
  });
});

describe('bulk price and stock', () => {
  it('changes prices all or none, with an audit row and a new product version', async () => {
    const one = await publishedProduct({
      variants: [{ price: npr(1000), compareAtPrice: npr(1050), costPrice: npr(400) }],
    });
    const two = await publishedProduct({ variants: [{ price: npr(999) }] });
    const r = must(
      await api(env, a.manager, 'POST', '/bulk/prices', {
        variantIds: [one.variantId, two.variantId],
        percent: 10,
      }),
      200,
    ).body;
    expect(r).toEqual({ updated: 2, compareAtCleared: 1 });
    const p = must(await api(env, a.owner, 'GET', `/products/${one.id}`), 200).body;
    expect(p.variants[0]).toMatchObject({
      price: npr(1100),
      compareAtPrice: null,
      costPrice: npr(400),
    });
    expect(p.version).toBeGreaterThan(2);
    const audit = await env.sql(
      `select 1 from app.audit_log where tenant_id = $1 and action = 'variant.bulk_update'
         and data->>'variantId' = $2`,
      [a.owner.businessId, one.variantId],
    );
    expect(audit).toHaveLength(1);

    const refused = await api(env, a.manager, 'POST', '/bulk/prices', {
      items: [
        { variantId: one.variantId, price: npr(5000) },
        { variantId: two.variantId, compareAtPrice: npr(1) },
      ],
    });
    expect(refused.status).toBe(422);
    expect(
      must(await api(env, a.owner, 'GET', `/products/${one.id}`), 200).body.variants[0].price,
    ).toEqual(npr(1100));

    const listed = must(await api(env, a.manager, 'GET', '/bulk/variants?limit=100'), 200).body;
    expect(listed.data).toContainEqual(
      expect.objectContaining({ variantId: one.variantId, costPrice: npr(400), available: 0 }),
    );
  });

  it('changes stock through the ledger, all or none', async () => {
    const one = await publishedProduct({}, 3);
    const two = await publishedProduct({}, 3);
    const r = must(
      await api(env, a.staff, 'POST', '/bulk/stock', {
        items: [
          { variantId: one.variantId, delta: 4 },
          { variantId: two.variantId, quantity: 3 },
        ],
        reason: 'received',
        note: 'delivery',
      }),
      200,
    ).body;
    expect(r).toEqual({ updated: 1, unchanged: 1 });
    expect(await stockOf(one.variantId)).toBe(7);
    expect((await movements(one.variantId))[0]).toMatchObject({ delta: 4, note: 'delivery' });

    const short = await api(env, a.staff, 'POST', '/bulk/stock', {
      items: [
        { variantId: one.variantId, delta: 1 },
        { variantId: two.variantId, delta: -99 },
      ],
      reason: 'correction',
    });
    expect(short.status).toBe(409);
    expect(await stockOf(one.variantId)).toBe(7);
  });

  it('refuses staff prices and another store’s variants', async () => {
    const one = await publishedProduct({}, 2);
    const body = { variantIds: [one.variantId], percent: 5 };
    must(await api(env, a.staff, 'POST', '/bulk/prices', body), 403);
    must(await api(env, a.staff, 'GET', '/bulk/variants'), 403);
    must(await api(env, b, 'POST', '/bulk/prices', body), 404);
    for (const change of [{ delta: -1 }, { delta: 1 }, { quantity: 0 }]) {
      must(
        await api(env, b, 'POST', '/bulk/stock', {
          items: [{ variantId: one.variantId, ...change }],
          reason: 'other',
        }),
        404,
      );
    }
    expect(await stockOf(one.variantId)).toBe(2);
  });
});

describe('orders in bulk, the order export and the sales report', () => {
  it('acts on each order on its own, and reports the figures', async () => {
    await env.sql(`update app."order" set status = 'cancelled' where tenant_id = $1`, [
      a.owner.businessId,
    ]);
    await env.sql(
      `update app."order" set created_at = now() - interval '100 days' where tenant_id = $1`,
      [a.owner.businessId],
    );
    const p = await publishedProduct(
      { title: 'Seller', variants: [{ price: npr(1000), costPrice: npr(600) }] },
      50,
    );
    const free = await publishedProduct({ title: 'No cost' }, 50);
    const first = await place(p.variantId, 3, '=cmd|calc');
    const second = await place(free.variantId, 1);
    const third = await place(p.variantId, 1);
    // A later cost change does not rewrite what was sold.
    must(
      await api(env, a.owner, 'POST', '/bulk/prices', {
        items: [{ variantId: p.variantId, costPrice: npr(1) }],
      }),
      200,
    );

    const ids = [first, second, randomUUID()];
    const confirmed = must(
      await api(env, a.staff, 'POST', '/bulk/orders/status', {
        orderIds: ids,
        action: 'confirm',
      }),
      200,
    ).body;
    expect(confirmed).toMatchObject({ succeeded: 2, failed: 1 });
    expect(confirmed.results[2]).toEqual({ orderId: ids[2], ok: false, code: 'NOT_FOUND' });
    must(
      await api(env, a.staff, 'POST', '/bulk/orders/cancel', { orderIds: [third] }),
      403,
    );
    const foreign = must(
      await api(env, b, 'POST', '/bulk/orders/cancel', { orderIds: [first] }),
      200,
    ).body;
    expect(foreign.results[0]).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const cancelled = must(
      await api(env, a.manager, 'POST', '/bulk/orders/cancel', { orderIds: [third] }),
      200,
    ).body;
    expect(cancelled).toMatchObject({ succeeded: 1, failed: 0 });
    expect(await stockOf(p.variantId)).toBe(47);

    const report = must(await api(env, a.manager, 'GET', '/reports/sales'), 200).body;
    expect(report).toMatchObject({
      orders: 2,
      cancelledOrders: 1,
      revenue: npr(3000 + 125_000 + 20_000),
      averageOrder: npr(74_000),
      profit: {
        sales: npr(3000),
        cost: npr(1800),
        profit: npr(1200),
        costedUnits: 3,
        uncostedUnits: 1,
      },
    });
    expect(report.cancellationRate).toBeCloseTo(1 / 3);
    expect(report.days).toHaveLength(30);
    expect(report.days[29]).toMatchObject({ orders: 2 });
    expect(report.bestSellers[0]).toMatchObject({ title: 'Seller', units: 3, sales: npr(3000) });
    expect(report.worstSellers[0]).toMatchObject({ units: 0 });

    const theirs = must(await api(env, b, 'GET', '/reports/sales'), 200).body;
    expect(theirs).toMatchObject({ orders: 0, averageOrder: null, cancellationRate: null });
    expect(theirs.bestSellers).toEqual([]);

    const range = await api(env, a.owner, 'GET', '/reports/sales?from=2026-01-02&to=2026-01-01');
    expect(range.status).toBe(422);
    must(await api(env, a.staff, 'GET', '/reports/sales'), 403);

    const csv = (await api(env, a.manager, 'GET', '/reports/orders/export?status=confirmed'))
      .text as string;
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(3);
    expect(csv).toContain("'=cmd|calc");
    expect(csv).toContain('3 x Seller');
    must(await api(env, a.staff, 'GET', '/reports/orders/export'), 403);
    const none = (await api(env, b, 'GET', '/reports/orders/export')).text as string;
    expect(parseCsv(none)).toHaveLength(1);
  });
});
