import { Inject, Injectable } from '@nestjs/common';
import {
  LOW_STOCK_THRESHOLD,
  STORE_HOME_LIMIT,
  STORE_RELATED_LIMIT,
  StoreCategoryPage,
  StoreHome,
  StoreProduct,
  StoreSearchPage,
  StoreSitemap,
  type PageInfo,
  type StoreCategoryQuery,
  type StoreImage,
  type StoreListingCard,
  type StoreProductCard,
  type StoreSearchQuery,
} from '@storeforge/contracts';
import { createTenantDb, type TenantDb } from '@storeforge/db';
import type pg from 'pg';
import { z } from 'zod';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException, buildPage, cursorCodec } from '../../platform/http/index.js';
import {
  CatalogService,
  type PublishedCategory,
  type PublishedImage,
  type PublishedProductSummary,
} from '../catalog/index.js';
import { InventoryService } from '../inventory/index.js';
import { ReviewsService } from '../reviews/index.js';
import { SettingsService } from '../settings/index.js';
import { parseShopperQuery } from './search-query.js';

/** One sitemap file may hold 50,000 URLs (sitemaps.org). */
const SITEMAP_LIMIT = 45_000;

type SortField = StoreSearchQuery['sort']['field'];
const KEYS = {
  publishedAt: z.tuple([z.iso.datetime(), z.uuid()]),
  price: z.tuple([z.number().int(), z.uuid()]),
  title: z.tuple([z.string().max(400), z.uuid()]),
  rating: z.tuple([z.number().min(0).max(5), z.uuid()]),
};

const codecFor = (sort: StoreSearchQuery['sort']) =>
  cursorCodec<z.ZodType<readonly [string | number, string]>>(
    `store.products.${sort.field}.${sort.direction}`,
    KEYS[sort.field],
  );

const keyOf = (
  field: SortField,
  p: PublishedProductSummary,
): readonly [string | number, string] => [
  {
    publishedAt: p.publishedAt.toISOString(),
    price: p.priceMin,
    title: p.title,
    rating: p.rating ?? 0,
  }[field],
  p.id,
];

const notFound = () => new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });

const ref = (c: PublishedCategory) => ({ slug: c.slug, name: c.name });

function toStoreImage(image: PublishedImage): StoreImage {
  return {
    alt: image.altText,
    width: image.width,
    height: image.height,
    files: image.files.map((f) => ({ width: f.width, format: f.format, url: f.url })),
  };
}

/**
 * The public pages of one store. Reads the catalog, images, stock and delivery zones only
 * through their modules' facades, and parses every response with its contract, so nothing
 * undeclared leaves.
 */
