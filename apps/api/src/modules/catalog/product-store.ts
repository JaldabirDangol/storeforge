import type { Product, ProductVariant } from '@storeforge/contracts';
import {
  product,
  productCategory,
  productImage,
  productOption,
  productOptionValue,
  productVariant,
  tenantSettings,
  variantOptionValue,
  type TenantTx,
} from '@storeforge/db';
import { asc, eq, sql } from 'drizzle-orm';
import { toImage } from './image-store.js';
import { SLUG_TAKEN, assertIfMatch, conflict, notFound, unprocessable } from './problems.js';

type VariantRow = typeof productVariant.$inferSelect;

export function toVariant(
  row: VariantRow,
  optionValues: ProductVariant['optionValues'],
): ProductVariant {
  return {
    id: row.id,
    sku: row.sku,
    price: { amount: row.priceAmount, currency: row.currency },
    compareAtPrice:
      row.compareAtAmount === null ? null : { amount: row.compareAtAmount, currency: row.currency },
    costPrice: row.costAmount === null ? null : { amount: row.costAmount, currency: row.currency },
    position: row.position,
    optionValues,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** One product with its options, variants and categories, or undefined (RLS hides other tenants). */
export async function loadProduct(tx: TenantTx, id: string): Promise<Product | undefined> {
  const [row] = await tx.select().from(product).where(eq(product.id, id));
  if (!row) return undefined;
  const [options, values, variants, links, categories, images] = await Promise.all([
    tx
      .select()
      .from(productOption)
      .where(eq(productOption.productId, id))
      .orderBy(asc(productOption.position), asc(productOption.id)),
    tx
      .select({ value: productOptionValue })
      .from(productOptionValue)
      .innerJoin(
        productOption,
        sql`${productOption.tenantId} = ${productOptionValue.tenantId} and ${productOption.id} = ${productOptionValue.optionId}`,
      )
      .where(eq(productOption.productId, id))
      .orderBy(asc(productOptionValue.position), asc(productOptionValue.id)),
    tx
      .select()
      .from(productVariant)
      .where(eq(productVariant.productId, id))
      .orderBy(asc(productVariant.position), asc(productVariant.id)),
    tx.select().from(variantOptionValue).where(eq(variantOptionValue.productId, id)),
    tx
      .select({ categoryId: productCategory.categoryId })
      .from(productCategory)
      .where(eq(productCategory.productId, id))
      .orderBy(asc(productCategory.categoryId)),
    tx
      .select()
      .from(productImage)
      .where(eq(productImage.productId, id))
      .orderBy(asc(productImage.position), asc(productImage.id)),
  ]);
  const optionById = new Map(options.map((o) => [o.id, o]));
  const valueById = new Map(values.map((v) => [v.value.id, v.value]));
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description,
    status: row.status,
    brand: row.brand,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    specifications: row.specifications,
    videoUrl: row.videoUrl,
    categoryIds: categories.map((c) => c.categoryId),
    options: options.map((o) => ({
      id: o.id,
      name: o.name,
      position: o.position,
      values: values
        .filter((v) => v.value.optionId === o.id)
        .map((v) => ({ id: v.value.id, value: v.value.value, position: v.value.position })),
    })),
    variants: variants.map((v) =>
      toVariant(
        v,
        links
          .filter((l) => l.variantId === v.id)
          .sort(
            (a, b) =>
              (optionById.get(a.optionId)?.position ?? 0) -
              (optionById.get(b.optionId)?.position ?? 0),
          )
          .map((l) => ({
            optionId: l.optionId,
            option: optionById.get(l.optionId)?.name ?? '',
            valueId: l.optionValueId,
            value: valueById.get(l.optionValueId)?.value ?? '',
          })),
      ),
    ),
    images: images.map(toImage),
    version: row.version,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Locks the product row for the rest of the transaction (so two edits of one product queue up),
 * checks `If-Match` against its version, and returns the row. 404 when it is not this store's.
 */
export async function lockProduct(
  tx: TenantTx,
  id: string,
  ifMatch: string | undefined,
): Promise<typeof product.$inferSelect> {
  const [row] = await tx.select().from(product).where(eq(product.id, id)).for('update');
  if (!row) throw notFound('Product');
  assertIfMatch(row.version, ifMatch);
  return row;
}

/** Raises the version (the ETag) and the update time after any change to the product's parts. */
export async function touchProduct(
  tx: TenantTx,
  id: string,
  set: Partial<typeof product.$inferInsert> = {},
): Promise<void> {
  await tx
    .update(product)
    .set({ ...set, version: sql`${product.version} + 1`, updatedAt: new Date() })
    .where(eq(product.id, id));
}

/** Constraint names a failed write is reported by, mapped to the 409 the client can act on. */
export const PRODUCT_CONSTRAINTS = {
  product_slug_key: SLUG_TAKEN('product'),
  product_variant_sku_key: conflict(
    'SKU_TAKEN',
    'SKU already in use',
    'Another variant already uses this SKU.',
  ),
};

/** The store's currency; every variant price must use it. */
export async function storeCurrency(tx: TenantTx): Promise<string> {
  const [settings] = await tx.select({ currency: tenantSettings.currency }).from(tenantSettings);
  if (!settings) throw conflict('STORE_NOT_CONFIGURED', 'The store has no settings yet');
  return settings.currency;
}

/** 422 when a price is not in the store's currency, with the path to the field. */
export function assertCurrency(currency: string, price: { currency: string }, path: string): void {
  if (price.currency !== currency) {
    throw unprocessable('CURRENCY_MISMATCH', 'Wrong currency', [
      { path: `${path}.currency`, code: 'currency_mismatch' },
    ]);
  }
}
