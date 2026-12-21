/**
 * Queries over published catalog data for the storefront. Used only through
 * {@link CatalogService}. Every statement filters on `status = 'published'` (products) or
 * `published` (categories), and runs inside TenantDb, so RLS keeps it to one store.
 */
import {
  category,
  collection,
  collectionProduct,
  product,
  productCategory,
  productOption,
  productOptionValue,
  productReview,
  productVariant,
  variantOptionValue,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, inArray, ilike, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { likeContains } from './keyset.js';

export interface PublishedCategory {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  updatedAt: Date;
}

export interface PublishedVariant {
  id: string;
  price: { amount: number; currency: string };
  compareAtPrice: { amount: number; currency: string } | null;
  /** One value per option, in option order. */
  values: string[];
}

export interface PublishedProductSummary {
  id: string;
  slug: string;
  title: string;
  publishedAt: Date;
  priceMin: number;
  priceMax: number;
  /** The "was" amount of the cheapest variant. */
  compareAtMin: number | null;
  currency: string;
  variantIds: string[];
  /** The average shown stars, 0 without reviews; only set when sorting by it. */
  rating?: number | undefined;
}

export interface ListingOptions {
  /** Only products with a variant below its "was" price. */
  onSale?: boolean | undefined;
  /** Any of these brands. */
  brands?: readonly string[] | undefined;
  /** With `q`: words may also name one of these categories. */
  searchCategories?: readonly { id: string; name: string; parentId: string | null }[] | undefined;
  /** Only products in one of these categories. */
  categoryIds?: readonly string[] | undefined;
  /** Every word must appear in the title. */
  q?: string | undefined;
  excludeProductId?: string | undefined;
  /** Only these products. */
  productIds?: readonly string[] | undefined;
  minPrice?: number | undefined;
  maxPrice?: number | undefined;
  /** Option name to accepted values; a single variant must satisfy all of them. */
  options?: ReadonlyMap<string, readonly string[]> | undefined;
  /** Only products with a variant (matching `options`) among these: the in-stock filter. */
  variantIds?: readonly string[] | undefined;
  sort: { field: 'publishedAt' | 'price' | 'title' | 'rating'; direction: 'asc' | 'desc' };
  after?: readonly [string | number, string] | undefined;
  /** Rows to skip, for numbered pages. */
  offset?: number | undefined;
  limit: number;
  /** False when nothing shows the number of matches; `total` is then 0. */
  count?: boolean | undefined;
}

/** Published categories in their set order. */
export function publishedCategories(tx: TenantTx): Promise<PublishedCategory[]> {
  return tx
    .select({
      id: category.id,
      parentId: category.parentId,
      name: category.name,
      slug: category.slug,
      description: category.description,
      updatedAt: category.updatedAt,
    })
    .from(category)
    .where(eq(category.published, true))
    .orderBy(asc(category.position), asc(category.name), asc(category.id));
}

export async function publishedCollectionSlugs(tx: TenantTx) {
  return tx
    .select({ slug: collection.slug, updatedAt: collection.updatedAt })
    .from(collection)
    .where(eq(collection.published, true))
    .orderBy(asc(collection.slug));
}

/** A published collection by URL name, with its product ids in order (drafts included). */
export async function publishedCollection(tx: TenantTx, slug: string) {
  const [row] = await tx
    .select({
      id: collection.id,
      slug: collection.slug,
      name: collection.name,
      description: collection.description,
    })
    .from(collection)
    .where(and(eq(collection.slug, slug), eq(collection.published, true)));
  if (!row) return undefined;
  const members = await tx
    .select({ id: collectionProduct.productId })
    .from(collectionProduct)
    .where(eq(collectionProduct.collectionId, row.id))
    .orderBy(asc(collectionProduct.position));
  return { ...row, productIds: members.map((m) => m.id) };
}

/** The published categories a product is in. */
export function categoriesOfProduct(tx: TenantTx, productId: string) {
  return tx
    .select({ id: productCategory.categoryId })
    .from(productCategory)
    .where(eq(productCategory.productId, productId));
}

const inCategories = (ids: readonly string[]) =>
  sql`exists (select 1 from ${productCategory} where ${productCategory.tenantId} = ${product.tenantId}
    and ${productCategory.productId} = ${product.id}
    and ${productCategory.categoryId} = any(${sql.param([...ids])}::uuid[]))`;

function variantMatch(
  opts: Pick<ListingOptions, 'onSale' | 'variantIds' | 'options'>,
): SQL | undefined {
  const conditions: SQL[] = [];
  if (opts.onSale) conditions.push(sql`v.compare_at_amount > v.price_amount`);
  if (opts.variantIds) {
    conditions.push(sql`v.id = any(${sql.param([...opts.variantIds])}::uuid[])`);
  }
  for (const [name, values] of opts.options ?? []) {
    conditions.push(sql`exists (select 1 from ${variantOptionValue}
      join ${productOption} on ${productOption.tenantId} = ${variantOptionValue.tenantId}
        and ${productOption.id} = ${variantOptionValue.optionId}
      join ${productOptionValue} on ${productOptionValue.tenantId} = ${variantOptionValue.tenantId}
        and ${productOptionValue.id} = ${variantOptionValue.optionValueId}
      where ${variantOptionValue.tenantId} = v.tenant_id and ${variantOptionValue.variantId} = v.id
        and ${productOption.name} = ${name}
        and ${productOptionValue.value} = any(${sql.param([...values])}::text[]))`);
  }
  if (conditions.length === 0) return undefined;
  return sql`exists (select 1 from ${productVariant} v where v.tenant_id = ${product.tenantId}
    and v.product_id = ${product.id} and ${sql.join(conditions, sql` and `)})`;
}

/** A search word is in the title, or names a category the product is in (or its parent). */
function wordMatch(word: string, categories: NonNullable<ListingOptions['searchCategories']>) {
  // "smartphones" also finds the category "Smartphone".
  const stem = word.toLowerCase().replace(/(?<=...)s$/, '');
  const named = categories.filter((c) => c.name.toLowerCase().includes(stem)).map((c) => c.id);
  const inNamed = categories
    .filter((c) => named.includes(c.id) || (c.parentId !== null && named.includes(c.parentId)))
    .map((c) => c.id);
  const inTitle = or(
    ilike(product.title, likeContains(word)),
    ilike(product.brand, likeContains(word)),
  )!;
  return inNamed.length > 0 ? or(inTitle, inCategories(inNamed)) : inTitle;
}

/** The cheapest and dearest variant of every product, and which products `opts` lets through. */
function matching(tx: TenantTx, opts: Omit<ListingOptions, 'sort' | 'limit'>) {
  const prices = tx
    .select({
      productId: productVariant.productId,
      min: sql<number>`min(${productVariant.priceAmount})`.mapWith(Number).as('min_price'),
      max: sql<number>`max(${productVariant.priceAmount})`.mapWith(Number).as('max_price'),
    })
    .from(productVariant)
    .groupBy(productVariant.productId)
    .as('prices');
  const words = searchWords(opts.q);
  const where = and(
    eq(product.status, 'published'),
    opts.categoryIds ? inCategories(opts.categoryIds) : undefined,
    ...words.map((w) => wordMatch(w, opts.searchCategories ?? [])),
    opts.excludeProductId ? ne(product.id, opts.excludeProductId) : undefined,
    opts.productIds ? inArray(product.id, [...opts.productIds]) : undefined,
    opts.minPrice === undefined ? undefined : sql`${prices.min} >= ${opts.minPrice}::bigint`,
    opts.maxPrice === undefined ? undefined : sql`${prices.min} <= ${opts.maxPrice}::bigint`,
    opts.brands ? inArray(product.brand, [...opts.brands]) : undefined,
    variantMatch(opts),
  );
  // What the join to the prices also did: a product without a variant is not listed.
  const sellable = sql`exists (select 1 from ${productVariant} s where s.tenant_id = ${product.tenantId}
    and s.product_id = ${product.id})`;
  return { prices, where, sellable };
}

/** Every product `opts` lets through, newest first, for a caller that puts them in order. */
export async function publishedIds(
  tx: TenantTx,
  opts: Omit<ListingOptions, 'sort' | 'limit'>,
): Promise<string[]> {
  const { prices, where, sellable } = matching(tx, opts);
  const listed = tx.select({ id: product.id }).from(product);
  const rows = await (
    opts.minPrice !== undefined || opts.maxPrice !== undefined
      ? listed.innerJoin(prices, eq(prices.productId, product.id)).where(where)
      : listed.where(and(where, sellable))
  ).orderBy(desc(product.publishedAt), desc(product.id));
  return rows.map((r) => r.id);
}

export async function publishedListing(
  tx: TenantTx,
  opts: ListingOptions,
): Promise<{ total: number; items: PublishedProductSummary[] }> {
  const { prices, where, sellable } = matching(tx, opts);
  const { field, direction } = opts.sort;
  // Summing every variant of the store is the expensive part, so the prices are joined only
  // when they decide which products are shown. Otherwise they come from the page's variants.
  const byPrice = field === 'price' || opts.minPrice !== undefined || opts.maxPrice !== undefined;
  const stars = sql<number>`coalesce((select avg(r.rating) from ${productReview} r
    where r.tenant_id = ${product.tenantId} and r.product_id = ${product.id}
      and r.hidden_at is null), 0)::float8`;
  const column = {
    publishedAt: product.publishedAt,
    price: prices.min,
    title: product.title,
    rating: stars,
  }[field];
  const cast = {
    publishedAt: sql`timestamptz`,
    price: sql`bigint`,
    title: sql`text`,
    rating: sql`float8`,
  }[field];
  const order = direction === 'asc' ? asc : desc;
  const op = direction === 'asc' ? sql`>` : sql`<`;
  const after = opts.after
    ? sql`(${column}, ${product.id}) ${op} (${opts.after[0]}::${cast}, ${opts.after[1]}::uuid)`
    : undefined;

  const columns = {
    id: product.id,
    slug: product.slug,
    title: product.title,
    publishedAt: product.publishedAt,
    ...(field === 'rating' ? { rating: stars.mapWith(Number) } : {}),
  };
  const counted = tx.select({ n: sql<number>`count(*)::int` }).from(product);
  const listed = tx.select(columns).from(product);
  const [count] =
    opts.count === false
      ? []
      : await (byPrice
          ? counted.innerJoin(prices, eq(prices.productId, product.id)).where(where)
          : counted.where(and(where, sellable)));
  const rows = await (
    byPrice
      ? listed.innerJoin(prices, eq(prices.productId, product.id)).where(and(where, after))
      : listed.where(and(where, sellable, after))
  )
    .orderBy(order(column), order(product.id))
    .limit(opts.limit)
    .offset(opts.offset ?? 0);

  const variants =
    rows.length === 0
      ? []
      : await tx
          .select()
          .from(productVariant)
          .where(
            inArray(
              productVariant.productId,
              rows.map((r) => r.id),
            ),
          )
          .orderBy(asc(productVariant.priceAmount), asc(productVariant.position));
  return {
    total: count?.n ?? 0,
    items: rows.map((r) => {
      const own = variants.filter((v) => v.productId === r.id);
      return {
        ...r,
        priceMin: own[0]!.priceAmount,
        priceMax: own.at(-1)!.priceAmount,
        // Set for every published product (the publish endpoint writes it).
        publishedAt: r.publishedAt ?? new Date(0),
        compareAtMin: own[0]?.compareAtAmount ?? null,
        currency: own[0]!.currency,
        variantIds: own.map((v) => v.id),
      };
    }),
  };
}

/** Brand, categories and option values of the given products, for their cards. */
export async function publishedCardDetails(tx: TenantTx, productIds: readonly string[]) {
  const ids = [...productIds];
  const brands = await tx
    .select({
      id: product.id,
      brand: product.brand,
      summary: sql<string | null>`nullif(btrim(left(${product.description}, 120)), '')`,
    })
    .from(product)
    .where(inArray(product.id, ids));
  const categories = await tx
    .select({ productId: productCategory.productId, categoryId: productCategory.categoryId })
    .from(productCategory)
    .where(inArray(productCategory.productId, ids));
  const values = await tx
    .select({
      productId: productOption.productId,
      name: productOption.name,
      value: productOptionValue.value,
    })
    .from(productOptionValue)
    .innerJoin(
      productOption,
      and(
        eq(productOption.tenantId, productOptionValue.tenantId),
        eq(productOption.id, productOptionValue.optionId),
      ),
    )
    .where(inArray(productOption.productId, ids))
    .orderBy(asc(productOption.position), asc(productOptionValue.position));
  return new Map(
    brands.map(({ id, brand, summary }) => {
      const options = new Map<string, string[]>();
      for (const v of values.filter((v) => v.productId === id)) {
        options.set(v.name, [...(options.get(v.name) ?? []), v.value]);
      }
      return [
        id,
        {
          brand,
          summary,
          categoryIds: categories.filter((c) => c.productId === id).map((c) => c.categoryId),
          options: [...options].map(([name, list]) => ({ name, values: list })),
        },
      ];
    }),
  );
}

/** Which products are being filtered: a category's, or a search's. */
export type FacetScope = Pick<ListingOptions, 'categoryIds' | 'q' | 'searchCategories'>;

const searchWords = (q: string | undefined) => (q ?? '').split(/\s+/).filter(Boolean).slice(0, 8);

/** What these products can be filtered on: option values, brands and the price range. */
export async function publishedFacets(tx: TenantTx, within: FacetScope) {
  const scope = and(
    eq(product.status, 'published'),
    within.categoryIds ? inCategories(within.categoryIds) : undefined,
    ...searchWords(within.q).map((w) => wordMatch(w, within.searchCategories ?? [])),
  );
  const [range] = await tx
    .select({
      min: sql<number | null>`min(cheapest)::float8`,
      max: sql<number | null>`max(cheapest)::float8`,
      currency: sql<string | null>`min(currency)`,
    })
    .from(
      tx
        .select({
          cheapest: sql<number>`min(${productVariant.priceAmount})`.as('cheapest'),
          currency: sql<string>`min(${productVariant.currency})`.as('currency'),
        })
        .from(productVariant)
        .innerJoin(
          product,
          and(
            eq(product.tenantId, productVariant.tenantId),
            eq(product.id, productVariant.productId),
          ),
        )
        .where(scope)
        .groupBy(productVariant.productId)
        .as('per_product'),
    );
  const values = await tx
    .select({
      name: productOption.name,
      value: productOptionValue.value,
    })
    .from(productOptionValue)
    .innerJoin(
      productOption,
      and(
        eq(productOption.tenantId, productOptionValue.tenantId),
        eq(productOption.id, productOptionValue.optionId),
      ),
    )
    .innerJoin(
      product,
      and(eq(product.tenantId, productOption.tenantId), eq(product.id, productOption.productId)),
    )
    .where(scope)
    .groupBy(productOption.name, productOptionValue.value)
    .orderBy(
      asc(productOption.name),
      sql`min(${productOptionValue.position})`,
      asc(productOptionValue.value),
    )
    .limit(200);
  const brands = await tx
    .selectDistinct({ brand: product.brand })
    .from(product)
    .where(and(scope, isNotNull(product.brand)))
    .orderBy(asc(product.brand))
    .limit(100);
  const [sale] = await tx
    .select({ id: product.id })
    .from(product)
    .innerJoin(
      productVariant,
      and(eq(productVariant.tenantId, product.tenantId), eq(productVariant.productId, product.id)),
    )
    .where(and(scope, sql`${productVariant.compareAtAmount} > ${productVariant.priceAmount}`))
    .limit(1);
  // Which categories each product is in, for the count beside each one.
  const memberships = await tx
    .select({ categoryId: productCategory.categoryId, productId: productCategory.productId })
    .from(productCategory)
    .innerJoin(
      product,
      and(
        eq(product.tenantId, productCategory.tenantId),
        eq(product.id, productCategory.productId),
      ),
    )
    .where(
      and(
        scope,
        within.categoryIds
          ? inArray(productCategory.categoryId, [...within.categoryIds])
          : undefined,
      ),
    );
  const options = new Map<string, string[]>();
  for (const { name, value } of values) {
    options.set(name, [...(options.get(name) ?? []), value]);
  }
  return {
    onSale: sale !== undefined,
    memberships,
    brands: brands.map((b) => b.brand!),
    options: [...options].map(([name, list]) => ({ name, values: list })),
    price:
      range && range.min !== null && range.max !== null && range.currency !== null
        ? { min: range.min, max: range.max, currency: range.currency }
        : null,
  };
}

/** One published product with its options and variants, or undefined. */
export async function publishedProduct(tx: TenantTx, slug: string) {
  const [row] = await tx
    .select({
      id: product.id,
      slug: product.slug,
      title: product.title,
      description: product.description,
      seoTitle: product.seoTitle,
      seoDescription: product.seoDescription,
      brand: product.brand,
      specifications: product.specifications,
      videoUrl: product.videoUrl,
    })
    .from(product)
    .where(and(eq(product.slug, slug), eq(product.status, 'published')));
  if (!row) return undefined;
  const options = await tx
    .select()
    .from(productOption)
    .where(eq(productOption.productId, row.id))
    .orderBy(asc(productOption.position), asc(productOption.id));
  const variants = await tx
    .select()
    .from(productVariant)
    .where(eq(productVariant.productId, row.id))
    .orderBy(asc(productVariant.position), asc(productVariant.id));
  const links = await tx
    .select({
      variantId: variantOptionValue.variantId,
      optionId: variantOptionValue.optionId,
      value: productOptionValue.value,
      position: productOptionValue.position,
    })
    .from(variantOptionValue)
    .innerJoin(
      productOptionValue,
      and(
        eq(productOptionValue.tenantId, variantOptionValue.tenantId),
        eq(productOptionValue.id, variantOptionValue.optionValueId),
      ),
    )
    .where(eq(variantOptionValue.productId, row.id))
    .orderBy(asc(productOptionValue.position), asc(productOptionValue.id));
  return {
    ...row,
    // Only values a variant actually has are offered.
    options: options.map((o) => ({
      name: o.name,
      values: [...new Set(links.filter((l) => l.optionId === o.id).map((l) => l.value))],
    })),
    variants: variants.map((v): PublishedVariant => ({
      id: v.id,
      price: { amount: v.priceAmount, currency: v.currency },
      compareAtPrice:
        v.compareAtAmount === null ? null : { amount: v.compareAtAmount, currency: v.currency },
      values: options.map(
        (o) => links.find((l) => l.variantId === v.id && l.optionId === o.id)?.value ?? '',
      ),
    })),
  };
}

/** One published product in {@link publishedIndex}. */
export interface IndexedProduct {
  id: string;
  slug: string;
  title: string;
  brand: string | null;
  publishedAt: Date;
  /** The cheapest variant. */
  price: number;
  variantIds: string[];
  categoryIds: string[];
  /** `Name:Value` of every option value. */
  options: string[];
}

/** What tells products apart, for all of the newest `max` published ones at once. */
export async function publishedIndex(tx: TenantTx, max: number): Promise<IndexedProduct[]> {
  const { rows } = await tx.execute<{
    id: string;
    slug: string;
    title: string;
    brand: string | null;
    published_at: Date | string | null;
    price: string;
    variant_ids: string[];
    category_ids: string[] | null;
    options: string[] | null;
  }>(sql`
    with listed as materialized (
      select ${product.tenantId}, ${product.id}, ${product.slug}, ${product.title},
             ${product.brand}, ${product.publishedAt}
        from ${product} where ${product.status} = 'published'
       order by ${product.publishedAt} desc, ${product.id} desc limit ${max}
    ), variants as (
      select product_id, min(price_amount)::text as price, array_agg(id::text) as ids
        from ${productVariant} group by product_id
    ), categories as (
      select product_id, array_agg(category_id::text) as ids
        from ${productCategory} group by product_id
    ), choices as (
      select o.product_id, array_agg(o.name || ':' || v.value) as names
        from ${productOption} o
        join ${productOptionValue} v on v.tenant_id = o.tenant_id and v.option_id = o.id
       group by o.product_id
    )
    select l.id, l.slug, l.title, l.brand, l.published_at, v.price, v.ids as variant_ids,
           c.ids as category_ids, o.names as options
      from listed l
      join variants v on v.product_id = l.id
      left join categories c on c.product_id = l.id
      left join choices o on o.product_id = l.id
     order by l.published_at desc, l.id desc`);
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    brand: r.brand,
    publishedAt: new Date(r.published_at ?? 0),
    price: Number(r.price),
    variantIds: r.variant_ids,
    categoryIds: r.category_ids ?? [],
    options: r.options ?? [],
  }));
}

