import { Inject, Injectable } from '@nestjs/common';
import { MAX_HEADER_CATEGORIES, type StoreLink } from '@storeforge/contracts';
import {
  productCategory,
  category,
  createTenantDb,
  product,
  productImage,
  productOption,
  productOptionValue,
  productVariant,
  variantOptionValue,
  type TenantDb,
  type TenantTx,
  catalogRevision,
} from '@storeforge/db';
import { and, asc, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { imageFileName, storeImagePath } from './image-store.js';
import { RevisionCache } from './revision-cache.js';
import type { SearchWords } from './search-match.js';
import { likeContains } from './keyset.js';
import {
  categoriesOfProduct,
  publishedCategories,
  publishedCollection,
  publishedCollectionSlugs,
  publishedCardDetails,
  publishedFacets,
  publishedHasMatch,
  publishedIds,
  publishedIndex,
  publishedListing,
  type FacetScope,
  publishedProduct,
  publishedProductSlugs,
  type IndexedProduct,
  type PublishedCategory,
  type ListingOptions,
  variantOptions,
} from './published.js';

/** What other modules may know about a variant: enough to name it, nothing about its price. */
export interface VariantInfo {
  variantId: string;
  productId: string;
  productTitle: string;
  /** Archived products are still reported (their history stays readable). */
  productStatus: 'draft' | 'published' | 'archived';
  sku: string | null;
  /** Option values joined as `M / Red`; null for the default variant of a simple product. */
  label: string | null;
  /** Position of the variant inside its product, part of the listing order. */
  position: number;
}

/** A variant of a published product, with what it costs now (minor units). */
export interface ProductPricingFacts {
  brand: string | null;
  categoryIds: string[];
}

export interface SellableVariant {
  variantId: string;
  productId: string;
  productTitle: string;
  productSlug: string;
  label: string | null;
  sku: string | null;
  priceAmount: number;
  compareAtAmount: number | null;
  currency: string;
}

/** Where a {@link CatalogService.listVariantInfos} page continues: after this variant. */
export interface VariantListPosition {
  productId: string;
  position: number;
  variantId: string;
}

/** A header label holds 60 characters (`StoreLink`); a category name may be up to 120. */
const MAX_LABEL = 60;

/** `name` cut to fit a header link, never through the middle of a surrogate pair. */
function linkLabel(name: string): string {
  if (name.length <= MAX_LABEL) return name;
  let label = '';
  for (const char of name) {
    if (label.length + char.length > MAX_LABEL - 1) break;
    label += char;
  }
  return `${label.trimEnd()}…`;
}

/**
 * Public facade of the catalog module: what other modules may ask of it. They never import its
 * tables or its other services (docs/architecture/modules.md).
 */
@Injectable()
export class CatalogService {
  private readonly tenantDb: TenantDb;
  private readonly reads = new RevisionCache(1000);

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  /**
   * The links of the storefront header: published top-level categories in their set order (then
   * by name), at most eight. `href` is the same-host category page, `/c/{slug}`.
   */
  async headerCategories(tenantId: string): Promise<StoreLink[]> {
    const rows = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ name: category.name, slug: category.slug })
        .from(category)
        .where(and(eq(category.published, true), isNull(category.parentId)))
        .orderBy(asc(category.position), asc(category.name), asc(category.id))
        .limit(MAX_HEADER_CATEGORIES),
    );
    return rows.map((r) => ({ label: linkLabel(r.name), href: `/c/${r.slug}` }));
  }

  /**
   * The pictures of published products, for the storefront: per product id, the images in
   * gallery order with their files as same-host paths (`/api/v1/store/media/...`) ready for a
   * `srcset`. Products that are not published have no entry.
   */
  async publishedImages(
    tenantId: string,
    productIds: readonly string[],
  ): Promise<Map<string, PublishedImage[]>> {
    const out = new Map<string, PublishedImage[]>();
    if (productIds.length === 0) return out;
    const rows = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ image: productImage })
        .from(productImage)
        .innerJoin(
          product,
          and(eq(product.tenantId, productImage.tenantId), eq(product.id, productImage.productId)),
        )
        .where(
          and(inArray(productImage.productId, [...productIds]), eq(product.status, 'published')),
        )
        .orderBy(asc(productImage.position), asc(productImage.id)),
    );
    for (const { image } of rows) {
      const list = out.get(image.productId) ?? [];
      list.push({
        altText: image.altText,
        width: image.width,
        height: image.height,
        files: image.variants.map((v) => ({
          width: v.width,
          height: v.height,
          format: v.format,
          url: storeImagePath(image.assetKey, imageFileName(v.width, v.format)),
        })),
      });
      out.set(image.productId, list);
    }
    return out;
  }

  // ---- published data for the storefront pages ----------------------------------------------

  publishedCollection(tenantId: string, slug: string) {
    return this.tenantDb.run({ tenantId }, (tx) => publishedCollection(tx, slug));
  }

  publishedCollectionSlugs(tenantId: string) {
    return this.tenantDb.run({ tenantId }, (tx) => publishedCollectionSlugs(tx));
  }

  publishedCategories(tenantId: string) {
    return this.tenantDb.run({ tenantId }, publishedCategories);
  }

  publishedListing(tenantId: string, opts: ListingOptions) {
    // Stock and reviews do not move the catalog revision.
    if (opts.variantIds || opts.productIds || opts.sort.field === 'rating') {
      return this.tenantDb.run({ tenantId }, (tx) => publishedListing(tx, opts));
    }
    const key = JSON.stringify({ ...opts, options: [...(opts.options ?? [])] });
    return this.cached(tenantId, `list:${key}`, (tx) => publishedListing(tx, opts));
  }

  /** Every matching product's id, newest first, for the recommended order. */
  publishedIds(tenantId: string, opts: Omit<ListingOptions, 'sort' | 'limit'>): Promise<string[]> {
    if (opts.variantIds) return this.tenantDb.run({ tenantId }, (tx) => publishedIds(tx, opts));
    const key = JSON.stringify({ ...opts, options: [...(opts.options ?? [])] });
    return this.cached(tenantId, `ids:${key}`, (tx) => publishedIds(tx, opts));
  }

  /**
   * The published catalog in brief, for the recommendations. The same object comes back until
   * the catalog changes, so a caller may keep what it works out from it.
   */
  publishedIndex(
    tenantId: string,
    max: number,
  ): Promise<{ products: IndexedProduct[]; categories: PublishedCategory[] }> {
    return this.cached(tenantId, `index:${max}`, async (tx) => ({
      products: await publishedIndex(tx, max),
      categories: await publishedCategories(tx),
    }));
  }

  /** Title and slug of products in any status, inside the caller's transaction. */
  async productNames(
    tx: TenantTx,
    productIds: readonly string[],
  ): Promise<Map<string, { title: string; slug: string }>> {
    if (productIds.length === 0) return new Map();
    const rows = await tx
      .select({ id: product.id, title: product.title, slug: product.slug })
      .from(product)
      .where(inArray(product.id, [...productIds]));
    return new Map(rows.map(({ id, ...names }) => [id, names]));
  }

  /** Id and status of the products with these slugs, inside the caller's transaction. */
  async productsBySlug(
    tx: TenantTx,
    slugs: readonly string[],
  ): Promise<Map<string, { id: string; status: 'draft' | 'published' | 'archived' }>> {
    if (slugs.length === 0) return new Map();
    const rows = await tx
      .select({ id: product.id, slug: product.slug, status: product.status })
      .from(product)
      .where(inArray(product.slug, [...slugs]));
    return new Map(rows.map(({ slug, ...rest }) => [slug, rest]));
  }

  /** The slug of each of these products that is published, inside the caller's transaction. */
  async publishedSlugs(tx: TenantTx, productIds: readonly string[]): Promise<Map<string, string>> {
    if (productIds.length === 0) return new Map();
    const rows = await tx
      .select({ id: product.id, slug: product.slug })
      .from(product)
      .where(and(inArray(product.id, [...productIds]), eq(product.status, 'published')));
    return new Map(rows.map((r) => [r.id, r.slug]));
  }

  /** `Name:Value` pairs of each variant, inside the caller's transaction. */
  variantOptions(tx: TenantTx, variantIds: readonly string[]): Promise<Map<string, string[]>> {
    return variantOptions(tx, variantIds);
  }

  publishedCardDetails(tenantId: string, productIds: readonly string[]) {
    return this.tenantDb.run({ tenantId }, (tx) => publishedCardDetails(tx, productIds));
  }

  /** Whether any published product matches the words. */
  publishedHasMatch(tenantId: string, words: SearchWords): Promise<boolean> {
    return this.cached(tenantId, `has:${JSON.stringify(words)}`, (tx) =>
      publishedHasMatch(tx, words),
    );
  }

  publishedFacets(tenantId: string, scope: FacetScope) {
    const key = `facets:${JSON.stringify(scope)}`;
    return this.cached(tenantId, key, (tx) => publishedFacets(tx, scope));
  }

  /**
   * `load`, or its earlier result while the store's catalog is unchanged. The revision is read
   * first, so a result is never older than the revision it is kept under.
   */
  private cached<T>(tenantId: string, key: string, load: (tx: TenantTx) => Promise<T>) {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const [row] = await tx.select({ revision: catalogRevision.revision }).from(catalogRevision);
      return this.reads.get(`${tenantId}:${key}`, row?.revision ?? 0, () => load(tx));
    });
  }

  /** A published product by slug with the ids of the categories it is in; else undefined. */
  publishedProduct(tenantId: string, slug: string) {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const found = await publishedProduct(tx, slug);
      if (!found) return undefined;
      const categories = await categoriesOfProduct(tx, found.id);
      return { ...found, categoryIds: categories.map((c) => c.id) };
    });
  }

  publishedProductSlugs(tenantId: string, limit: number) {
    return this.tenantDb.run({ tenantId }, (tx) => publishedProductSlugs(tx, limit));
  }

  /**
   * The named variants among `variantIds`. Ids that are not this store's (or do not exist) are
   * simply missing from the result, so callers treat a missing id as a 404.
   */
  async variantInfos(tenantId: string, variantIds: readonly string[]): Promise<VariantInfo[]> {
    if (variantIds.length === 0) return [];
    return this.tenantDb.run({ tenantId }, (tx) =>
      this.loadInfos(tx, inArray(productVariant.id, [...variantIds])),
    );
  }

  /**
   * Variants of products that are not archived, in a stable order (product creation, then the
   * variant's position), `limit` rows after `after`. `q` matches the product title or the SKU.
   */
  async listVariantInfos(
    tenantId: string,
    opts: {
      limit: number;
      after?: VariantListPosition | undefined;
      q?: string;
      productId?: string;
    },
  ): Promise<VariantInfo[]> {
    const { after } = opts;
    return this.tenantDb.run({ tenantId }, (tx) =>
      this.loadInfos(
        tx,
        and(
          ne(product.status, 'archived'),
          opts.productId ? eq(productVariant.productId, opts.productId) : undefined,
          opts.q
            ? or(
                ilike(product.title, likeContains(opts.q)),
                ilike(productVariant.sku, likeContains(opts.q)),
              )
            : undefined,
          after
            ? sql`(${productVariant.productId}, ${productVariant.position}, ${productVariant.id}) > (${after.productId}::uuid, ${after.position}, ${after.variantId}::uuid)`
            : undefined,
        ),
        opts.limit,
      ),
    );
  }

  private async loadInfos(
    tx: TenantTx,
    where: ReturnType<typeof and>,
    limit?: number,
  ): Promise<VariantInfo[]> {
    const query = tx
      .select({
        variantId: productVariant.id,
        productId: productVariant.productId,
        productTitle: product.title,
        productStatus: product.status,
        sku: productVariant.sku,
        position: productVariant.position,
      })
      .from(productVariant)
      .innerJoin(
        product,
        sql`${product.tenantId} = ${productVariant.tenantId} and ${product.id} = ${productVariant.productId}`,
      )
      .where(where)
      .orderBy(asc(productVariant.productId), asc(productVariant.position), asc(productVariant.id));
    const rows = await (limit === undefined ? query : query.limit(limit));
    if (rows.length === 0) return [];
    const values = await tx
      .select({
        variantId: variantOptionValue.variantId,
        optionPosition: productOption.position,
        optionId: productOption.id,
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
      .where(
        inArray(
          variantOptionValue.variantId,
          rows.map((r) => r.variantId),
        ),
      );
    return rows.map((r) => {
      const mine = values
        .filter((v) => v.variantId === r.variantId)
        .sort((a, b) => a.optionPosition - b.optionPosition || (a.optionId < b.optionId ? -1 : 1));
      return { ...r, label: mine.length > 0 ? mine.map((v) => v.value).join(' / ') : null };
    });
  }

  /**
   * Variants of published products, inside the caller's transaction: the named ones, or all of
   * them without `variantIds` (low stock).
   */
  publishedVariantInfos(tx: TenantTx, variantIds?: readonly string[]): Promise<VariantInfo[]> {
    if (variantIds?.length === 0) return Promise.resolve([]);
    return this.loadInfos(
      tx,
      and(
        eq(product.status, 'published'),
        variantIds ? inArray(productVariant.id, [...variantIds]) : undefined,
      ),
    );
  }

  /** These categories and all of their subcategories, inside the caller's transaction. */
  async withDescendants(tx: TenantTx, categoryIds: readonly string[]): Promise<string[]> {
    const all = await tx.select({ id: category.id, parentId: category.parentId }).from(category);
    const out = new Set(categoryIds);
    for (let grew = true; grew;) {
      grew = false;
      for (const c of all) {
        if (c.parentId && out.has(c.parentId) && !out.has(c.id)) {
          out.add(c.id);
          grew = true;
        }
      }
    }
    return [...out];
  }

  /** What offers target: each product's brand and categories, parent categories included. */
  async pricingFacts(
    tx: TenantTx,
    productIds: readonly string[],
  ): Promise<Map<string, ProductPricingFacts>> {
    const ids = [...new Set(productIds)];
    if (ids.length === 0) return new Map();
    const brands = await tx
      .select({ id: product.id, brand: product.brand })
      .from(product)
      .where(inArray(product.id, ids));
    const links = await tx
      .select({ productId: productCategory.productId, categoryId: productCategory.categoryId })
      .from(productCategory)
      .where(inArray(productCategory.productId, ids));
    const parents = new Map(
      (await tx.select({ id: category.id, parentId: category.parentId }).from(category)).map(
        (c) => [c.id, c.parentId],
      ),
    );
    return new Map(
      brands.map(({ id, brand }) => {
        const all = new Set<string>();
        for (const link of links.filter((l) => l.productId === id)) {
          let at: string | null | undefined = link.categoryId;
          while (at && !all.has(at)) {
            all.add(at);
            at = parents.get(at);
          }
        }
        return [id, { brand, categoryIds: [...all] }];
      }),
    );
  }

  /**
   * What can be bought now among `variantIds`, with its current price, inside the caller's
   * transaction (the cart and, later, checkout). Only variants of published products are
   * returned: a draft, archived, deleted or other store's id is simply missing.
   */
  async sellableVariants(
    tx: TenantTx,
    variantIds: readonly string[],
  ): Promise<Map<string, SellableVariant>> {
    if (variantIds.length === 0) return new Map();
    const where = and(inArray(productVariant.id, [...variantIds]), eq(product.status, 'published'));
    const infos = await this.loadInfos(tx, where);
    if (infos.length === 0) return new Map();
    const prices = await tx
      .select({
        variantId: productVariant.id,
        slug: product.slug,
        sku: productVariant.sku,
        priceAmount: productVariant.priceAmount,
        compareAtAmount: productVariant.compareAtAmount,
        currency: productVariant.currency,
      })
      .from(productVariant)
      .innerJoin(
        product,
        and(
          eq(product.tenantId, productVariant.tenantId),
          eq(product.id, productVariant.productId),
        ),
      )
      .where(where);
    const byId = new Map(prices.map((p) => [p.variantId, p]));
    const out = new Map<string, SellableVariant>();
    for (const info of infos) {
      const price = byId.get(info.variantId);
      if (!price) continue;
      out.set(info.variantId, {
        variantId: info.variantId,
        productId: info.productId,
        productTitle: info.productTitle,
        productSlug: price.slug,
        label: info.label,
        sku: price.sku,
        priceAmount: price.priceAmount,
        compareAtAmount: price.compareAtAmount,
        currency: price.currency,
      });
    }
    return out;
  }
}

/** A published product's picture as the storefront needs it. */
export interface PublishedImage {
  altText: string | null;
  width: number;
  height: number;
  files: { width: number; height: number; format: 'webp' | 'avif'; url: string }[];
}
