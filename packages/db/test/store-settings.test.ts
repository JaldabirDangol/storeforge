import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { shippingRate, shippingZone, storefrontTheme } from '../src/schema/index.js';
import { createTenantDb } from '../src/tenant-db.js';
import type { TenantDb } from '../src/tenant-db.js';
import { uuidv7 } from '../src/uuidv7.js';
import { createTenants, errorOf } from './support/seed.js';
import type { Tenants } from './support/seed.js';

const urls = inject('testDb');
const RLS_ERROR = /row-level security/;

let pool: pg.Pool;
let tenantDb: TenantDb;
let t: Tenants;
const zoneIds = { a: uuidv7(), b: uuidv7() };

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'store-settings');
  pool = new pg.Pool({ connectionString: urls.user, max: 2 });
  tenantDb = createTenantDb(pool);
  for (const key of ['a', 'b'] as const) {
    const tenantId = t[key];
    await tenantDb.run({ tenantId }, async (tx) => {
      await tx.insert(storefrontTheme).values({ tenantId, brandColor: '#7a2e1f' });
      await tx
        .insert(shippingZone)
        .values({ tenantId, id: zoneIds[key], name: 'Valley', regions: ['Kathmandu'] });
      await tx
        .insert(shippingRate)
        .values({ tenantId, zoneId: zoneIds[key], name: 'Standard', amount: 15000 });
    });
  }
});

afterAll(async () => {
  await pool.end();
});

describe('store settings tenant isolation (SEC-RLS-01, SEC-TEN-04)', () => {
  it('each tenant sees only its own rows', async () => {
    for (const table of [storefrontTheme, shippingZone, shippingRate]) {
      const rows = await tenantDb.run({ tenantId: t.a }, (tx) => tx.select().from(table));
      expect(rows).toHaveLength(1);
      expect((rows[0] as { tenantId: string }).tenantId).toBe(t.a);
    }
  });

  it('no tenant set: no rows and no writes', async () => {
    expect((await pool.query('select count(*)::int as n from app.shipping_zone')).rows[0].n).toBe(
      0,
    );
    expect(
      await errorOf(() =>
        pool.query(
          "insert into app.storefront_theme (tenant_id, brand_color) values ($1, '#000000')",
          [uuidv7()],
        ),
      ),
    ).toMatch(RLS_ERROR);
  });

  it("a rate cannot point at another tenant's zone", async () => {
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(shippingRate).values({
            tenantId: t.a,
            zoneId: zoneIds.b,
            name: 'Sneaky',
            amount: 1,
          }),
        ),
      ),
    ).toMatch(/shipping_rate_zone_fk/);
  });

  it('A cannot update B rows', async () => {
    const upd = await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx
        .update(shippingZone)
        .set({ name: 'hacked' })
        .where(eq(shippingZone.id, zoneIds.b))
        .returning(),
    );
    expect(upd).toHaveLength(0);
  });
});

describe('store settings constraints', () => {
  it('rejects malformed brand colours, negative amounts and duplicate zone names', async () => {
    for (const color of ['red', '#FFF', '#GGGGGG', '#7A2E1F', 'javascript:1']) {
      expect(
        await errorOf(() =>
          tenantDb.run({ tenantId: t.a }, (tx) =>
            tx.update(storefrontTheme).set({ brandColor: color }),
          ),
        ),
        color,
      ).toMatch(/storefront_theme_brand_color_check/);
    }
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) => tx.update(shippingRate).set({ amount: -1 })),
      ),
    ).toMatch(/shipping_rate_amount_check/);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(shippingZone).values({ tenantId: t.a, name: 'Valley' }),
        ),
      ),
    ).toMatch(/shipping_zone_name_key/);
  });

  it('deleting a zone deletes its rates', async () => {
    const id = uuidv7();
    await tenantDb.run({ tenantId: t.a }, async (tx) => {
      await tx.insert(shippingZone).values({ tenantId: t.a, id, name: 'Temporary' });
      await tx
        .insert(shippingRate)
        .values({ tenantId: t.a, zoneId: id, name: 'Flat', amount: 100 });
      await tx.delete(shippingZone).where(eq(shippingZone.id, id));
      expect(await tx.select().from(shippingRate).where(eq(shippingRate.zoneId, id))).toHaveLength(
        0,
      );
    });
  });

  it('the worker role has no access', async () => {
    const worker = new pg.Pool({ connectionString: urls.worker, max: 1 });
    try {
      expect(await errorOf(() => worker.query('select * from app.shipping_zone'))).toMatch(
        /permission denied/,
      );
    } finally {
      await worker.end();
    }
  });
});
