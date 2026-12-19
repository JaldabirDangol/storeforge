import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { cart, cartItem, product, productVariant } from '../src/schema/index.js';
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
const ids = {} as Record<'a' | 'b', { variantId: string; cartId: string }>;

const newCart = (tenantId: string, id: string, hash: string) => ({
  tenantId,
  id,
  tokenHash: hash.repeat(64),
  expiresAt: new Date(Date.now() + 60_000),
});

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'cart');
  pool = new pg.Pool({ connectionString: urls.user, max: 2 });
  tenantDb = createTenantDb(pool);
  for (const key of ['a', 'b'] as const) {
    const tenantId = t[key];
    const productId = uuidv7();
    ids[key] = { variantId: uuidv7(), cartId: uuidv7() };
    const { variantId, cartId } = ids[key];
    await tenantDb.run({ tenantId }, async (tx) => {
      await tx.insert(product).values({ tenantId, id: productId, title: 'Mug', slug: 'mug' });
      await tx
        .insert(productVariant)
        .values({ tenantId, id: variantId, productId, priceAmount: 1000, currency: 'NPR' });
      // The same hash in both stores: a token is only looked up inside one tenant.
      await tx.insert(cart).values(newCart(tenantId, cartId, 'a'));
      await tx
        .insert(cartItem)
        .values({ tenantId, cartId, variantId, productTitle: 'Mug', quantity: 1 });
    });
  }
});

afterAll(async () => {
  await pool.end();
});

describe('cart tenant isolation (SEC-RLS-01)', () => {
  it('each tenant sees only its own carts and lines; no tenant sees none', async () => {
    for (const table of [cart, cartItem]) {
      const rows = await tenantDb.run({ tenantId: t.a }, (tx) => tx.select().from(table));
      expect(rows.map((r) => r.tenantId)).toEqual([t.a]);
    }
    expect((await pool.query('select count(*)::int as n from app.cart')).rows[0].n).toBe(0);
  });

  it('A cannot change B rows, write as B, or point at B’s cart or variant', async () => {
    const updated = await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx.update(cartItem).set({ quantity: 9 }).where(eq(cartItem.cartId, ids.b.cartId)).returning(),
    );
    expect(updated).toEqual([]);
    const insert = (values: typeof cartItem.$inferInsert) =>
      errorOf(() => tenantDb.run({ tenantId: t.a }, (tx) => tx.insert(cartItem).values(values)));
    const line = { productTitle: 'x', quantity: 1 };
    expect(await insert({ ...line, tenantId: t.b, cartId: ids.b.cartId })).toMatch(RLS_ERROR);
    expect(await insert({ ...line, tenantId: t.a, cartId: ids.b.cartId })).toMatch(
      /cart_item_cart_fk/,
    );
    expect(
      await insert({
        ...line,
        tenantId: t.a,
        cartId: ids.a.cartId,
        variantId: ids.b.variantId,
      }),
    ).toMatch(/cart_item_variant_fk/);
  });

  it('keeps the line when its variant is deleted, and drops lines with their cart', async () => {
    const lines = () => tenantDb.run({ tenantId: t.a }, (tx) => tx.select().from(cartItem));
    await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx.delete(productVariant).where(eq(productVariant.id, ids.a.variantId)),
    );
    expect(await lines()).toMatchObject([{ tenantId: t.a, variantId: null }]);
    await tenantDb.run({ tenantId: t.a }, (tx) => tx.delete(cart).where(eq(cart.id, ids.a.cartId)));
    expect(await lines()).toEqual([]);
  });
});
