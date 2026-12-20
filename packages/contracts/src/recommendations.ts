import { z } from 'zod';
import { Price, Slug } from './catalog.js';
import { StoreListingCard } from './storefront-pages.js';

/** Where recommendations are shown. */
export const RECOMMENDATION_PLACEMENTS = ['home', 'product', 'cart', 'wishlist', 'search'] as const;
export const RecommendationPlacement = z.enum(RECOMMENDATION_PLACEMENTS);
export type RecommendationPlacement = z.infer<typeof RecommendationPlacement>;

/** What produced a list. */
export const RECOMMENDATION_STRATEGIES = [
  'for-you',
  'browsing',
  'interest',
  'similar',
  'together',
  'complementary',
  'brand',
  'continue',
  'recent',
  'trending',
  'best-sellers',
  'new',
] as const;
export const RecommendationStrategy = z.enum(RECOMMENDATION_STRATEGIES);
export type RecommendationStrategy = z.infer<typeof RecommendationStrategy>;

export const MAX_ACTIVITY_EVENTS = 20;
/** The most products in one list. */
export const MAX_RECOMMENDATIONS = 24;

const base = { id: z.uuid() };
const on = <T extends string>(type: T) =>
  z.strictObject({ ...base, type: z.literal(type), product: Slug });
const withVariant = <T extends string>(type: T) =>
  z.strictObject({ ...base, type: z.literal(type), variantId: z.uuid() });
const source = { placement: RecommendationPlacement, strategy: RecommendationStrategy };

/** One thing a shopper did. Purchases are missing on purpose: the api records those itself. */
export const ActivityEvent = z.discriminatedUnion('type', [
  on('product_view'),
  on('gallery'),
  on('wishlist_add'),
  on('wishlist_remove'),
  withVariant('variant_select'),
  withVariant('cart_add'),
  withVariant('cart_remove'),
  z.strictObject({ ...base, type: z.literal('search'), term: z.string().trim().min(1).max(100) }),
  z.strictObject({ ...base, type: z.literal('category_view'), category: Slug }),
  z.strictObject({
    ...base,
    type: z.literal('filter'),
    brands: z.array(z.string().min(1).max(60)).max(20).default([]),
    options: z
      .array(
        z
          .string()
          .max(121)
          .regex(/^[^:]+:.+$/, 'Use Name:Value'),
      )
      .max(20)
      .default([]),
  }),
  z.strictObject({
    ...base,
    type: z.literal('recommendation_view'),
    ...source,
    products: z.array(Slug).min(1).max(MAX_RECOMMENDATIONS),
  }),
  z.strictObject({ ...base, type: z.literal('recommendation_click'), ...source, product: Slug }),
]);
export type ActivityEvent = z.infer<typeof ActivityEvent>;

export const ActivityBatch = z
  .strictObject({
    /** One visit of one browser tab. */
    sessionId: z.uuid(),
    events: z.array(ActivityEvent).min(1).max(MAX_ACTIVITY_EVENTS),
  })
  .meta({ id: 'ActivityBatch' });
export type ActivityBatch = z.infer<typeof ActivityBatch>;

/** `browser`: the browser asks every site not to track (Global Privacy Control, Do Not Track). */
export const ActivityState = z
  .object({
    personalised: z.boolean(),
    offBecause: z.enum(['shopper', 'browser']).nullable(),
    /** Whether anything is kept about this shopper. */
    hasHistory: z.boolean(),
  })
  .meta({ id: 'ActivityState' });
export type ActivityState = z.infer<typeof ActivityState>;

export const ActivityStateUpdate = z
  .strictObject({ personalised: z.boolean() })
  .meta({ id: 'ActivityStateUpdate' });
export type ActivityStateUpdate = z.infer<typeof ActivityStateUpdate>;

/** Repeatable product slugs. */
const products = z
  .union([Slug, z.array(Slug).max(20)])
  .transform((v) => (Array.isArray(v) ? v : [v]))
  .default([]);

export const RecommendationsQuery = z.object({
  placement: RecommendationPlacement,
  /** What the page is about: the product, the bag's or the wishlist's products. */
  product: products,
});
export type RecommendationsQuery = z.infer<typeof RecommendationsQuery>;

export const RecommendationListQuery = z.object({
  product: products,
  limit: z.coerce.number().int().min(1).max(MAX_RECOMMENDATIONS).default(8),
});
export type RecommendationListQuery = z.infer<typeof RecommendationListQuery>;

export const RecommendationSection = z
  .object({
    strategy: RecommendationStrategy,
    title: z.string(),
    products: z.array(StoreListingCard),
  })
  .meta({ id: 'RecommendationSection' });
export type RecommendationSection = z.infer<typeof RecommendationSection>;

export const Recommendations = z
  .object({
    sections: z.array(RecommendationSection),
    /** True when this shopper's own activity was used. */
    personalised: z.boolean(),
  })
  .meta({ id: 'Recommendations' });
export type Recommendations = z.infer<typeof Recommendations>;

// ---- the dashboard -------------------------------------------------------------------------

const figures = {
  /** Products shown. */
  impressions: z.number().int(),
  clicks: z.number().int(),
  /** Added to the bag within a day of the click. */
  addsToBag: z.number().int(),
  /** Order lines bought within seven days of the click; cancelled orders are left out. */
  purchases: z.number().int(),
  revenue: Price,
};

export const RecommendationPerformance = z
  .object({
    days: z.number().int(),
    totals: z.object(figures),
    strategies: z.array(z.object({ strategy: RecommendationStrategy, ...figures })),
    placements: z.array(z.object({ placement: RecommendationPlacement, ...figures })),
    products: z.array(
      z.object({
        title: z.string(),
        slug: Slug,
        impressions: z.number().int(),
        clicks: z.number().int(),
      }),
    ),
  })
  .meta({ id: 'RecommendationPerformance' });
export type RecommendationPerformance = z.infer<typeof RecommendationPerformance>;

export const RecommendationPerformanceQuery = z.object({
  days: z.coerce.number().int().min(1).max(90).default(30),
});
export type RecommendationPerformanceQuery = z.infer<typeof RecommendationPerformanceQuery>;
