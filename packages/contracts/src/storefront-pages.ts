import { z } from 'zod';
import { MAX_PRODUCT_OPTIONS, Price, ProductSpecification, Slug } from './catalog.js';
import { PageInfo, PageQuery, sortParam } from './pagination.js';
import { DealNote, SaleBadge } from './promotions.js';
import { ReviewSummary, StoreProductReviews } from './reviews.js';

/**
 * The public storefront pages (roadmap task 19): `/api/v1/store/home`, `/categories/{slug}`,
 * `/products/{slug}`, `/search` and `/sitemap`. Published data of the host's store only. No
 * staff data, SKUs, exact stock (beyond "only N left") or internal state.
 */

export const STORE_PAGE_LIMIT = 24;
export const STORE_RELATED_LIMIT = 4;
export const STORE_HOME_LIMIT = 8;
/** From this many units down, the product page says how many are left. */
export const LOW_STOCK_THRESHOLD = 5;
export const STORE_SORT_FIELDS = [
  'recommended',
  'publishedAt',
  'price',
  'title',
  'rating',
] as const;

export const StoreImage = z
  .object({
    alt: z.string().nullable(),
    width: z.number().int(),
    height: z.number().int(),
    files: z.array(
      z.object({
        width: z.number().int(),
        format: z.enum(['webp', 'avif']),
        /** A path on the store host. */
        url: z.string(),
      }),
    ),
  })
  .meta({ id: 'StoreImage' });
export type StoreImage = z.infer<typeof StoreImage>;

export const StoreProductCard = z
  .object({
    slug: Slug,
    title: z.string(),
    /** The cheapest variant's price. */
    priceFrom: Price,
    /** True when the variants have different prices. */
    priceVaries: z.boolean(),
    /** The "was" price of the cheapest variant. */
    compareAtPrice: Price.nullable(),
    inStock: z.boolean(),
    image: StoreImage.nullable(),
    /** Set while a sale or product discount lowers `priceFrom`. */
    sale: SaleBadge.optional(),
    /** Offers with a condition (buy more, bundle, spend and save); they never change `priceFrom`. */
    deals: z.array(DealNote).max(2).optional(),
  })
  .meta({ id: 'StoreProductCard' });
export type StoreProductCard = z.infer<typeof StoreProductCard>;

/** A card on a category page, with what helps to choose without opening the product. */
export const StoreListingCard = StoreProductCard.extend({
  brand: z.string().nullable(),
  /** The most specific category the product is in, other than the page's own. */
  subcategory: z.string().nullable(),
  /** The start of the description, for products with nothing else to show. */
  summary: z.string().nullable(),
  options: z.array(z.object({ name: z.string(), values: z.array(z.string()) })),
  /** Set when there is one variant and it is in stock: it can go to the bag from the card. */
  quickAddVariantId: z.uuid().nullable(),
  rating: ReviewSummary.nullable(),
}).meta({ id: 'StoreListingCard' });
export type StoreListingCard = z.infer<typeof StoreListingCard>;

export const StoreCategoryRef = z
  .object({ slug: Slug, name: z.string() })
  .meta({ id: 'StoreCategoryRef' });
export type StoreCategoryRef = z.infer<typeof StoreCategoryRef>;

/** A collection page: the published products, in the merchant's order. */
export const StoreCollectionPage = z
  .object({
    collection: z.object({ slug: Slug, name: z.string(), description: z.string().nullable() }),
    data: z.array(StoreListingCard),
  })
  .meta({ id: 'StoreCollectionPage' });
export type StoreCollectionPage = z.infer<typeof StoreCollectionPage>;

