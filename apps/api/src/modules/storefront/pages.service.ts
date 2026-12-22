import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  LOW_STOCK_THRESHOLD,
  STORE_HOME_LIMIT,
  STORE_RELATED_LIMIT,
  STORE_SUGGEST_CATEGORIES,
  STORE_SUGGEST_PRODUCTS,
  StoreCategoryPage,
  StoreCollectionPage,
  StoreHome,
  StoreProduct,
  StoreSearchPage,
  StoreSearchSuggestions,
  StoreSitemap,
  parseVideoUrl,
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
  type SearchWords,
} from '../catalog/index.js';
import { ContentService } from '../content/index.js';
import { InventoryService } from '../inventory/index.js';
import { PricingService, type UnitSale } from '../promotions/index.js';
import { NOBODY, RecommendationsService, type Visitor } from '../recommendations/index.js';
import { ReviewsService } from '../reviews/index.js';
import { SearchService } from '../search/index.js';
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
  /** The place in the order, which has no value of its own to continue from. */
  recommended: z.tuple([z.number().int().min(0), z.uuid()]),
  relevance: z.tuple([z.number().min(0), z.uuid()]),
};

const codecFor = (sort: StoreSearchQuery['sort']) =>
  cursorCodec<z.ZodType<readonly [string | number, string]>>(
    `store.products.${sort.field}.${sort.direction}`,
    KEYS[sort.field],
  );