/** The `Name:Value` pairs that make up each variant. */
export async function variantOptions(
  tx: TenantTx,
  variantIds: readonly string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (variantIds.length === 0) return out;
  const rows = await tx
    .select({
      variantId: variantOptionValue.variantId,
      name: productOption.name,
      value: productOptionValue.value,
    })
    .from(variantOptionValue)
    .innerJoin(
      productOption,
      and(
        eq(productOption.tenantId, variantOptionValue.tenantId),
        eq(productOption.id, variantOptionValue.optionId),
      ),
    )
    .innerJoin(
      productOptionValue,
      and(
        eq(productOptionValue.tenantId, variantOptionValue.tenantId),
        eq(productOptionValue.id, variantOptionValue.optionValueId),
      ),
    )
    .where(inArray(variantOptionValue.variantId, [...variantIds]));
  for (const { variantId, name, value } of rows) {
    out.set(variantId, [...(out.get(variantId) ?? []), `${name}:${value}`]);
  }
  return out;
}

/** Slugs of every published product, newest change first, for the sitemap. */
export function publishedProductSlugs(tx: TenantTx, limit: number) {
  return tx
    .select({ slug: product.slug, updatedAt: product.updatedAt })
    .from(product)
    .where(eq(product.status, 'published'))
    .orderBy(desc(product.updatedAt), asc(product.id))
    .limit(limit);
}
