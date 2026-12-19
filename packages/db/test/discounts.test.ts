import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { discount, discountRedemption } from '../src/schema/index.js';
import { createTenantDb } from '../src/tenant-db.js';
import type { TenantDb } from '../src/tenant-db.js';
import { uuidv7 } from '../src/uuidv7.js';
import { insertOrder } from './support/order.js';
import { createTenants, errorOf } from './support/seed.js';
import type { Tenants } from './support/seed.js';

const urls = inject('testDb');

let pool: pg.Pool;
let tenantDb: TenantDb;
let t: Tenants;
const ids = {} as Record<'a' | 'b', string>;

const code = (tenantId: string, id = uuidv7()) => ({
  tenantId,
  id,
  code: 'SAVE10',
  type: 'percent' as const,
  percentOff: 10,
  currency: 'NPR',
});
const redemption = (tenantId: string, discountId: string) => ({
  tenantId,
  discountId,
  orderId: uuidv7(),
  code: 'SAVE10',
  amount: 100,
  currency: 'NPR',
});

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'discounts');
  pool = new pg.Pool({ connectionString: urls.user, max: 2 });
  tenantDb = createTenantDb(pool);
  for (const key of ['a', 'b'] as const) {
    ids[key] = uuidv7();
    await tenantDb.run({ tenantId: t[key] }, async (tx) => {
      await tx.insert(discount).values(code(t[key], ids[key]));
      const row = redemption(t[key], ids[key]);
      await insertOrder(tx, t[key], row.orderId);
      await tx.insert(discountRedemption).values(row);
    });
  }
});

afterAll(async () => {
  await pool.end();
});

const inA = (fn: Parameters<TenantDb['run']>[1]) => tenantDb.run({ tenantId: t.a }, fn);

describe('discount tables (SEC-RLS-01, SEC-TEN-04)', () => {
  it('each tenant sees only its own rows; none without a tenant', async () => {
    for (const table of [discount, discountRedemption]) {
      const rows = await tenantDb.run({ tenantId: t.a }, (tx) => tx.select().from(table));
      expect(rows.map((r) => (r as { tenantId: string }).tenantId)).toEqual([t.a]);
    }
    expect((await pool.query('select count(*)::int as n from app.discount')).rows[0].n).toBe(0);
  });

  it("A cannot write for B or redeem B's code", async () => {
    expect(await errorOf(() => inA((tx) => tx.insert(discount).values(code(t.b))))).toMatch(
      /row-level security/,
    );
    expect(
      await errorOf(() =>
        inA((tx) => tx.insert(discountRedemption).values(redemption(t.a, ids.b))),
      ),
    ).toMatch(/discount_redemption_discount_fk/);
  });

  it('redemptions cannot be changed or removed by the runtime role', async () => {
    for (const statement of [
      sql`update app.discount_redemption set amount = 1`,
      sql`delete from app.discount_redemption`,
    ]) {
      expect(await errorOf(() => inA((tx) => tx.execute(statement)))).toMatch(/permission denied/);
    }
  });

  it('the database keeps the value, the window and the usage limit honest', async () => {
    for (const [patch, constraint] of [
      [sql`percent_off = 101`, /discount_value_check/],
      [sql`amount_off = 5`, /discount_value_check/],
      [sql`used_count = 2, usage_limit = 1`, /discount_usage_check/],
      [sql`starts_at = now(), ends_at = now()`, /discount_window_check/],
      [sql`code = 'lower'`, /discount_code_check/],
    ] as const) {
      expect(
        await errorOf(() => inA((tx) => tx.execute(sql`update app.discount set ${patch}`))),
      ).toMatch(constraint);
    }
  });
});