const keyOf = (
  field: Exclude<SortField, 'recommended'>,
  p: PublishedProductSummary,
): readonly [string | number, string] => [
  {
    publishedAt: p.publishedAt.toISOString(),
    price: p.sortPrice ?? p.priceMin,
    title: p.title,
    rating: p.rating ?? 0,
    relevance: p.relevance ?? 0,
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
  private readonly logger = new Logger('StorePages');

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
    private readonly settings: SettingsService,
    private readonly reviews: ReviewsService,
    private readonly recommendations: RecommendationsService,
    private readonly content: ContentService,
    private readonly searches: SearchService,
    private readonly pricing: PricingService,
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
    return StoreHome.parse({
      categories: perCategory.map(({ category, items }) => {
        const image = items[0] && images.get(items[0].id)?.[0];
        return { ...ref(category), image: image ? toStoreImage(image) : null };
      }),
      latest: await this.homeCards(tenantId, latest.items, categories),
      sections: await this.homeSections(tenantId, categories),
    });
  }

  /** The merchant's sections in order, with the products of each product row. */
  private async homeSections(tenantId: string, categories: readonly PublishedCategory[]) {
    const shown = (await this.settings.publicHomeSections(tenantId)).filter((s) => !s.hidden);
    const newest = async (of: PublishedCategory) =>
      (
        await this.catalog.publishedListing(tenantId, {
          categoryIds: withChildren(categories, of),
          sort: { field: 'publishedAt', direction: 'desc' },
          limit: STORE_RELATED_LIMIT,
          count: false,
        })
      ).items;
    const sections = await Promise.all(
      shown.map(async ({ hidden: _hidden, ...section }) => {
        if (section.type === 'collection') {
          const found = section.collection
            ? await this.collectionCards(tenantId, section.collection, categories)
            : null;
          if (!found || found.data.length === 0) return null;
          const { slug, name } = found.collection;
          return { ...section, collection: { slug, name }, products: found.data };
        }
        if (section.type === 'sale') {
          const sales = await this.saleRows(tenantId, categories);
          return sales.length > 0 ? { ...section, sales } : null;
        }
        if (section.type !== 'products') return section;
        // A chosen category that is gone or empty drops the section.
        const candidates = section.category
          ? categories.filter((c) => c.slug === section.category)
          : categories.filter((c) => c.parentId === null);
        for (const category of candidates) {
          const items = await newest(category);
          if (items.length === 0) continue;
          return {
            ...section,
            category: ref(category),
            products: await this.homeCards(tenantId, items, categories),
          };
        }
        return null;
      }),
    );
    return sections.filter((s) => s !== null);
  }

  /** The running flash sales with a few of their products, ending soonest first. */
  private async saleRows(tenantId: string, categories: readonly PublishedCategory[]) {
    const live = await this.tenantDb.run({ tenantId }, (tx) => this.pricing.flashSales(tx));
    const rows = await Promise.all(
      live.slice(0, 3).map(async ({ target, name, endsAt, remaining }) => {
        const filter =
          target.type === 'products'
            ? { productIds: target.productIds }
            : target.type === 'brands'
              ? { brands: target.brands }
              : target.type === 'categories'
                ? {
                    categoryIds: categories
                      .filter((c) => target.categoryIds.includes(c.id))
                      .flatMap((c) => withChildren(categories, c)),
                  }
                : {};
        if (filter.categoryIds?.length === 0) return null;
        const { items } = await this.catalog.publishedListing(tenantId, {
          ...filter,
          sort: { field: 'publishedAt', direction: 'desc' },
          limit: STORE_RELATED_LIMIT,
          count: false,
        });
        if (items.length === 0) return null;
        const products = await this.homeCards(tenantId, items, categories);
        return { name, endsAt, remaining, products };
      }),
    );
    return rows.filter((r) => r !== null);
  }

  private salesOf(
    tenantId: string,
    items: readonly { key: string; productId: string; unitPrice: number }[],
  ): Promise<Map<string, UnitSale>> {
    return this.tenantDb.run({ tenantId }, (tx) => this.pricing.unitSales(tx, items));
  }

  async collection(tenantId: string, slug: string): Promise<StoreCollectionPage> {
    const categories = await this.catalog.publishedCategories(tenantId);
    const found = await this.collectionCards(tenantId, slug, categories);
    if (!found) throw notFound();
    return StoreCollectionPage.parse(found);
  }

  private async collectionCards(
    tenantId: string,
    slug: string,
    categories: readonly PublishedCategory[],
  ) {
    const found = await this.catalog.publishedCollection(tenantId, slug);
    if (!found) return null;
    const { items } =
      found.productIds.length === 0
        ? { items: [] }
        : await this.catalog.publishedListing(tenantId, {
            productIds: found.productIds,
            sort: { field: 'publishedAt', direction: 'desc' },
            limit: found.productIds.length,
            count: false,
          });
    const ordered = found.productIds.flatMap((id) => items.find((p) => p.id === id) ?? []);
    return {
      collection: { slug: found.slug, name: found.name, description: found.description },
      data: await this.homeCards(tenantId, ordered, categories),
    };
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
    visitor: Visitor = NOBODY,
  ): Promise<StoreCategoryPage> {
    const categories = await this.catalog.publishedCategories(tenantId);
    const current = categories.find((c) => c.slug === slug);
    if (!current) throw notFound();
    const categoryIds = withChildren(categories, current);
    const parent = categories.find((c) => c.id === current.parentId);

    const offset = query.page && !query.cursor ? (query.page - 1) * query.limit : undefined;
    const children = categories.filter((c) => c.parentId === current.id);
    const chosen = children.filter((c) => query.category?.includes(c.slug));
    const filters = await this.filtersOf(tenantId, query);
    const listing = await this.page(tenantId, visitor, query, {
      offset,
      categoryIds:
        chosen.length > 0 ? chosen.flatMap((c) => withChildren(categories, c)) : categoryIds,
      ...filters,
    });
    const facets = await this.catalog.publishedFacets(tenantId, {
      categoryIds,
      offers: filters.offers,
    });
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

  async search(
    tenantId: string,
    query: StoreSearchQuery,
    visitor: Visitor = NOBODY,
  ): Promise<StoreSearchPage> {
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
    let closeMatches = false;
    if (query.q) {
      const categories = await this.catalog.publishedCategories(tenantId);
      const top = categories.filter((c) => c.parentId === null);
      const chosen = categories.filter((c) => query.category?.includes(c.slug));
      const typed = parseShopperQuery(query.q);
      const match = await this.matchFor(tenantId, typed.text, categories);
      closeMatches = match.fuzzy === true;
      const filters = await this.filtersOf(tenantId, query);
      // With only a price typed there is nothing to rank by, so the newest come first.
      const sort =
        query.sort.field === 'relevance' && !typed.text
          ? ({ field: 'publishedAt', direction: 'desc' } as const)
          : query.sort;
      listing = await this.page(
        tenantId,
        visitor,
        { ...query, sort },
        {
          ...match,
          ...filters,
          offset: query.page && !query.cursor ? (query.page - 1) * query.limit : undefined,
          categoryIds:
            chosen.length > 0 ? chosen.flatMap((c) => withChildren(categories, c)) : undefined,
          // A price filter wins over a price written in the search.
          minPrice: query.minPrice ?? typed.minPrice,
          maxPrice: query.maxPrice ?? typed.maxPrice,
        },
      );
      facets = storeFacets(
        await this.catalog.publishedFacets(tenantId, { ...match, offers: filters.offers }),
        top,
        categories,
      );
      if (asTyped(query)) await this.searches.record(tenantId, query.q, listing.total);
    }
    return StoreSearchPage.parse({
      q: query.q,
      closeMatches: closeMatches && listing.total > 0,
      ...listing,
      facets,
      data: await this.listingCards(tenantId, listing, undefined, []),
    });
  }

  async suggest(tenantId: string, q: string): Promise<StoreSearchSuggestions> {
    const typed = parseShopperQuery(q);
    let products: PublishedProductSummary[] = [];
    let named: PublishedCategory[] = [];
    // One letter would suggest half the shop.
    if (typed.text.length >= 2) {
      const categories = await this.catalog.publishedCategories(tenantId);
      const match = await this.matchFor(tenantId, typed.text, categories);
      ({ items: products } = await this.catalog.publishedListing(tenantId, {
        ...match,
        offers: await this.tenantDb.run({ tenantId }, (tx) => this.pricing.listingOffers(tx)),
        minPrice: typed.minPrice,
        maxPrice: typed.maxPrice,
        sort: { field: 'relevance', direction: 'desc' },
        limit: STORE_SUGGEST_PRODUCTS,
        count: false,
      }));
      const text = typed.text.toLowerCase();
      named = categories.filter((c) => c.name.toLowerCase().includes(text));
    }
    const queries = await this.searches.popular(tenantId, q);
    const sales = await this.salesOf(
      tenantId,
      products.map((p) => ({ key: p.id, productId: p.id, unitPrice: p.priceMin })),
    );
    return StoreSearchSuggestions.parse({
      queries,
      categories: named.slice(0, STORE_SUGGEST_CATEGORIES).map(ref),
      products: products.map((p) => ({
        slug: p.slug,
        title: p.title,
        priceFrom: { amount: sales.get(p.id)?.price ?? p.priceMin, currency: p.currency },
      })),
    });
  }

  /** The words as the catalog searches for them; forgiving only when nothing matches as typed. */
  private async matchFor(
    tenantId: string,
    q: string,
    categories: readonly PublishedCategory[],
  ): Promise<SearchWords> {
    const words = {
      q,
      synonyms: await this.searches.synonymGroups(tenantId),
      searchCategories: categories.map(({ id, name, parentId }) => ({ id, name, parentId })),
    };
    const found = !q || (await this.catalog.publishedHasMatch(tenantId, words));
    return found ? words : { ...words, fuzzy: true };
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
    const similar = await this.orElse<string[]>([], tenantId, () =>
      this.recommendations.similar(tenantId, slug, STORE_RELATED_LIMIT),
    );
    const related = await this.cardsOf(tenantId, similar);
    const images = await this.catalog.publishedImages(tenantId, [found.id]);
    const sales = await this.salesOf(
      tenantId,
      found.variants.map((v) => ({ key: v.id, productId: found.id, unitPrice: v.price.amount })),
    );
    return StoreProduct.parse({
      slug: found.slug,
      title: found.title,
      description: found.description,
      seoTitle: found.seoTitle,
      seoDescription: found.seoDescription,
      images: (images.get(found.id) ?? []).map(toStoreImage),
      brand: found.brand,
      specifications: found.specifications,
      // Re-read on the way out: only an allow-listed player address ever reaches the page.
      video: found.videoUrl ? parseVideoUrl(found.videoUrl) : null,
      options: found.options,
      variants: found.variants.map((v) => {
        const units = stock.get(v.id) ?? 0;
        const sale = sales.get(v.id);
        return {
          ...v,
          ...(sale
            ? {
                price: { ...v.price, amount: sale.price },
                compareAtPrice: {
                  ...v.price,
                  amount: Math.max(v.compareAtPrice?.amount ?? 0, v.price.amount),
                },
                sale: sale.badge,
              }
            : {}),
          inStock: units > 0,
          left: units > 0 && units <= LOW_STOCK_THRESHOLD ? units : null,
        };
      }),
      category: main ? { ...ref(main), parent: parent ? ref(parent) : null } : null,
      related: similar.flatMap((id) => related.get(id) ?? []),
      delivery: await this.settings.publicDelivery(tenantId),
      reviews: await this.reviews.forProduct(tenantId, found.id),
    });
  }

  /** Suggestions are an extra: when they fail, the page is served without them. */
  private async orElse<T>(instead: T, tenantId: string, load: () => Promise<T>): Promise<T> {
    try {
      return await load();
    } catch (err) {
      const error = err instanceof Error ? err.name : 'unknown';
      this.logger.error({ msg: 'recommendations failed; page served without', tenantId, error });
      return instead;
    }
  }

  /** Cards of published products, by id. An id that is not published has no card. */
  async cardsOf(
    tenantId: string,
    productIds: readonly string[],
  ): Promise<Map<string, StoreListingCard>> {
    if (productIds.length === 0) return new Map();
    const { items } = await this.catalog.publishedListing(tenantId, {
      productIds,
      sort: { field: 'publishedAt', direction: 'desc' },
      limit: productIds.length,
      count: false,
    });
    const categories = await this.catalog.publishedCategories(tenantId);
    const cards = await this.homeCards(tenantId, items, categories);
    return new Map(items.map((item, i) => [item.id, cards[i]!]));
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
      collections: (await this.catalog.publishedCollectionSlugs(tenantId)).map(entry),
      products: products.map(entry),
      pages: (await this.content.published(tenantId)).map(entry),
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
      offers: await this.tenantDb.run({ tenantId }, (tx) => this.pricing.listingOffers(tx)),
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
    visitor: Visitor,
    query: StoreSearchQuery | StoreCategoryQuery,
    filter: Omit<Parameters<CatalogService['publishedListing']>[1], 'sort' | 'after' | 'limit'>,
  ): Promise<{
    total: number;
    data: StoreProductCard[];
    items: PublishedProductSummary[];
    page: PageInfo;
  }> {
    const codec = codecFor(query.sort);
    const { field } = query.sort;
    // Best match has one direction.
    const direction = field === 'relevance' ? 'desc' : query.sort.direction;
    if (field === 'recommended') {
      const matching = await this.catalog.publishedIds(tenantId, filter);
      const order = await this.orElse<readonly string[]>(matching, tenantId, () =>
        this.recommendations.order(tenantId, visitor, matching),
      );
      const after = codec.decode(query.cursor);
      const start = after ? Number(after[0]) + 1 : (filter.offset ?? 0);
      const ids = order.slice(start, start + query.limit + 1);
      const { items: found } = await this.catalog.publishedListing(tenantId, {
        productIds: ids,
        sort: { field: 'publishedAt', direction: 'desc' },
        limit: ids.length,
        count: false,
      });
      const byId = new Map(found.map((p) => [p.id, p]));
      const placed = ids.flatMap((id, i) => {
        const item = byId.get(id);
        return item ? [{ item, place: start + i }] : [];
      });
      const built = buildPage(placed, query.limit, (p) => [p.place, p.item.id] as const, codec);
      const items = built.data.map((p) => p.item);
      const data = await this.cards(tenantId, items);
      return { total: matching.length, data, items, page: built.page };
    }
    const { total, items } = await this.catalog.publishedListing(tenantId, {
      ...filter,
      sort: { field, direction },
      after: codec.decode(query.cursor),
      limit: query.limit + 1,
    });
    const built = buildPage(items, query.limit, (p) => keyOf(field, p), codec);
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
    const sales = await this.salesOf(
      tenantId,
      items.map((p) => ({ key: p.id, productId: p.id, unitPrice: p.priceMin })),
    );
    const deals = await this.tenantDb.run({ tenantId }, (tx) =>
      this.pricing.dealNotes(
        tx,
        items.map((p) => p.id),
      ),
    );
    return items.map((p) => {
      const image = images.get(p.id)?.[0];
      const sale = sales.get(p.id);
      const was = sale ? Math.max(p.compareAtMin ?? 0, p.priceMin) : p.compareAtMin;
      return {
        slug: p.slug,
        title: p.title,
        priceFrom: { amount: sale?.price ?? p.priceMin, currency: p.currency },
        priceVaries: p.priceMax !== p.priceMin,
        compareAtPrice: was === null ? null : { amount: was, currency: p.currency },
        ...(sale ? { sale: sale.badge } : {}),
        deals: deals.get(p.id) ?? [],
        inStock: p.variantIds.some((id) => (stock.get(id) ?? 0) > 0),
        image: image ? toStoreImage(image) : null,
      };
    });
  }
}

/** A search typed as it is: not a further page, a filter or another order of an earlier one. */
const asTyped = (query: StoreSearchQuery) =>
  !query.cursor &&
  (query.page ?? 1) === 1 &&
  query.sort.field === 'relevance' &&
  !query.inStock &&
  !query.onSale &&
  query.minPrice === undefined &&
  query.maxPrice === undefined &&
  !query.brand &&
  !query.category &&
  !query.option;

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
