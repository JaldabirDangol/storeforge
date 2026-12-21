import { Inject, Injectable } from '@nestjs/common';
import {
  PRODUCT_SORT_FIELDS,
  type Page,
  type Product,
  type ProductCreate,
  type ProductListQuery,
  type ProductSummary,
  type ProductUpdate,
} from '@storeforge/contracts';
import {
  category,
  createTenantDb,
  product,
  productCategory,
  productOption,
  productOptionValue,
  productVariant,
  uuidv7,
  variantOptionValue,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, eq, exists, inArray, ilike, ne, sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec, type CursorCodec } from '../../platform/http/index.js';
import { audit } from './audit.js';
import { keyset, likeContains } from './keyset.js';
import {
  PRODUCT_CONSTRAINTS,
  assertCurrency,
  loadProduct,
  lockProduct,
  storeCurrency,
  touchProduct,
} from './product-store.js';
import { mapConstraintError, notFound, unprocessable } from './problems.js';
import { freeSlug, slugify } from './slug.js';

type ProductKey = readonly [string, string];
const cursors: Record<(typeof PRODUCT_SORT_FIELDS)[number], CursorCodec<ProductKey>> = {
  createdAt: cursorCodec('admin.products.createdAt', z.tuple([z.iso.datetime(), z.uuid()])),
  updatedAt: cursorCodec('admin.products.updatedAt', z.tuple([z.iso.datetime(), z.uuid()])),
  title: cursorCodec('admin.products.title', z.tuple([z.string().max(400), z.uuid()])),
};

