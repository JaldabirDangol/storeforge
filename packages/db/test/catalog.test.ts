import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  category,
  product,
  productCategory,
  productImage,
  productOption,
  productOptionValue,
  productVariant,
  variantOptionValue,
} from '../src/schema/index.js';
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

interface Seeded {
  productId: string;
  optionId: string;
  valueId: string;
  variantId: string;
  categoryId: string;
}
const seeded = {} as Record<'a' | 'b', Seeded>;

beforeAll(async () => {
  t = await createTenants(urls.superuser, 'catalog');
  pool = new pg.Pool({ connectionString: urls.user, max: 2 });
  tenantDb = createTenantDb(pool);
  for (const key of ['a', 'b'] as const) {
    const tenantId = t[key];
    const ids = {
      productId: uuidv7(),
      optionId: uuidv7(),
      valueId: uuidv7(),
      variantId: uuidv7(),
      categoryId: uuidv7(),
    };
    await tenantDb.run({ tenantId }, async (tx) => {
      await tx
        .insert(category)
        .values({ tenantId, id: ids.categoryId, name: 'Shawls', slug: 'shawls' });
      await tx
        .insert(product)
        .values({ tenantId, id: ids.productId, title: 'Pashmina', slug: 'pashmina' });
      await tx
        .insert(productOption)
        .values({ tenantId, id: ids.optionId, productId: ids.productId, name: 'Size' });
      await tx
        .insert(productOptionValue)
        .values({ tenantId, id: ids.valueId, optionId: ids.optionId, value: 'M' });
      await tx.insert(productVariant).values({
        tenantId,
        id: ids.variantId,
        productId: ids.productId,
        sku: 'PASH-M',
        priceAmount: 125000,
        currency: 'NPR',
      });
      await tx.insert(variantOptionValue).values({
        tenantId,
        productId: ids.productId,
        variantId: ids.variantId,
        optionId: ids.optionId,
        optionValueId: ids.valueId,
      });
      await tx.insert(productCategory).values({
        tenantId,
        productId: ids.productId,
        categoryId: ids.categoryId,
      });
    });
    seeded[key] = ids;
  }
});

afterAll(async () => {
  await pool.end();
});

describe('catalog tenant isolation (SEC-RLS-01, SEC-TEN-04)', () => {
  const tables = [
    category,
    product,
    productOption,
    productOptionValue,
    productVariant,
    variantOptionValue,
    productCategory,
  ];

  it('each tenant sees only its own rows in every catalog table', async () => {
    for (const table of tables) {
      const rows = await tenantDb.run({ tenantId: t.a }, (tx) => tx.select().from(table));
      expect(rows).toHaveLength(1);
      expect((rows[0] as { tenantId: string }).tenantId).toBe(t.a);
    }
  });

  it('no tenant set: no rows and no writes', async () => {
    const r = await pool.query('select count(*)::int as n from app.product');
    expect(r.rows[0].n).toBe(0);
    expect(
      await errorOf(() =>
        pool.query(
          "insert into app.category (tenant_id, id, name, slug) values ($1, $2, 'x', 'x')",
          [t.a, uuidv7()],
        ),
      ),
    ).toMatch(RLS_ERROR);
  });

  it('A cannot update or delete B rows; B is unchanged', async () => {
    const upd = await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx
        .update(product)
        .set({ title: 'hacked' })
        .where(eq(product.id, seeded.b.productId))
        .returning(),
    );
    expect(upd).toHaveLength(0);
    const del = await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx.delete(productVariant).where(eq(productVariant.id, seeded.b.variantId)).returning(),
    );
    expect(del).toHaveLength(0);
    const b = await tenantDb.run({ tenantId: t.b }, (tx) => tx.select().from(product));
    expect(b[0]?.title).toBe('Pashmina');
  });

  it('refuses a row for another tenant', async () => {
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(product).values({ tenantId: t.b, title: 'x', slug: 'x' }),
        ),
      ),
    ).toMatch(RLS_ERROR);
  });

  it('composite foreign keys refuse pointing at another tenant row', async () => {
    // A product in tenant A in a category of tenant B: the FK sees (A, categoryOfB) as missing.
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, async (tx) => {
          await tx.insert(productCategory).values({
            tenantId: t.a,
            productId: seeded.a.productId,
            categoryId: seeded.b.categoryId,
          });
        }),
      ),
    ).toMatch(/product_category_category_fk|violates foreign key/);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(productVariant).values({
            tenantId: t.a,
            productId: seeded.b.productId,
            priceAmount: 1,
            currency: 'NPR',
          }),
        ),
      ),
    ).toMatch(/product_variant_product_fk/);
  });
});