@Injectable()
export class StorePagesService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
    private readonly settings: SettingsService,
    private readonly reviews: ReviewsService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  async home(tenantId: string): Promise<StoreHome> {
    const categories = await this.catalog.publishedCategories(tenantId);
    const top = categories.filter((c) => c.parentId === null);
    const newest = { field: 'publishedAt', direction: 'desc' } as const;
    const latest = await this.catalog.publishedListing(tenantId, {
      sort: newest,
      limit: STORE_HOME_LIMIT,
      count: false,
    });
    // One newest product per category gives the category its picture; few categories, so fine.
    const perCategory = await Promise.all(
      top.slice(0, 8).map(async (c) => ({
        category: c,
        items: (
          await this.catalog.publishedListing(tenantId, {
            categoryIds: withChildren(categories, c),
            sort: newest,
            limit: STORE_RELATED_LIMIT,
            count: false,
          })
        ).items,
      })),
    );
    const images = await this.catalog.publishedImages(
      tenantId,
      perCategory.flatMap((c) => (c.items[0] ? [c.items[0].id] : [])),
    );
    const featured = perCategory.find((c) => c.items.length > 0);
    return StoreHome.parse({
      categories: perCategory.map(({ category, items }) => {
        const image = items[0] && images.get(items[0].id)?.[0];
        return { ...ref(category), image: image ? toStoreImage(image) : null };
      }),
      latest: await this.homeCards(tenantId, latest.items, categories),
      featured: featured
        ? {
            category: ref(featured.category),
            products: await this.homeCards(tenantId, featured.items, categories),
          }
        : null,
    });
  }

  private async homeCards(
    tenantId: string,
    items: readonly PublishedProductSummary[],
    categories: readonly PublishedCategory[],
  ) {
    const data = await this.cards(tenantId, items);
    return this.listingCards(tenantId, { data, items }, undefined, categories);
  }

  async category(
    tenantId: string,
    slug: string,
    query: StoreCategoryQuery,
  ): Promise<StoreCategoryPage> {
    const categories = await this.catalog.publishedCategories(tenantId);
    const current = categories.find((c) => c.slug === slug);
    if (!current) throw notFound();
    const categoryIds = withChildren(categories, current);
    const parent = categories.find((c) => c.id === current.parentId);

    const offset = query.page && !query.cursor ? (query.page - 1) * query.limit : undefined;
    const children = categories.filter((c) => c.parentId === current.id);
    const chosen = children.filter((c) => query.category?.includes(c.slug));
    const listing = await this.page(tenantId, query, {
      offset,
      categoryIds:
        chosen.length > 0 ? chosen.flatMap((c) => withChildren(categories, c)) : categoryIds,
      ...(await this.filtersOf(tenantId, query)),
    });
    const facets = await this.catalog.publishedFacets(tenantId, { categoryIds });
    return StoreCategoryPage.parse({
      category: {
        ...ref(current),
        description: current.description,
        parent: parent ? ref(parent) : null,
        children: children.map(ref),
      },
      total: listing.total,
      facets: storeFacets(facets, children, categories),
      data: await this.listingCards(tenantId, listing, current, categories),
      page: listing.page,
    });
  }

  async search(tenantId: string, query: StoreSearchQuery): Promise<StoreSearchPage> {
    let listing: Awaited<ReturnType<StorePagesService['page']>> = {
      total: 0,
      data: [],
      items: [],
      page: { nextCursor: null, hasMore: false },
    };
    let facets: StoreSearchPage['facets'] = {
      categories: [],
      onSale: false,
      brands: [],
      options: [],
      price: null,
    };
    if (query.q) {
      const categories = await this.catalog.publishedCategories(tenantId);
      const top = categories.filter((c) => c.parentId === null);
      const chosen = categories.filter((c) => query.category?.includes(c.slug));
      const typed = parseShopperQuery(query.q);
      const match = { q: typed.text, searchCategories: categories };
      const filters = await this.filtersOf(tenantId, query);
      listing = await this.page(tenantId, query, {
        ...match,
        ...filters,
        offset: query.page && !query.cursor ? (query.page - 1) * query.limit : undefined,
        categoryIds:
          chosen.length > 0 ? chosen.flatMap((c) => withChildren(categories, c)) : undefined,
        // A price filter wins over a price written in the search.
        minPrice: query.minPrice ?? typed.minPrice,
        maxPrice: query.maxPrice ?? typed.maxPrice,
      });
      facets = storeFacets(await this.catalog.publishedFacets(tenantId, match), top, categories);
    }
    return StoreSearchPage.parse({
      q: query.q,
      ...listing,
      facets,
      data: await this.listingCards(tenantId, listing, undefined, []),
    });
  }

  async product(tenantId: string, slug: string): Promise<StoreProduct> {
    const found = await this.catalog.publishedProduct(tenantId, slug);
    if (!found) throw notFound();
    const categories = await this.catalog.publishedCategories(tenantId);
    const own = categories.filter((c) => found.categoryIds.includes(c.id));
    const main = own[0];
    const parent = main && categories.find((c) => c.id === main.parentId);

    const stock = await this.stockOf(
      tenantId,
      found.variants.map((v) => v.id),
    );
    const related =
      own.length > 0
        ? await this.relatedInStock(
            tenantId,
            own.map((c) => c.id),
            found.id,
          )
        : [];
    const images = await this.catalog.publishedImages(tenantId, [found.id]);
    return StoreProduct.parse({
      slug: found.slug,
      title: found.title,
      description: found.description,
      seoTitle: found.seoTitle,
      seoDescription: found.seoDescription,
      images: (images.get(found.id) ?? []).map(toStoreImage),
      options: found.options,
      variants: found.variants.map((v) => {
        const units = stock.get(v.id) ?? 0;
        return {
          ...v,
          inStock: units > 0,
          left: units > 0 && units <= LOW_STOCK_THRESHOLD ? units : null,
        };
      }),
      category: main ? { ...ref(main), parent: parent ? ref(parent) : null } : null,
      related: await this.listingCards(
        tenantId,
        { data: await this.cards(tenantId, related), items: related },
        main,
        categories,
      ),
      delivery: await this.settings.publicDelivery(tenantId),
      reviews: await this.reviews.forProduct(tenantId, found.id),
    });
  }

  /**
   * The newest other products of these categories that have stock. The first few newest nearly
   * always include enough of them; only when they do not is every stocked variant of the store
   * loaded to filter in the query.
   */
  private async relatedInStock(
    tenantId: string,
    categoryIds: string[],
    excludeProductId: string,
  ): Promise<PublishedProductSummary[]> {
    const query = {
      categoryIds,
      excludeProductId,
      sort: { field: 'publishedAt', direction: 'desc' },
      count: false,
    } as const;
    const { items: newest } = await this.catalog.publishedListing(tenantId, {
      ...query,
      limit: STORE_RELATED_LIMIT * 3,
    });
    const stock = await this.stockOf(
      tenantId,
      newest.flatMap((p) => p.variantIds),
    );
    const stocked = newest.filter((p) => p.variantIds.some((id) => (stock.get(id) ?? 0) > 0));
    if (stocked.length >= STORE_RELATED_LIMIT || newest.length < STORE_RELATED_LIMIT * 3) {
      return stocked.slice(0, STORE_RELATED_LIMIT);
    }
    const all = await this.catalog.publishedListing(tenantId, {
      ...query,
      variantIds: await this.stockedIds(tenantId),
      limit: STORE_RELATED_LIMIT,
    });
    return all.items;
  }

  async sitemap(tenantId: string): Promise<StoreSitemap> {
    const categories = await this.catalog.publishedCategories(tenantId);
    const products = await this.catalog.publishedProductSlugs(tenantId, SITEMAP_LIMIT);
    const entry = (e: { slug: string; updatedAt: Date }) => ({
      slug: e.slug,
      updatedAt: e.updatedAt.toISOString(),
    });
    return StoreSitemap.parse({
      categories: categories.map(entry),
      products: products.map(entry),
    });
  }

  /** The filters a category page and a search share, ready for the catalog. */
  private async filtersOf(tenantId: string, query: StoreCategoryQuery | StoreSearchQuery) {
    const options = new Map<string, string[]>();
    for (const entry of query.option ?? []) {
      const at = entry.indexOf(':');
      const name = entry.slice(0, at);
      options.set(name, [...(options.get(name) ?? []), entry.slice(at + 1)]);
    }
    return {
      onSale: query.onSale,
      minPrice: query.minPrice,
      maxPrice: query.maxPrice,
      brands: query.brand,
      options,
      variantIds: query.inStock ? await this.stockedIds(tenantId) : undefined,
    };
  }

  private async page(
    tenantId: string,
    query: StoreSearchQuery | StoreCategoryQuery,
    filter: Omit<Parameters<CatalogService['publishedListing']>[1], 'sort' | 'after' | 'limit'>,
  ): Promise<{
    total: number;
    data: StoreProductCard[];
    items: PublishedProductSummary[];
    page: PageInfo;
  }> {
    const codec = codecFor(query.sort);
    const { total, items } = await this.catalog.publishedListing(tenantId, {
      ...filter,
      sort: query.sort,
      after: codec.decode(query.cursor),
      limit: query.limit + 1,
    });
    const built = buildPage(items, query.limit, (p) => keyOf(query.sort.field, p), codec);
    return {
      total,
      data: await this.cards(tenantId, built.data),
      items: built.data,
      page: built.page,
    };
  }

  private async listingCards(
    tenantId: string,
    listing: { data: StoreProductCard[]; items: readonly PublishedProductSummary[] },
    current: PublishedCategory | undefined,
    categories: readonly PublishedCategory[],
  ): Promise<StoreListingCard[]> {
    const details = await this.catalog.publishedCardDetails(
      tenantId,
      listing.items.map((p) => p.id),
    );
    const ratings = await this.reviews.summaries(
      tenantId,
      listing.items.map((p) => p.id),
    );
    return listing.data.map((card, i) => {
      const item = listing.items[i]!;
      const own = details.get(item.id);
      const mine = categories.filter(
        (c) => c.id !== current?.id && own?.categoryIds.includes(c.id),
      );
      const sub = mine.find((c) => c.parentId !== null) ?? mine[0];
      return {
        ...card,
        brand: own?.brand ?? null,
        subcategory: sub?.name ?? null,
        summary: own?.summary ?? null,
        options: own?.options ?? [],
        quickAddVariantId:
          card.inStock && item.variantIds.length === 1 ? item.variantIds[0]! : null,
        rating: ratings.get(item.id) ?? null,
      };
    });
  }

  private stockOf(tenantId: string, variantIds: string[]): Promise<Map<string, number>> {
    return this.tenantDb.run({ tenantId }, (tx) => this.inventory.available(tx, variantIds));
  }

  private stockedIds(tenantId: string): Promise<string[]> {
    return this.tenantDb.run({ tenantId }, (tx) => this.inventory.inStockVariantIds(tx));
  }

  private async cards(
    tenantId: string,
    items: readonly PublishedProductSummary[],
  ): Promise<StoreProductCard[]> {
    const images = await this.catalog.publishedImages(
      tenantId,
      items.map((p) => p.id),
    );
    const stock = await this.stockOf(
      tenantId,
      items.flatMap((p) => p.variantIds),
    );
    return items.map((p) => {
      const image = images.get(p.id)?.[0];
      return {
        slug: p.slug,
        title: p.title,
        priceFrom: { amount: p.priceMin, currency: p.currency },
        priceVaries: p.priceMax !== p.priceMin,
        compareAtPrice:
          p.compareAtMin === null ? null : { amount: p.compareAtMin, currency: p.currency },
        inStock: p.variantIds.some((id) => (stock.get(id) ?? 0) > 0),
        image: image ? toStoreImage(image) : null,
      };
    });
  }
}

/** The catalog's facets, with a count of products beside each of `offered`. */
function storeFacets(
  facets: Awaited<ReturnType<CatalogService['publishedFacets']>>,
  offered: readonly PublishedCategory[],
  categories: readonly PublishedCategory[],
): StoreCategoryPage['facets'] {
  return {
    categories: offered
      .map((category) => {
        const ids = new Set(withChildren(categories, category));
        const products = facets.memberships.filter((m) => ids.has(m.categoryId));
        return { ...ref(category), count: new Set(products.map((m) => m.productId)).size };
      })
      .filter((c) => c.count > 0),
    onSale: facets.onSale,
    brands: facets.brands,
    options: facets.options,
    price: facets.price && {
      min: { amount: facets.price.min, currency: facets.price.currency },
      max: { amount: facets.price.max, currency: facets.price.currency },
    },
  };
}

/** A category and its published subcategories. */
function withChildren(all: readonly PublishedCategory[], of: PublishedCategory): string[] {
  return [of.id, ...all.filter((c) => c.parentId === of.id).map((c) => c.id)];
}