@Injectable()
export class ProductsService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(ctx: TenantContextOf, query: ProductListQuery): Promise<Page<ProductSummary>> {
    const { field, direction } = query.sort;
    const codec = cursors[field];
    const after = codec.decode(query.cursor);
    const sortColumn = {
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
      title: product.title,
    }[field];
    const afterValue =
      after && field !== 'title' ? ([new Date(after[0]), after[1]] as const) : after;
    const { where, orderBy } = keyset(sortColumn, product.id, direction, afterValue);
    const { products, ranges } = await this.tenantDb.run(ctx, async (tx) => {
      const products = await tx
        .select()
        .from(product)
        .where(
          and(
            where,
            query.status ? eq(product.status, query.status) : ne(product.status, 'archived'),
            query.q ? ilike(product.title, likeContains(query.q)) : undefined,
            query.categoryId
              ? exists(
                  tx
                    .select({ one: sql`1` })
                    .from(productCategory)
                    .where(
                      and(
                        eq(productCategory.productId, product.id),
                        eq(productCategory.categoryId, query.categoryId),
                      ),
                    ),
                )
              : undefined,
          ),
        )
        .orderBy(...orderBy)
        .limit(query.limit + 1);
      const ids = products.map((p) => p.id);
      const ranges =
        ids.length === 0
          ? []
          : await tx
              .select({
                productId: productVariant.productId,
                count: sql<number>`count(*)::int`,
                min: sql<number>`min(${productVariant.priceAmount})::float8`,
                max: sql<number>`max(${productVariant.priceAmount})::float8`,
                currency: sql<string>`min(${productVariant.currency})`,
              })
              .from(productVariant)
              .where(inArray(productVariant.productId, ids))
              .groupBy(productVariant.productId);
      return { products, ranges };
    });
    const rangeOf = new Map(ranges.map((r) => [r.productId, r]));
    const summaries = products.map((p): ProductSummary => {
      const r = rangeOf.get(p.id);
      return {
        id: p.id,
        title: p.title,
        slug: p.slug,
        status: p.status,
        variantCount: r?.count ?? 0,
        priceFrom: r ? { amount: r.min, currency: r.currency } : null,
        priceTo: r ? { amount: r.max, currency: r.currency } : null,
        version: p.version,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      };
    });
    return buildPage(
      summaries,
      query.limit,
      (s): ProductKey => [field === 'title' ? s.title : s[field], s.id],
      codec,
    );
  }

  async get(ctx: TenantContextOf, id: string): Promise<Product> {
    const found = await this.tenantDb.run(ctx, (tx) => loadProduct(tx, id));
    if (!found) throw notFound('Product');
    return found;
  }

  /**
   * Creates the product, its options, variants and category links in one transaction: a failure
   * anywhere (a SKU already used, a category of another store) leaves nothing behind.
   */
  async create(ctx: TenantContextOf, input: ProductCreate): Promise<Product> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        const currency = await storeCurrency(tx);
        input.variants.forEach((v, i) => {
          assertCurrency(currency, v.price, `variants[${i}].price`);
        });
        await assertCategories(tx, input.categoryIds ?? []);
        const slug = input.slug ?? (await freeSlug(tx, 'product', slugify(input.title, 'product')));
        const productId = uuidv7();
        const now = new Date();
        await tx.insert(product).values({
          tenantId: ctx.tenantId,
          id: productId,
          title: input.title,
          slug,
          description: input.description ?? null,
          brand: input.brand ?? null,
          seoTitle: input.seoTitle ?? null,
          seoDescription: input.seoDescription ?? null,
          specifications: input.specifications ?? [],
          videoUrl: input.videoUrl ?? null,
          createdAt: now,
          updatedAt: now,
        });
        await linkCategories(tx, ctx.tenantId, productId, input.categoryIds ?? []);

        const options = (input.options ?? []).map((o, position) => ({
          id: uuidv7(),
          name: o.name,
          position,
          values: o.values.map((value, vp) => ({ id: uuidv7(), value, position: vp })),
        }));
        if (options.length > 0) {
          await tx.insert(productOption).values(
            options.map((o) => ({
              tenantId: ctx.tenantId,
              id: o.id,
              productId,
              name: o.name,
              position: o.position,
            })),
          );
          await tx.insert(productOptionValue).values(
            options.flatMap((o) =>
              o.values.map((v) => ({
                tenantId: ctx.tenantId,
                id: v.id,
                optionId: o.id,
                value: v.value,
                position: v.position,
              })),
            ),
          );
        }
        const variants = input.variants.map((v, position) => ({
          id: uuidv7(),
          input: v,
          position,
        }));
        await tx.insert(productVariant).values(
          variants.map(({ id, input: v, position }) => ({
            tenantId: ctx.tenantId,
            id,
            productId,
            sku: v.sku ?? null,
            priceAmount: v.price.amount,
            currency: v.price.currency,
            compareAtAmount: v.compareAtPrice?.amount ?? null,
            position,
            createdAt: now,
            updatedAt: now,
          })),
        );
        const links = variants.flatMap(({ id, input: v }) =>
          options.map((o) => ({
            tenantId: ctx.tenantId,
            productId,
            variantId: id,
            optionId: o.id,
            // The contract already checked that the value exists in the option.
            optionValueId: o.values.find((x) => x.value === v.optionValues?.[o.name])!.id,
          })),
        );
        if (links.length > 0) await tx.insert(variantOptionValue).values(links);
        await audit(tx, ctx, 'product.create', 'product', productId, { slug });
        return (await loadProduct(tx, productId))!;
      });
    } catch (err) {
      return mapConstraintError(err, PRODUCT_CONSTRAINTS);
    }
  }

  async update(
    ctx: TenantContextOf,
    id: string,
    input: ProductUpdate,
    ifMatch: string | undefined,
  ): Promise<Product> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        await lockProduct(tx, id, ifMatch);
        if (input.categoryIds) {
          await assertCategories(tx, input.categoryIds);
          await tx.delete(productCategory).where(eq(productCategory.productId, id));
          await linkCategories(tx, ctx.tenantId, id, input.categoryIds);
        }
        await touchProduct(tx, id, {
          ...(input.title !== undefined && { title: input.title }),
          ...(input.slug !== undefined && { slug: input.slug }),
          ...(input.description !== undefined && { description: input.description }),
          ...(input.brand !== undefined && { brand: input.brand }),
          ...(input.seoTitle !== undefined && { seoTitle: input.seoTitle }),
          ...(input.seoDescription !== undefined && { seoDescription: input.seoDescription }),
          ...(input.specifications !== undefined && { specifications: input.specifications }),
          ...(input.videoUrl !== undefined && { videoUrl: input.videoUrl }),
        });
        await audit(tx, ctx, 'product.update', 'product', id, { fields: Object.keys(input) });
        return (await loadProduct(tx, id))!;
      });
    } catch (err) {
      return mapConstraintError(err, PRODUCT_CONSTRAINTS);
    }
  }

  /** draft or archived -> published. Already published: nothing changes. */
  publish(ctx: TenantContextOf, id: string, ifMatch: string | undefined): Promise<Product> {
    return this.changeStatus(ctx, id, ifMatch, 'published');
  }

  /** published or archived -> draft. Already a draft: nothing changes. */
  unpublish(ctx: TenantContextOf, id: string, ifMatch: string | undefined): Promise<Product> {
    return this.changeStatus(ctx, id, ifMatch, 'draft');
  }

  /**
   * The soft delete: the product leaves lists and the storefront, keeps its slug and rows (orders
   * keep their snapshots, and a later task can restore it with unpublish). Repeating it is fine.
   */
  async archive(ctx: TenantContextOf, id: string, ifMatch: string | undefined): Promise<void> {
    await this.changeStatus(ctx, id, ifMatch, 'archived');
  }

  private changeStatus(
    ctx: TenantContextOf,
    id: string,
    ifMatch: string | undefined,
    status: 'draft' | 'published' | 'archived',
  ): Promise<Product> {
    return this.tenantDb.run(ctx, async (tx) => {
      const current = await lockProduct(tx, id, ifMatch);
      if (current.status !== status) {
        const now = new Date();
        await touchProduct(tx, id, {
          status,
          publishedAt: status === 'published' ? now : null,
          archivedAt: status === 'archived' ? now : null,
        });
        await audit(
          tx,
          ctx,
          { published: 'product.publish', draft: 'product.unpublish', archived: 'product.archive' }[
            status
          ],
          'product',
          id,
          { from: current.status },
        );
      }
      return (await loadProduct(tx, id))!;
    });
  }
}

/** 422 for every category id that is not a category of this store (another store's included). */
async function assertCategories(tx: TenantTx, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const unique = [...new Set(ids)];
  const found = await tx
    .select({ id: category.id })
    .from(category)
    .where(inArray(category.id, unique));
  const known = new Set(found.map((c) => c.id));
  const errors = ids.flatMap((id, i) =>
    known.has(id) ? [] : [{ path: `categoryIds[${i}]`, code: 'unknown_category' }],
  );
  if (errors.length > 0) throw unprocessable('UNKNOWN_CATEGORY', 'Unknown category', errors);
}

async function linkCategories(
  tx: TenantTx,
  tenantId: string,
  productId: string,
  ids: readonly string[],
): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  await tx
    .insert(productCategory)
    .values(unique.map((categoryId) => ({ tenantId, productId, categoryId })));
}