export const StoreHomeSection = z
  .discriminatedUnion('type', [
    z.object({
      id: z.string(),
      type: z.literal('hero'),
      title: z.string().nullable(),
      text: z.string().nullable(),
    }),
    z.object({ id: z.string(), type: z.literal('categories'), title: z.string().nullable() }),
    z.object({ id: z.string(), type: z.literal('latest'), title: z.string().nullable() }),
    z.object({
      id: z.string(),
      type: z.literal('products'),
      title: z.string().nullable(),
      category: StoreCategoryRef,
      products: z.array(StoreListingCard),
    }),
    z.object({
      id: z.string(),
      type: z.literal('collection'),
      title: z.string().nullable(),
      collection: z.object({ slug: Slug, name: z.string() }),
      products: z.array(StoreListingCard),
    }),
    z.object({
      id: z.string(),
      type: z.literal('banner'),
      title: z.string(),
      text: z.string().nullable(),
      linkLabel: z.string().nullable(),
      href: z.string().nullable(),
    }),
    z.object({
      id: z.string(),
      type: z.literal('sale'),
      title: z.string().nullable(),
      sales: z.array(
        z.object({
          name: z.string(),
          endsAt: z.iso.datetime(),
          remaining: z.number().int().min(0).nullable(),
          products: z.array(StoreListingCard),
        }),
      ),
    }),
    z.object({
      id: z.string(),
      type: z.literal('text'),
      title: z.string().nullable(),
      body: z.string(),
    }),
  ])
  .meta({ id: 'StoreHomeSection' });
export type StoreHomeSection = z.infer<typeof StoreHomeSection>;

export const StoreHome = z
  .object({
    /** Published top-level categories, with a picture from one of their products. */
    categories: z.array(StoreCategoryRef.extend({ image: StoreImage.nullable() })),
    /** Newest published products. */
    latest: z.array(StoreListingCard),
    /** The sections to show, in order. Hidden and empty ones are left out. */
    sections: z.array(StoreHomeSection),
  })
  .meta({ id: 'StoreHome' });
export type StoreHome = z.infer<typeof StoreHome>;

const amount = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
/** `Size:M`: option name, a colon, one value. */
const optionFilter = z
  .string()
  .max(121)
  .regex(/^[^:]+:.+$/, 'Use Name:Value');

const listing = PageQuery.extend({
  limit: z.coerce.number().int().min(1).max(48).default(STORE_PAGE_LIMIT),
  sort: sortParam(STORE_SORT_FIELDS, '-publishedAt'),
});

export const StoreCategoryQuery = listing.extend({
  /** Numbered pages, from 1. Ignored when a cursor is sent. */
  page: z.coerce.number().int().min(1).max(1000).optional(),
  /** Minor units, compared with the product's cheapest price. */
  minPrice: amount.optional(),
  maxPrice: amount.optional(),
  inStock: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  /** Only products with a price below its "was" price. */
  onSale: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  /** Repeatable subcategory slugs; a product in any of them matches. */
  category: z
    .union([Slug, z.array(Slug).max(20)])
    .transform((v) => (Array.isArray(v) ? v : [v]))
    .optional(),
  /** Repeatable; a product of any of them matches. */
  brand: z
    .union([z.string().min(1).max(60), z.array(z.string().min(1).max(60)).max(20)])
    .transform((v) => (Array.isArray(v) ? v : [v]))
    .optional(),
  /** Repeatable. Values of one option are alternatives; different options must all match. */
  option: z
    .union([optionFilter, z.array(optionFilter).max(20)])
    .transform((v) => (Array.isArray(v) ? v : [v]))
    .optional(),
});
export type StoreCategoryQuery = z.infer<typeof StoreCategoryQuery>;

/** Search can also put the best matches first; it does so unless another order is asked for. */
export const STORE_SEARCH_SORT_FIELDS = [...STORE_SORT_FIELDS, 'relevance'] as const;

/** The category filters, over the products that match `q`. */
export const StoreSearchQuery = StoreCategoryQuery.extend({
  q: z.string().trim().max(100).default(''),
  sort: sortParam(STORE_SEARCH_SORT_FIELDS, 'relevance'),
});
export type StoreSearchQuery = z.infer<typeof StoreSearchQuery>;

/** What a listing can be filtered on, ignoring the current filters. */
const facets = z.object({
  /** Categories that have products here, with how many. */
  categories: z.array(StoreCategoryRef.extend({ count: z.number().int() })),
  /** Whether any product here is reduced. */
  onSale: z.boolean(),
  brands: z.array(z.string()),
  options: z.array(z.object({ name: z.string(), values: z.array(z.string()) })),
  price: z.object({ min: Price, max: Price }).nullable(),
});

