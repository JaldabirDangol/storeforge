import { Injectable } from '@nestjs/common';
import type { Price, Product, ProductCreate } from '@storeforge/contracts';
import {
  category,
  product,
  productCategory,
  productOption,
  productOptionValue,
  productVariant,
  variantOptionValue,
  type ProductStatus,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { audit } from './audit.js';
import { PRODUCT_CONSTRAINTS, loadProduct, storeCurrency, touchProduct } from './product-store.js';
import { insertProduct } from './products.service.js';
import { conflict, mapConstraintError, notFound, unprocessable } from './problems.js';

/** New values of one variant; a field left out stays as it is, `null` clears it. */
export interface VariantChange {
  variantId: string;
  sku?: string | null | undefined;
  /** Minor units of the store's currency. */
  price?: number | undefined;
  compareAtPrice?: number | null | undefined;
  costPrice?: number | null | undefined;
}

export interface ProductChange {
  title?: string | undefined;
  description?: string | null | undefined;
  brand?: string | null | undefined;
  categoryIds?: string[] | undefined;
}

export interface VariantPrices {
  price: Price;
  compareAtPrice: Price | null;
  costPrice: Price | null;
}

export interface ExportedVariant {
  productId: string;
  variantId: string;
  slug: string;
  title: string;
  description: string | null;
  brand: string | null;
  status: ProductStatus;
  categories: string[];
  /** Option name and value, in the product's option order. */
  options: { name: string; value: string }[];
  sku: string | null;
  priceAmount: number;
  compareAtAmount: number | null;
  costAmount: number | null;
  currency: string;
}

/**
 * The catalog's facade for work on many records (CSV import and export, bulk prices). Everything
 * takes the caller's open tenant transaction, so a whole import commits or rolls back together.
 */
@Injectable()
export class CatalogBulk {
  currency(tx: TenantTx): Promise<string> {
    return storeCurrency(tx);
  }

  async productBySlug(tx: TenantTx, slug: string): Promise<Product | undefined> {
    const [row] = await tx.select({ id: product.id }).from(product).where(eq(product.slug, slug));
    return row ? loadProduct(tx, row.id) : undefined;
  }

  async categoryIds(tx: TenantTx): Promise<Map<string, string>> {
    const rows = await tx.select({ id: category.id, slug: category.slug }).from(category);
    return new Map(rows.map((r) => [r.slug, r.id]));
  }

  async create(tx: TenantTx, ctx: TenantContextOf, input: ProductCreate): Promise<Product> {
    try {
      return await insertProduct(tx, ctx, input);
    } catch (err) {
      return mapConstraintError(err, PRODUCT_CONSTRAINTS);
    }
  }

  async updateProduct(
    tx: TenantTx,
    ctx: TenantContextOf,
    productId: string,
    change: ProductChange,
  ): Promise<void> {
    const { categoryIds, ...fields } = change;
    const set = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    if (categoryIds) {
      await tx.delete(productCategory).where(eq(productCategory.productId, productId));
      if (categoryIds.length > 0) {
        await tx.insert(productCategory).values(
          [...new Set(categoryIds)].map((categoryId) => ({
            tenantId: ctx.tenantId,
            productId,
            categoryId,
          })),
        );
      }
    }
    await touchProduct(tx, productId, set);
    await audit(tx, ctx, 'product.update', 'product', productId, { fields: Object.keys(change) });
  }

  /**
   * Changes prices and SKUs of many variants: locks their products, checks every compare-at price
   * against its price, raises each product's version and writes one audit row per product.
   * 404 for a variant that is not this store's.
   */
  async updateVariants(
    tx: TenantTx,
    ctx: TenantContextOf,
    changes: readonly VariantChange[],
  ): Promise<void> {
    if (changes.length === 0) return;
    const ids = changes.map((c) => c.variantId);
    const owners = await tx
      .select({ productId: productVariant.productId })
      .from(productVariant)
      .where(inArray(productVariant.id, ids));
    const productIds = [...new Set(owners.map((o) => o.productId))];
    // Locked in id order, so two bulk changes cannot deadlock.
    if (productIds.length > 0) {
      await tx
        .select({ id: product.id })
        .from(product)
        .where(inArray(product.id, productIds))
        .orderBy(asc(product.id))
        .for('update');
    }
    const rows = await tx.select().from(productVariant).where(inArray(productVariant.id, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const changed = new Map<string, string[]>();
    for (const [index, change] of changes.entries()) {
      const row = byId.get(change.variantId);
      if (!row) throw notFound('Variant');
      const price = change.price ?? row.priceAmount;
      const compareAt =
        change.compareAtPrice === undefined ? row.compareAtAmount : change.compareAtPrice;
      if (compareAt !== null && compareAt <= price) {
        throw unprocessable('INVALID_COMPARE_AT_PRICE', 'Invalid compare-at price', [
          { path: `items[${index}].compareAtPrice.amount`, code: 'must_exceed_price' },
        ]);
      }
      try {
        await tx
          .update(productVariant)
          .set({
            ...(change.sku !== undefined && { sku: change.sku }),
            priceAmount: price,
            compareAtAmount: compareAt,
            ...(change.costPrice !== undefined && { costAmount: change.costPrice }),
            updatedAt: new Date(),
          })
          .where(eq(productVariant.id, row.id));
      } catch (err) {
        mapConstraintError(err, PRODUCT_CONSTRAINTS);
      }
      const before = {
        variantId: row.id,
        price: row.priceAmount,
        compareAtPrice: row.compareAtAmount,
        costPrice: row.costAmount,
      };
      await audit(tx, ctx, 'variant.bulk_update', 'product', row.productId, {
        variantId: row.id,
        before,
        after: {
          price,
          compareAtPrice: compareAt,
          costPrice: change.costPrice === undefined ? row.costAmount : change.costPrice,
        },
      });
      changed.set(row.productId, [...(changed.get(row.productId) ?? []), row.id]);
    }
    for (const productId of changed.keys()) await touchProduct(tx, productId);
  }

  /** Current prices of the named variants; ids that are not this store's are missing. */
  async prices(tx: TenantTx, variantIds: readonly string[]): Promise<Map<string, VariantPrices>> {
    if (variantIds.length === 0) return new Map();
    const rows = await tx
      .select()
      .from(productVariant)
      .where(inArray(productVariant.id, [...variantIds]));
    return new Map(
      rows.map((r) => {
        const money = (amount: number) => ({ amount, currency: r.currency });
        return [
          r.id,
          {
            price: money(r.priceAmount),
            compareAtPrice: r.compareAtAmount === null ? null : money(r.compareAtAmount),
            costPrice: r.costAmount === null ? null : money(r.costAmount),
          },
        ];
      }),
    );
  }

  /** Every variant of every product that is not archived, products oldest first. */
  async exportVariants(tx: TenantTx, max: number): Promise<ExportedVariant[]> {
    const rows = await tx
      .select({ p: product, v: productVariant })
      .from(productVariant)
      .innerJoin(
        product,
        and(
          eq(product.tenantId, productVariant.tenantId),
          eq(product.id, productVariant.productId),
        ),
      )
      .where(ne(product.status, 'archived'))
      .orderBy(
        asc(product.createdAt),
        asc(product.id),
        asc(productVariant.position),
        asc(productVariant.id),
      )
      .limit(max + 1);
    if (rows.length > max) {
      throw conflict('EXPORT_TOO_LARGE', 'Too many variants to export', `At most ${max}.`);
    }
    const values = await tx
      .select({
        variantId: variantOptionValue.variantId,
        name: productOption.name,
        value: productOptionValue.value,
      })
      .from(variantOptionValue)
      .innerJoin(
        productOption,
        sql`${productOption.tenantId} = ${variantOptionValue.tenantId} and ${productOption.id} = ${variantOptionValue.optionId}`,
      )
      .innerJoin(
        productOptionValue,
        sql`${productOptionValue.tenantId} = ${variantOptionValue.tenantId} and ${productOptionValue.id} = ${variantOptionValue.optionValueId}`,
      )
      .orderBy(asc(productOption.position), asc(productOption.id));
    const options = new Map<string, { name: string; value: string }[]>();
    for (const { variantId, name, value } of values) {
      options.set(variantId, [...(options.get(variantId) ?? []), { name, value }]);
    }
    const links = await tx
      .select({ productId: productCategory.productId, slug: category.slug })
      .from(productCategory)
      .innerJoin(
        category,
        and(
          eq(category.tenantId, productCategory.tenantId),
          eq(category.id, productCategory.categoryId),
        ),
      )
      .orderBy(asc(category.slug));
    const categories = new Map<string, string[]>();
    for (const { productId, slug } of links) {
      categories.set(productId, [...(categories.get(productId) ?? []), slug]);
    }
    return rows.map(({ p, v }) => ({
      productId: p.id,
      variantId: v.id,
      slug: p.slug,
      title: p.title,
      description: p.description,
      brand: p.brand,
      status: p.status,
      categories: categories.get(p.id) ?? [],
      options: options.get(v.id) ?? [],
      sku: v.sku,
      priceAmount: v.priceAmount,
      compareAtAmount: v.compareAtAmount,
      costAmount: v.costAmount,
      currency: v.currency,
    }));
  }
}
