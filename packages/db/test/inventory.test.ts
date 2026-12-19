import { eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { inventoryLevel, inventoryMovement, product, productVariant } from '../src/schema/index.js';
import { createTenantDb } from '../src/tenant-db.js';
import type { TenantDb } from '../src/tenant-db.js';
import { uuidv7 } from '../src/uuidv7.js';
import { asSuperuser, createTenants, errorOf } from './support/seed.js';
import type { Tenants } from './support/seed.js';

const urls = inject('testDb');
const RLS_ERROR = /row-level security/;

let pool: pg.Pool;
let tenantDb: TenantDb;
let t: Tenants;
const variants = {} as Record<'a' | 'b', { productId: string; variantId: string }>;

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'inventory');
  pool = new pg.Pool({ connectionString: urls.user, max: 2 });
  tenantDb = createTenantDb(pool);
  for (const key of ['a', 'b'] as const) {
    const tenantId = t[key];
    const ids = { productId: uuidv7(), variantId: uuidv7() };
    await tenantDb.run({ tenantId }, async (tx) => {
      await tx.insert(product).values({ tenantId, id: ids.productId, title: 'Mug', slug: 'mug' });
      await tx.insert(productVariant).values({
        tenantId,
        id: ids.variantId,
        productId: ids.productId,
        priceAmount: 1000,
        currency: 'NPR',
      });
      await tx.insert(inventoryLevel).values({ tenantId, variantId: ids.variantId, available: 5 });
      await tx.insert(inventoryMovement).values({
        tenantId,
        variantId: ids.variantId,
        delta: 5,
        balanceAfter: 5,
        reason: 'received',
      });
    });
    variants[key] = ids;
  }
});

afterAll(async () => {
  await pool.end();
});

describe('inventory tenant isolation (SEC-RLS-01, SEC-TEN-04)', () => {
  it('each tenant sees only its own level and ledger', async () => {
    for (const table of [inventoryLevel, inventoryMovement]) {
      const rows = await tenantDb.run({ tenantId: t.a }, (tx) => tx.select().from(table));
      expect(rows).toHaveLength(1);
      expect((rows[0] as { tenantId: string }).tenantId).toBe(t.a);
    }
  });

  it('no tenant set: nothing is visible and nothing can be written', async () => {
    expect((await pool.query('select count(*)::int as n from app.inventory_level')).rows[0].n).toBe(
      0,
    );
    expect(
      await errorOf(() =>
        pool.query(
          'insert into app.inventory_level (tenant_id, variant_id, available) values ($1, $2, 1)',
          [t.a, variants.a.variantId],
        ),
      ),
    ).toMatch(RLS_ERROR);
  });

  it('A cannot change B stock, and cannot point its stock at B variant', async () => {
    const upd = await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx
        .update(inventoryLevel)
        .set({ available: 99 })
        .where(eq(inventoryLevel.variantId, variants.b.variantId))
        .returning(),
    );
    expect(upd).toHaveLength(0);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(inventoryMovement).values({
            tenantId: t.a,
            variantId: variants.b.variantId,
            delta: 1,
            balanceAfter: 1,
            reason: 'received',
          }),
        ),
      ),
    ).toMatch(/violates foreign key|inventory_movement_variant_fk/);
  });
});

describe('inventory rules in the database', () => {
  it('stock cannot be negative or above the limit', async () => {
    const set = (available: number) =>
      errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx
            .update(inventoryLevel)
            .set({ available })
            .where(eq(inventoryLevel.variantId, variants.a.variantId)),
        ),
      );
    expect(await set(-1)).toMatch(/inventory_level_available_check/);
    expect(await set(1_000_000_001)).toMatch(/inventory_level_available_check/);
    expect(await set(0)).toBeNull();
    await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx
        .update(inventoryLevel)
        .set({ available: 5 })
        .where(eq(inventoryLevel.variantId, variants.a.variantId)),
    );
  });

  it('a ledger row needs a non-zero delta, a known reason and a whole reference', async () => {
    const insert = (over: Record<string, unknown>) =>
      errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(inventoryMovement).values({
            tenantId: t.a,
            variantId: variants.a.variantId,
            delta: 1,
            balanceAfter: 6,
            reason: 'received',
            ...over,
          } as typeof inventoryMovement.$inferInsert),
        ),
      );
    expect(await insert({ delta: 0 })).toMatch(/inventory_movement_delta_check/);
    expect(await insert({ reason: 'gift' })).toMatch(/inventory_movement_reason_check/);
    expect(await insert({ balanceAfter: -1 })).toMatch(/inventory_movement_balance_check/);
    expect(await insert({ referenceType: 'order' })).toMatch(/inventory_movement_reference_check/);
    expect(await insert({ note: '' })).toMatch(/inventory_movement_note_check/);
  });

  it('the ledger is append-only for app_user: no update, no delete (SEC-AUDIT-02 style)', async () => {
    const upd = await errorOf(() =>
      tenantDb.run({ tenantId: t.a }, (tx) =>
        tx.execute(sql`update app.inventory_movement set delta = 9`),
      ),
    );
    expect(upd).toMatch(/permission denied/);
    const del = await errorOf(() =>
      tenantDb.run({ tenantId: t.a }, (tx) => tx.execute(sql`delete from app.inventory_movement`)),
    );
    expect(del).toMatch(/permission denied/);
    const rows = await asSuperuser(
      urls.superuser,
      'select count(*)::int as n from app.inventory_movement where tenant_id = $1',
      [t.a],
    );
    expect(rows.rows[0]!.n).toBe(1);
  });

  it('deleting a variant removes its level and its history through the foreign key', async () => {
    const tenantId = t.b;
    const extra = { productId: uuidv7(), variantId: uuidv7() };
    await tenantDb.run({ tenantId }, async (tx) => {
      await tx.insert(product).values({ tenantId, id: extra.productId, title: 'Cup', slug: 'cup' });
      await tx.insert(productVariant).values({
        tenantId,
        id: extra.variantId,
        productId: extra.productId,
        priceAmount: 1,
        currency: 'NPR',
      });
      await tx
        .insert(inventoryLevel)
        .values({ tenantId, variantId: extra.variantId, available: 2 });
      await tx.insert(inventoryMovement).values({
        tenantId,
        variantId: extra.variantId,
        delta: 2,
        balanceAfter: 2,
        reason: 'received',
      });
    });
    await tenantDb.run({ tenantId }, (tx) =>
      tx.delete(productVariant).where(eq(productVariant.id, extra.variantId)),
    );
    const left = await asSuperuser(
      urls.superuser,
      `select (select count(*)::int from app.inventory_level where variant_id = $1) as levels,
              (select count(*)::int from app.inventory_movement where variant_id = $1) as moves`,
      [extra.variantId],
    );
    expect(left.rows[0]).toEqual({ levels: 0, moves: 0 });
  });
});
