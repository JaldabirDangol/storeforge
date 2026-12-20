# Product recommendations

How the store suggests products: what it keeps about shoppers, how products are scored, and where the suggestions appear. It is rule-based. Every number is in one file, [`config.ts`](../../apps/api/src/modules/recommendations/config.ts); the values are starting points, to be changed after looking at the figures on the dashboard's Recommendations page.

## Parts

| Part | Where | Does |
| --- | --- | --- |
| Tracking | `apps/web/src/features/store/activity.ts` | Collects events for 1.5 seconds and sends them in one batch. Nothing waits for it. |
| Profile | `activity.service.ts`, `interests.ts` | Stores events once and updates the shopper's scores in the same transaction. |
| Figures | `signals.worker.ts` | The worker counts trends and sales every 15 minutes, pairs every hour, and deletes old rows. |
| Scoring | `ranking.ts`, `strategies.ts` | Pure functions: no database and no clock. |
| Picking | `recommendations.service.ts` | Candidates, score, stock, no repeats, variety. Returns product ids. |
| Showing | `modules/storefront/recommendations.controller.ts`, `recommendation-lists.tsx` | Turns ids into the usual product cards. |

No new service or dependency is involved: PostgreSQL, the api and the existing worker do it.

## Events

| Event | Weight | Notes |
| --- | --- | --- |
| `product_view` | 1, then 2 | Another look within 30 minutes is the same look. Each later return adds a little less than the last. |
| `gallery` | 0.5 | Once per product page. |
| `category_view` | 2 | |
| `filter` | 2 | Brands and options chosen as filters. The store has no brand pages, so this is also the brand visit. |
| `search` | 3 | Words only. Anything with an `@` or five or more digits is dropped. |
| `variant_select` | 3 | Also says which colour or size. |
| `wishlist_add`, `wishlist_remove` | 5, −3 | |
| `cart_add`, `cart_remove` | 8, −3 | |
| `purchase` | 10 | Recorded by the api from the order after checkout. A browser cannot send it. |
| `recommendation_click` | 1 | |
| `recommendation_view` | 0 | Counts how often a product was shown and not opened. |

The sender makes each event's id, so a batch sent twice is stored once. A purchase uses its order line's id.

## Interests

A profile is one JSON value per shopper: scores for categories, brands, options and search words, a usual price with its spread, and the last 80 products. Scores halve every 14 days. An activity first fades the old scores and then adds its own, so a profile is updated and never recounted.

A score becomes a certainty with `score / (score + 6)`: one view gives 0.14, something in the bag 0.57. Personal lists need at least one interest of 3 or more, so one view is never treated as a taste.

## Scoring

`score = 35 % behaviour + 25 % similarity + 20 % popularity + 10 % bought together + 10 % discovery`

- **Behaviour**: category 45 %, search words 20 %, brand 15 %, options 10 %, price 10 %.
- **Similarity** to the product on the page, or to the shopper's five strongest products: category 45 %, words of the title 20 %, options without sizes 15 %, price 10 %, brand 10 %. Products that share no category score 0.
- **Popularity**: half trend, half sales.
- **Discovery**: newer products, plus a small daily variation.

Then: something shown often and never opened loses up to half its score; something already viewed counts half; sold-out products, the bag's contents and anything bought in the last 90 days are left out. The list is filled one by one, each time making more of the same brand, category and price a little less likely. One brand fills at most half a list unless nothing else is left.

## Strategies

| Strategy | Made from | Shown only when |
| --- | --- | --- |
| `for-you` | The full score | There is a taste, or a product to start from |
| `browsing` | Similar to what was viewed | Something was viewed |
| `interest` | Popular in the favourite category | That interest is 3 or more |
| `similar` | Similarity | Products share a category and score at least 0.3 |
| `together` | Orders with both products | At least 2 orders, cancelled ones not counted |
| `complementary` | Other categories bought with this one | Same evidence, counted per category |
| `brand` | Same brand | The product has a brand |
| `continue` | Saved, or viewed on more than one occasion, not bought | |
| `recent` | Last viewed | |
| `trending` | The last 7 days against the 21 before; each shopper counts once | Engagement of 5 or more that is rising |
| `best-sellers` | Units of the last 90 days, the last 30 counting most | Something was sold |
| `new` | Newest | |

A list with fewer than two products is not shown ("bought together" may have one), so there are no empty sections.