export const StoreCategoryPage = z
  .object({
    category: StoreCategoryRef.extend({
      description: z.string().nullable(),
      parent: StoreCategoryRef.nullable(),
      children: z.array(StoreCategoryRef),
    }),
    /** Products matching the filters, over all pages. */
    total: z.number().int(),
    facets,
    data: z.array(StoreListingCard),
    page: PageInfo,
  })
  .meta({ id: 'StoreCategoryPage' });
export type StoreCategoryPage = z.infer<typeof StoreCategoryPage>;

export const StoreSearchPage = z
  .object({
    q: z.string(),
    /** Nothing matched the words as typed, so these are products with similar ones. */
    closeMatches: z.boolean(),
    total: z.number().int(),
    facets,
    data: z.array(StoreListingCard),
    page: PageInfo,
  })
  .meta({ id: 'StoreSearchPage' });
export type StoreSearchPage = z.infer<typeof StoreSearchPage>;

export const STORE_SUGGEST_PRODUCTS = 6;
export const STORE_SUGGEST_CATEGORIES = 3;
export const STORE_SUGGEST_QUERIES = 6;

export const StoreSuggestQuery = z.object({ q: z.string().trim().max(100).default('') });
export type StoreSuggestQuery = z.infer<typeof StoreSuggestQuery>;

/** What the search field offers while the shopper types. With no `q`: popular searches only. */
export const StoreSearchSuggestions = z
  .object({
    /** Searches many shoppers made that found something. */
    queries: z.array(z.string()).max(STORE_SUGGEST_QUERIES),
    categories: z.array(StoreCategoryRef).max(STORE_SUGGEST_CATEGORIES),
    products: z
      .array(z.object({ slug: Slug, title: z.string(), priceFrom: Price }))
      .max(STORE_SUGGEST_PRODUCTS),
  })
  .meta({ id: 'StoreSearchSuggestions' });
export type StoreSearchSuggestions = z.infer<typeof StoreSearchSuggestions>;

export const StoreVariant = z
  .object({
    id: z.uuid(),
    /** One value per entry of the product's `options`, in the same order. */
    values: z.array(z.string()).max(MAX_PRODUCT_OPTIONS),
    price: Price,
    compareAtPrice: Price.nullable(),
    sale: SaleBadge.optional(),
    inStock: z.boolean(),
    /** Units left, only when low (at most LOW_STOCK_THRESHOLD). */
    left: z.number().int().min(1).max(LOW_STOCK_THRESHOLD).nullable(),
  })
  .meta({ id: 'StoreVariant' });
export type StoreVariant = z.infer<typeof StoreVariant>;

export const StoreDeliveryZone = z
  .object({
    name: z.string(),
    regions: z.array(z.string()),
    rates: z.array(z.object({ name: z.string(), price: Price })),
  })
  .meta({ id: 'StoreDeliveryZone' });
export type StoreDeliveryZone = z.infer<typeof StoreDeliveryZone>;

export const StoreProduct = z
  .object({
    slug: Slug,
    title: z.string(),
    description: z.string().nullable(),
    seoTitle: z.string().nullable(),
    seoDescription: z.string().nullable(),
    images: z.array(StoreImage),
    brand: z.string().nullable(),
    specifications: z.array(ProductSpecification),
    video: z.object({ provider: z.enum(['youtube', 'vimeo']), embedUrl: z.url() }).nullable(),
    options: z.array(z.object({ name: z.string(), values: z.array(z.string()) })),
    variants: z.array(StoreVariant).min(1),
    /** The first published category of the product, for the breadcrumb. */
    category: StoreCategoryRef.extend({ parent: StoreCategoryRef.nullable() }).nullable(),
    /** "More from this category": published and in stock, never this product. */
    related: z.array(StoreListingCard).max(STORE_RELATED_LIMIT),
    delivery: z.array(StoreDeliveryZone),
    reviews: StoreProductReviews,
  })
  .meta({ id: 'StoreProduct' });
export type StoreProduct = z.infer<typeof StoreProduct>;

const sitemapEntry = z.object({ slug: Slug, updatedAt: z.iso.datetime() });

export const StoreSitemap = z
  .object({
    categories: z.array(sitemapEntry),
    collections: z.array(sitemapEntry),
    products: z.array(sitemapEntry),
    /** Published text pages. */
    pages: z.array(sitemapEntry),
  })
  .meta({ id: 'StoreSitemap' });
export type StoreSitemap = z.infer<typeof StoreSitemap>;
