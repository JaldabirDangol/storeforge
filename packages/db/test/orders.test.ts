import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { order, orderCounter, orderLine, payment } from '../src/schema/index.js';
import { createTenantDb } from '../src/tenant-db.js';
import type { TenantDb } from '../src/tenant-db.js';
import { uuidv7 } from '../src/uuidv7.js';
import { orderRow } from './support/order.js';
import { createTenants, errorOf } from './support/seed.js';
import type { Tenants } from './support/seed.js';

const urls = inject('testDb');

let pool: pg.Pool;
let tenantDb: TenantDb;
let t: Tenants;
const ids = {} as Record<'a' | 'b', string>;

const line = (tenantId: string, orderId: string) => ({
  tenantId,
  orderId,
  productTitle: 'Tee',
  unitPrice: 50,
  quantity: 2,
  lineTotal: 100,
  position: 0,
});
const cod = (tenantId: string, orderId: string) => ({
  tenantId,
  orderId,
  method: 'cod' as const,
  amount: 100,
  currency: 'NPR',
});

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'orders');
  pool = new pg.Pool({ connectionString: urls.user, max: 2 });
  tenantDb = createTenantDb(pool);
  for (const key of ['a', 'b'] as const) {
    ids[key] = uuidv7();
    await tenantDb.run({ tenantId: t[key] }, async (tx) => {
      await tx.insert(orderCounter).values({ tenantId: t[key], lastNumber: 1 });
      await tx.insert(order).values(orderRow(t[key], ids[key]));
      await tx.insert(orderLine).values(line(t[key], ids[key]));
      await tx.insert(payment).values(cod(t[key], ids[key]));
    });
  }
});

afterAll(async () => {
  await pool.end();
});

const inA = (fn: Parameters<TenantDb['run']>[1]) => tenantDb.run({ tenantId: t.a }, fn);

describe('order tables', () => {
  it('each tenant sees only its own rows; none without a tenant', async () => {
    for (const table of [orderCounter, order, orderLine, payment]) {
      const rows = await tenantDb.run({ tenantId: t.a }, (tx) => tx.select().from(table));
      expect(rows.map((r) => (r as { tenantId: string }).tenantId)).toEqual([t.a]);
    }
    expect((await pool.query('select count(*)::int as n from app."order"')).rows[0].n).toBe(0);
  });

  it("A cannot write for B or attach to B's order", async () => {
    expect(
      await errorOf(() => inA((tx) => tx.insert(order).values(orderRow(t.b, uuidv7(), 2)))),
    ).toMatch(/row-level security/);
    expect(await errorOf(() => inA((tx) => tx.insert(orderLine).values(line(t.a, ids.b))))).toMatch(
      /order_line_order_fk/,
    );
    expect(await errorOf(() => inA((tx) => tx.insert(payment).values(cod(t.a, ids.b))))).toMatch(
      /payment_order_fk/,
    );
  });

  it('the runtime role cannot change or delete an order', async () => {
    for (const statement of [
      sql`update app."order" set total = 1`,
      // Contact details are the only other columns it may change (account deletion, 0035).
      sql`update app."order" set province = 'x'`,
      sql`update app."order" set number = 7`,
      sql`delete from app."order"`,
      sql`update app.order_line set quantity = 1`,
      sql`update app.payment set amount = 1`,
      sql`update app.order_event set note = 'x'`,
      sql`delete from app.order_event`,
      sql`delete from app.refund`,
      sql`delete from app.fulfillment`,
    ]) {
      expect(await errorOf(() => inA((tx) => tx.execute(statement)))).toMatch(/permission denied/);
    }
  });

  it('totals must add up and numbers are unique per store', async () => {
    const insert = (patch: object) =>
      errorOf(() =>
        inA((tx) => tx.insert(order).values({ ...orderRow(t.a, uuidv7(), 9), ...patch })),
      );
    expect(await insert({ total: 99 })).toMatch(/order_amounts_check/);
    expect(await insert({ discountAmount: 101, total: -1 })).toMatch(/order_amounts_check/);
    expect(await insert({ number: 1 })).toMatch(/order_number_key/);
  });
});