| Place | Lists tried, in order | Most shown |
| --- | --- | --- |
| Home | continue, for-you, browsing, interest, trending, best-sellers, recent, new ("More to explore", only beside fewer than two other lists) | 5 |
| Product | "Similar products" in the page itself; then together, for-you, brand, complementary, recent | 4 |
| Bag | together, complementary, for-you | 2 |
| Empty bag | for-you, trending, best-sellers, new | 1 |
| Wishlist | similar, for-you, trending, best-sellers, new | 2 |
| Search without results | for-you, trending, best-sellers, new | 1 |

Search and category pages also have the order "Recommended for you". It only puts matching products in order and never adds or drops one. It is not the default.

## Guests and accounts

A guest is known by the cookie `__Host-store_visitor` (random, `HttpOnly`, 180 days). Only its SHA-256 is stored. When the shopper signs in, the guest profile becomes the account's, or is added to it and deleted, inside the sign-in transaction. If that fails, the sign-in still succeeds. After signing out the browser starts as a new guest. Past orders of a customer count as bought even without any activity.

## Privacy

- Kept: ids of products and categories, search words, brands and options, times. Never names, addresses, contact or payment details, or client addresses.
- Browsers that send Global Privacy Control or Do Not Track are not tracked at all.
- Every shopper, guest or not, has a switch on the home page (and customers also on their details page). Turning it off deletes what was kept.
- Events are deleted after 90 days, profiles after 180 days without a visit.
- Tracking is on until the shopper turns it off. The store has no consent banner. **A store whose law asks for consent first (for example in the EU) must add one before using this.**
- A shopper's answers are sent with `Cache-Control: private, no-store`. No endpoint takes a shopper's id. Row-level security separates stores.
- The worker can read which products an order had and when, but not who ordered, and not the interests (column grants in migration `0031_recommendations`).

## Endpoints

| Endpoint | |
| --- | --- |
| `POST /api/v1/store/activity` | Up to 20 events. 204 also when tracking is off. 240 requests a minute and 120 new profiles an hour per address. |
| `GET /api/v1/store/activity` | Whether suggestions are personal, and whether anything is kept. |
| `PUT /api/v1/store/activity` | `{ personalised }`. `false` also deletes. |
| `DELETE /api/v1/store/activity` | Deletes what is kept. |
| `GET /api/v1/store/recommendations?placement=…&product=…` | The lists of one place, without repeats. 300 requests a minute per address. |
| `GET /api/v1/store/recommendations/{strategy}?product=…&limit=…` | One list, up to 24 products. |
| `GET /api/v1/admin/recommendations/performance?days=…` | Needs `orders:read`. |

## Caching and failure

Each api process keeps the catalog index until the catalog changes, the worker's figures for 5 minutes, and scored lists per shopper until their profile changes, for at most 5 minutes. **Stock is read from the database on every request.** Several api processes each have their own copy, which only costs memory.

If the recommendations fail, product pages and listings are served without them, the lists are missing, and checkout is not affected.

## Measuring

The dashboard counts products shown, opened, added to the bag (within 24 hours of the click) and bought (within 7 days). The last click on the same product by the same shopper gets the sale, and cancelled orders are taken out. **This is attribution, not extra revenue**: some shoppers would have bought the product anyway. Only a test that withholds suggestions from some shoppers could measure the difference; none is built.

Speed with 10,000 products, 100,000 orders, 20,000 profiles and 500,000 events, on a 12-core developer machine with the test client in the same process (20 December 2026):

| Request | p50 | p95 |
| --- | --- | --- |
| Home lists, kept | 18 ms | 30 ms |
| Home lists, not kept yet | 55 ms | 96 ms |
| Home lists, kept, 10 at once | 62 ms | 81 ms |
| Product lists, not kept yet | 46 ms | 67 ms |
| Recording three events | 6 ms | 15 ms |
| Product page with similar products | 24 ms | 39 ms |

The first request after a start took 264 ms, and a full worker round 1.5 seconds. Repeat with `RECOMMENDATIONS_VOLUME=1 bunx vitest run --silent=false test/recommendations/volume.test.ts` in `apps/api`. It has not been measured on a small server or under sustained load.

## Adding machine learning later

Events keep what was shown, where, by which strategy, and what followed, which is the training data a model would need. A model would replace `rank()` or add a strategy; picking, stock, variety and privacy stay the same.