describe('catalog constraints', () => {
  it('slugs and SKUs are unique per tenant, not across tenants', async () => {
    // Both tenants already hold slug "pashmina" and sku "PASH-M".
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(product).values({ tenantId: t.a, title: 'Again', slug: 'pashmina' }),
        ),
      ),
    ).toMatch(/product_slug_key/);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(category).values({ tenantId: t.a, name: 'Again', slug: 'shawls' }),
        ),
      ),
    ).toMatch(/category_slug_key/);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(productVariant).values({
            tenantId: t.a,
            productId: seeded.a.productId,
            sku: 'PASH-M',
            priceAmount: 1,
            currency: 'NPR',
          }),
        ),
      ),
    ).toMatch(/product_variant_sku_key/);
  });

  it('several variants may have no SKU', async () => {
    await tenantDb.run({ tenantId: t.a }, async (tx) => {
      for (let i = 0; i < 2; i += 1) {
        await tx.insert(productVariant).values({
          tenantId: t.a,
          productId: seeded.a.productId,
          priceAmount: 100,
          currency: 'NPR',
        });
      }
    });
  });

  it('refuses negative prices, a compare-at price not above the price, and bad currencies', async () => {
    const insert = (values: { priceAmount: number; compareAtAmount?: number; currency?: string }) =>
      errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(productVariant).values({
            tenantId: t.a,
            productId: seeded.a.productId,
            currency: 'NPR',
            ...values,
          }),
        ),
      );
    expect(await insert({ priceAmount: -1 })).toMatch(/product_variant_price_check/);
    expect(await insert({ priceAmount: 500, compareAtAmount: 500 })).toMatch(
      /product_variant_price_check/,
    );
    expect(await insert({ priceAmount: 500, compareAtAmount: 400 })).toMatch(
      /product_variant_price_check/,
    );
    expect(await insert({ priceAmount: 500, currency: 'npr' })).toMatch(
      /product_variant_currency_check/,
    );
    expect(await insert({ priceAmount: 500, compareAtAmount: 600 })).toBeNull();
  });

  it('refuses bad slugs, an unknown status and a status that disagrees with archived_at', async () => {
    const insert = (values: Partial<typeof product.$inferInsert>) =>
      errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx
            .insert(product)
            .values({ tenantId: t.a, title: 'T', slug: `ok-${uuidv7()}`, ...values }),
        ),
      );
    expect(await insert({ slug: 'Not A Slug' })).toMatch(/product_slug_check/);
    expect(await insert({ slug: 'double--dash' })).toMatch(/product_slug_check/);
    expect(await insert({ status: 'deleted' as never })).toMatch(/product_status_check/);
    expect(await insert({ status: 'archived' })).toMatch(/product_archived_check/);
    expect(await insert({ status: 'archived', archivedAt: new Date() })).toBeNull();
  });

  it('a variant cannot take a value from another product or option', async () => {
    const productId = uuidv7();
    const variantId = uuidv7();
    await tenantDb.run({ tenantId: t.a }, async (tx) => {
      await tx
        .insert(product)
        .values({ tenantId: t.a, id: productId, title: 'Other', slug: 'other' });
      await tx.insert(productVariant).values({
        tenantId: t.a,
        id: variantId,
        productId,
        priceAmount: 1,
        currency: 'NPR',
      });
    });
    // Option of the first product on a variant of the second.
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(variantOptionValue).values({
            tenantId: t.a,
            productId,
            variantId,
            optionId: seeded.a.optionId,
            optionValueId: seeded.a.valueId,
          }),
        ),
      ),
    ).toMatch(/variant_option_value_option_fk/);
    // A value that is not of the named option.
    const otherOption = uuidv7();
    await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx
        .insert(productOption)
        .values({ tenantId: t.a, id: otherOption, productId, name: 'Colour' }),
    );
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(variantOptionValue).values({
            tenantId: t.a,
            productId,
            variantId,
            optionId: otherOption,
            optionValueId: seeded.a.valueId,
          }),
        ),
      ),
    ).toMatch(/variant_option_value_value_fk/);
  });

  it('a category cannot be its own parent and cannot take a parent of another tenant', async () => {
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx
            .update(category)
            .set({ parentId: seeded.a.categoryId })
            .where(eq(category.id, seeded.a.categoryId)),
        ),
      ),
    ).toMatch(/category_parent_not_self_check/);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(category).values({
            tenantId: t.a,
            name: 'Child',
            slug: 'child',
            parentId: seeded.b.categoryId,
          }),
        ),
      ),
    ).toMatch(/category_parent_fk/);
  });

  it('deleting a product removes its options, variants and category links', async () => {
    const productId = uuidv7();
    const optionId = uuidv7();
    await tenantDb.run({ tenantId: t.b }, async (tx) => {
      await tx
        .insert(product)
        .values({ tenantId: t.b, id: productId, title: 'Gone', slug: 'gone' });
      await tx
        .insert(productOption)
        .values({ tenantId: t.b, id: optionId, productId, name: 'Size' });
      await tx
        .insert(productCategory)
        .values({ tenantId: t.b, productId, categoryId: seeded.b.categoryId });
      await tx.delete(product).where(eq(product.id, productId));
      expect(
        await tx.select().from(productOption).where(eq(productOption.id, optionId)),
      ).toHaveLength(0);
      expect(
        await tx.select().from(productCategory).where(eq(productCategory.productId, productId)),
      ).toHaveLength(0);
    });
  });

  it('product images: isolated per tenant, tied to a product of the same tenant, constrained', async () => {
    const image = (tenantId: string, productId: string, over: Record<string, unknown> = {}) => ({
      tenantId,
      productId,
      assetKey: 'a'.repeat(31) + (over.k ?? '1'),
      width: 800,
      height: 600,
      sourceFormat: 'jpeg' as const,
      variants: [{ width: 800, height: 600, format: 'webp' as const, bytes: 1000 }],
      ...over,
    });
    await tenantDb.run({ tenantId: t.a }, (tx) =>
      tx.insert(productImage).values(image(t.a, seeded.a.productId)),
    );
    // Another tenant sees none of it and cannot attach an image to this tenant's product.
    expect(await tenantDb.run({ tenantId: t.b }, (tx) => tx.select().from(productImage))).toEqual(
      [],
    );
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.b }, (tx) =>
          tx.insert(productImage).values(image(t.b, seeded.a.productId, { k: '2' })),
        ),
      ),
    ).toMatch(/product_image_product_fk/);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.b }, (tx) =>
          tx.insert(productImage).values(image(t.a, seeded.a.productId, { k: '3' })),
        ),
      ),
    ).toMatch(RLS_ERROR);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx.insert(productImage).values(image(t.a, seeded.a.productId)),
        ),
      ),
    ).toMatch(/product_image_asset_key/);
    expect(
      await errorOf(() =>
        tenantDb.run({ tenantId: t.a }, (tx) =>
          tx
            .insert(productImage)
            .values(image(t.a, seeded.a.productId, { k: '4', assetKey: '../../etc/passwd' })),
        ),
      ),
    ).toMatch(/product_image_asset_key_check/);
    // Deleting the product removes its image rows.
    await tenantDb.run({ tenantId: t.a }, async (tx) => {
      const productId = uuidv7();
      await tx
        .insert(product)
        .values({ tenantId: t.a, id: productId, title: 'Gone', slug: 'gone-img' });
      await tx.insert(productImage).values(image(t.a, productId, { k: '5' }));
      await tx.delete(product).where(eq(product.id, productId));
      expect(
        await tx.select().from(productImage).where(eq(productImage.productId, productId)),
      ).toHaveLength(0);
    });
  });

  it('the worker role has no access to catalog tables', async () => {
    const worker = new pg.Pool({ connectionString: urls.worker, max: 1 });
    try {
      expect(await errorOf(() => worker.query('select * from app.product'))).toMatch(
        /permission denied/,
      );
    } finally {
      await worker.end();
    }
  });
});
