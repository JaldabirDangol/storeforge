/**
 * Every number the recommendations depend on, in one place (docs/architecture/recommendations.md
 * explains them). They are starting values: change them after looking at the dashboard's
 * recommendation figures, not by feel.
 */
const DAY = 24 * 60 * 60 * 1000;

export const RECOMMENDATION_CONFIG = {
  /** How much each activity says about what a shopper wants. */
  activity: {
    product_view: 1,
    /** A view of something already seen on another occasion. */
    repeated_view: 2,
    gallery: 0.5,
    category_view: 2,
    /** Brands and options chosen as filters. */
    filter: 2,
    search: 3,
    variant_select: 3,
    wishlist_add: 5,
    wishlist_remove: -3,
    cart_add: 8,
    cart_remove: -3,
    purchase: 10,
    recommendation_click: 1,
  },
  /** An activity counts half as much after this long. */
  halfLifeMs: 14 * DAY,
  /** Looking at the same product again within this time is the same look. */
  sameViewMs: 30 * 60 * 1000,
  /**
   * The score at which an interest counts as half certain. One view (1) is then a weak hint, a
   * few views and something in the bag a clear interest.
   */
  halfCertain: 6,
  /** Less interest than this, in all categories together, is not called a taste. */
  enoughInterest: 3,
  /** The most a profile holds of each; the weakest go first. */
  keep: { products: 80, categories: 30, brands: 30, options: 60, terms: 30, bought: 100 },

  /** Shares of the final score. They add up to 1. */
  blend: { behaviour: 0.35, similarity: 0.25, popularity: 0.2, together: 0.1, discovery: 0.1 },
  /** What an interest in a product is made of. They add up to 1. */
  behaviour: { category: 0.45, brand: 0.15, options: 0.1, terms: 0.2, price: 0.1 },
  /** What makes two products alike. They add up to 1. */
  similarity: { category: 0.45, title: 0.2, options: 0.15, price: 0.1, brand: 0.1 },
  /** Two products less alike than this are not called similar. */
  minSimilarity: 0.3,

  /** Each further product of the same kind in one list is worth this much of its score. */
  diversity: { brand: 0.8, category: 0.9, price: 0.95 },
  /** The largest share of one list that may come from one brand. */
  maxBrandShare: 0.5,
  /** Each time a product was shown and not opened takes this off, down to the floor. */
  fatigue: { perView: 0.06, floor: 0.5 },
  /** A product bought this recently is not recommended again. */
  boughtMs: 90 * DAY,

  /** Trending compares the recent days with the product's usual level over the days before. */
  trending: {
    recentDays: 7,
    usualDays: 21,
    /** Counted per shopper, so one person cannot make a product trend. */
    weights: { view: 1, wishlist: 5, cart: 8, unit: 10 },
    /** Less engagement than this in the recent days is not a trend. */
    least: 5,
    /** The most a rise can multiply a product's recent engagement. */
    maxRise: 4,
  },
  /** Best sellers: units sold lately count fully, older ones less, anything earlier not at all. */
  sales: { recentDays: 30, olderDays: 90, olderWeight: 0.3 },
  together: {
    /** Orders two products must share before "bought together" is claimed. */
    minOrders: 2,
    sinceDays: 365,
    perProduct: 20,
    /** Larger orders say little about pairs and cost the most to count. */
    maxOrderProducts: 20,
  },
  list: {
    size: 4,
    /** Fewer products than this do not make a list. */
    min: 2,
    /** How many of the best are kept per list, for stock and variety to choose from. */
    pool: 40,
  },
  /** Candidates taken from each source before scoring, newest or most popular first. */
  candidates: { perCategory: 1000, popular: 200, newest: 200 },
  /** The shopper's products the rest is compared with. */
  anchors: 5,
  /** Something already looked at is worth this much of its score as a suggestion. */
  alreadySeen: 0.5,
  /** Lists tried for each place, in order, and the most shown there. */
  placements: {
    home: {
      tries: [
        'continue',
        'for-you',
        'browsing',
        'interest',
        'trending',
        'best-sellers',
        'recent',
        'new',
      ],
      max: 5,
    },
    // "Similar products" is part of the product page itself.
    product: { tries: ['together', 'for-you', 'brand', 'complementary', 'recent'], max: 4 },
    // Few, so they do not stand between the bag and the checkout.
    cart: { tries: ['together', 'complementary', 'for-you'], max: 2 },
    emptyCart: { tries: ['for-you', 'trending', 'best-sellers', 'new'], max: 1 },
    wishlist: { tries: ['similar', 'for-you', 'trending', 'best-sellers', 'new'], max: 2 },
    // Under a search that found nothing.
    search: { tries: ['for-you', 'trending', 'best-sellers', 'new'], max: 1 },
  },

  /** How often the worker recounts trends and sales, and the costlier pairs. */
  refreshEveryMs: 15 * 60 * 1000,
  pairsEveryMs: 60 * 60 * 1000,
  /** Old rows removed in one go. */
  purgeBatch: 10_000,
  /** Recommendations, and the worker's figures, are reused this long. Stock never is. */
  cacheMs: 5 * 60 * 1000,
  /** Products a store's index holds, newest first. */
  maxProducts: 20_000,

  retention: { eventDays: 90, profileDays: 180 },
  /** A click gets the credit for adding to the bag, or buying, this long after it. */
  attribution: { cartHours: 24, purchaseDays: 7 },
} as const;

export type RecommendationConfig = typeof RECOMMENDATION_CONFIG;
