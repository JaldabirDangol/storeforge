# Backend modules and dependencies

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 4. Backend module dependency diagram

Dependencies point one way: business modules depend on the platform layer and on modules below them, never sideways or upward. Twenty-three suggested modules collapse into twelve business modules on a shared platform layer.

*Diagram: Dependencies point down; only checkout orchestrates (API module dependencies · 12 business modules on one platform layer)*

```mermaid
flowchart TB
  subgraph business["12 business modules"]
    checkout["checkout<br/>only orchestrator, nothing calls it"]
    orders["orders"]
    cart["cart"]
    catalog["catalog<br/>pricing"]
    discounts["discounts"]
    shipping["shipping"]
    inventory["inventory"]
    payments["payments"]
    customers["customers"]
    notifications["notifications"]
    analytics["analytics"]
    settings["settings"]
  end
  platform["Platform layer, knows nothing about commerce<br/>config · db · tenancy · auth · access · audit · jobs · storage · mail · http"]
  checkout --> cart
  checkout --> catalog
  checkout --> discounts
  checkout --> shipping
  checkout --> inventory
  checkout --> payments
  checkout -->|"hands a finished order"| orders
  orders --> payments
  orders --> inventory
  orders --> customers
  orders -.->|"outbox events"| notifications
  orders -.->|"outbox events"| analytics
  business --> platform
```

Checkout calls the modules below it; orders reaches payments, inventory and customers directly, and tells notifications and analytics about changes only through outbox events.

Rules that keep it acyclic:

- **Platform layer** (`config`, `db`, `tenancy`, `auth`, `access`, `audit`, `jobs`, `storage`, `mail`, `http`) knows nothing about commerce.
- **Checkout is the only orchestrator.** It calls cart, catalog pricing, discounts, shipping, inventory and payments, then hands a finished order to orders. Nothing calls checkout.
- **Side effects flow through events.** Orders emits `order.placed`, `order.cancelled`, `payment.confirmed` into the outbox; notifications, analytics counters and low-stock alerts subscribe. That keeps notifications from importing orders and orders from importing notifications.
- **Future modules plug in at the same level.** A restaurant module would add `menus`, `tables` and `restaurant-orders`, depend on catalog and payments, and register itself through a `ModuleDefinition` (key, permissions it declares, navigation entries, settings schema). The `tenant_module` table switches it on per business. No dynamic code loading.
- CI runs a dependency check (dependency-cruiser or ESLint boundaries) that fails on cycles or on imports into another module’s internals.

**Built so far: `mail` and the worker (Phase 1b).** `apps/api/src/platform/mail` renders plain-text mail, sends it over SMTP (nodemailer) and runs the outbox delivery loop. The worker entry (`dist/worker.js`, same image as the api) connects as `app_worker`, reads only its own settings (`DATABASE_URL`, `SMTP_*`; no auth secret) and runs that loop. The api never sends mail itself: auth mail goes into the outbox through the `AuthMailer` port in `platform/auth`. The outbox table and its access rules are in [database.md](database.md#outbox-built-in-phase-1b). A general `jobs` module (low-stock alerts, cleanup, webhook retries) does not exist yet; it should reuse the same claim pattern.



**Built: `payments`** (`apps/api/src/modules/payments`): Khalti, eSewa and refunds. Unlike the diagram, payments depends on orders (to cancel an unpaid one), not the reverse; checkout and returns use it. The worker only schedules reconciliation by calling the api, which alone holds the provider secrets. Late payments: a closed attempt with a provider reference is asked about for `LATE_PAYMENT_WINDOW_DAYS` (7) after it expired, every 5 minutes on the first day and hourly after, and never reopened when its order is cancelled; money found there completes the attempt under the order lock and records one refund (reason `Paid after the order was cancelled`), which the dashboard overview lists as "Needs refund". Beyond the window only a staff re-check finds it.

**Built so far: `notifications`, order mail (Phase 2, task 26).** `apps/api/src/modules/notifications` holds the shopper's order mail. Checkout and orders call `queueOrderMail(tx, tenantId, orderId, kind)` inside the transaction that changes the order; it copies the order into an outbox row, which is the "outbox event" of the diagram above. The worker renders those rows with `renderOrderMail` (plain text, fixed templates) through `renderOutboxMail`, which hands every other kind to the platform's `renderMail`, so `platform/mail` still knows nothing about orders. Seven mails: order received (with the 30-day status link), confirmed, out for delivery (courier and tracking number), new delivery details (only when they changed), delivered, cancelled (never with the staff reason) and payment received. Staff notes send nothing. Later status mail has no status link, because only a hash of the link's token is stored; it points the shopper to the confirmation mail.

**Built so far: `storage` (Phase 2, task 17).** `apps/api/src/platform/storage` is the file storage every module uses: `StorageService` (`put`, `open`, `remove` by key) over a driver, today the `disk` driver on the `media` volume (`STORAGE_DRIVER=disk`, `MEDIA_DIR`). Keys are validated (lower-case segments, no dots but the extension, no `..`) and made by the server, and the disk driver checks the resolved path stays inside the root and writes through a temporary file. An S3-compatible driver would implement the same three calls; it is not built (the RustFS container in `compose.dev.yml` is unused until then). `image-pipeline.ts` in the same folder turns an upload into re-encoded WebP and AVIF sizes (sharp); the settings logo (task 28) reuses both, with the shared upload handling in `upload.ts`.

**Built so far: `catalog` (Phase 2, task 16, API half; images task 17).** `apps/api/src/modules/catalog` holds categories, products, options and variants behind `/api/v1/admin/categories` and `/api/v1/admin/products` (endpoints in [conventions.md](../api/conventions.md#catalog-as-built-phase-2-task-16)). Its public facade is `CatalogService`, exported from `modules/catalog/index.ts`: other modules call it and never import the catalog's tables, services or controllers. `headerCategories(tenantId)` fills the `categories` field of `GET /api/v1/store/storefront` (published top-level categories, at most 8, as `/c/{slug}` links), and `publishedImages(tenantId, productIds)` returns the pictures of published products with same-host `srcset` paths. It also gives the inventory module the variant read model (`variantInfos`, `listVariantInfos`: title, SKU and option label, no prices). Prices, stock checks and the product reads the cart and checkout need (tasks 19 to 21) will be added to the same facade. The module-boundary lint rule listed above is not in place yet; the boundary holds by convention and review.

**Built so far: `inventory` (Phase 2, task 18, API half).** `apps/api/src/modules/inventory` holds stock per variant and its history behind `/api/v1/admin/inventory` (endpoints in [conventions.md](../api/conventions.md#inventory-as-built-phase-2-task-18)). It depends only on the catalog facade: `CatalogService.variantInfos` and `listVariantInfos` give it the product title, SKU and option label of a variant, and nothing else of the catalog. Its public facade is `InventoryService`, exported from `modules/inventory/index.ts`. Besides the admin methods it offers what checkout and orders (tasks 21 and 23) will call, all taking the caller's open `TenantTx` so the stock change commits or rolls back with the order:

- `available(tx, variantIds)`: units on hand per variant (0 when unstocked), for the cart's stock check.
- `decrement(tx, tenantId, lines, { type: 'order', id })`: the reservation. One conditional update per line (`available >= qty`) in variant id order, so concurrent orders cannot deadlock and the last unit goes to one buyer; writes an `order_placed` movement per line. If any line is short it throws 409 `INSUFFICIENT_STOCK` with one `lines[i].quantity` error per short line, and the caller must let its transaction roll back (earlier lines of the same call are undone with it).
- `restock(tx, tenantId, lines, { type: 'order', id })`: the cancel path; writes `order_cancelled` movements.

There is no separate reserve step (see [database.md](database.md#inventory-api-built-in-phase-2-roadmap-task-18)). Checkout is the only module expected to call `decrement`; orders calls `restock`.

**Built so far: `cart` (Phase 2, task 20, API half).** `apps/api/src/modules/cart` holds guest carts behind `/api/v1/store/cart` (endpoints in [conventions.md](../api/conventions.md#cart-as-built-phase-2-task-20-api-half)). It reads variants through `CatalogService.sellableVariants` (published products only, with current prices) and `publishedImages`, and stock through `InventoryService.available`; it reserves nothing. Its facade is `CartService`; checkout (task 21) will add to it what it needs. Delivery charges are not part of the cart: the diagram gives `cart` no dependency on shipping.

**Built so far: `discounts` (Phase 2, task 29).** `apps/api/src/modules/discounts`, behind `/api/v1/admin/discounts` (endpoints in [conventions.md](../api/conventions.md#discount-codes-as-built-phase-2-task-29)). `evaluate.ts` is the pure rule. The public facade `DiscountsService` offers cart and checkout two methods, both on the caller's open tenant `TenantTx`:

- `quote(tx, code, { subtotal, currency })`: what the code would take off now; reserves nothing. A public endpoint using it must rate limit, or codes can be guessed.
- `redeem(tx, tenantId, { code, orderId, subtotal, currency })`: re-checks under a row lock, counts the use and records the redemption; throws 422 `DISCOUNT_NOT_APPLICABLE`, and the caller's transaction must roll back.

Checkout computes `subtotal` from its own prices, never from the client. The cart and checkout do not call these yet.

**Built so far: `storefront` pages (Phase 2, task 19).** `apps/api/src/modules/storefront` serves the public page endpoints under `/api/v1/store` (see [conventions.md](../api/conventions.md#storefront-pages-as-built-phase-2-task-19)). It owns no tables and reads only through facades: `CatalogService` (published categories, listings, facets, product, images, slugs), `InventoryService` (`available`, and the new `inStockVariantIds`) and `SettingsService` (`publicTheme`, and the new `publicDelivery`).

**Built so far: `settings` (Phase 2, task 28, API half).** `apps/api/src/modules/settings` holds the business settings, the storefront theme inputs and the delivery zones behind `/api/v1/admin/settings` and `/api/v1/admin/shipping-zones` (endpoints in [conventions.md](../api/conventions.md#store-settings-as-built-phase-2-task-28-api-half)). Its public facade is `SettingsService.publicTheme(tenantId)`, which the `storefront` module uses for `logoUrl`, `brandColor`, `headingFont` and the computed `theme` of `GET /api/v1/store/storefront`. The shipping rates are read by checkout (task 21) through a facade added then.

**Built so far: `customers` (Phase 2, task 22, API half).** `apps/api/src/modules/customers` holds shopper sign-in by emailed code, sessions and the profile under `/api/v1/store/auth` and `/api/v1/store/me` ([authentication.md](../security/authentication.md#phase-2-shopper-accounts-as-built-roadmap-task-22-api-half)). Its public facade is `ShopperSessions`, `@ShopperRoute()`/`@CurrentShopper()` and `ShopperSignInHooks`; it knows nothing about carts or orders, which register their sign-in work with it. Staff-facing customer lists (task 25) and saved addresses are not built.

**Built so far: `search`.** `apps/api/src/modules/search` owns the synonyms and the search counts behind `/api/v1/admin/search`. Its facade is `SearchService`, which `storefront` uses to widen a query, count it and offer popular ones. The matching itself is part of `catalog` (`search-match.ts`).

**Built so far: `recommendations`.** `apps/api/src/modules/recommendations` keeps shoppers' activity and picks products from it ([recommendations.md](recommendations.md)). It reads through the facades of `catalog` (`publishedIndex`, `variantOptions`, `productNames`), `inventory` (`available`), `orders` (`sales.ts`), `customers` (sign-in hook, sessions) and `settings`, and returns product ids; `storefront` makes the cards. Its facade is `RecommendationsService` and `ActivityService`. Checkout calls `ActivityService.purchased` after an order is placed, without waiting for it. The worker runs `SignalsWorker` beside the outbox.

## Returns

`modules/returns` owns return requests, their photos, the return policy and per-product eligibility. It uses inventory (restock), customers (shopper routes) and notifications (mail); checkout calls it for the guest order link and for account deletion.

- A return is `requested`, then `approved` or `rejected`, then `received` (each item restocked or written off) and `completed` with a refund amount, which may be 0. The shopper can cancel before it is received.
- Every step locks the order row, so steps on one order run one after the other.
- A refund of a return is a row of `refund` with `return_id`, sent by hand like a cancellation refund. `modules/returns/refunds.ts` is where a payment provider's refund would plug in.
- The most that can be refunded is what was paid for the returned units after their share of the discount, plus the delivery charge not yet given back, never more than is left of the payment.
- Returns are off until the store turns them on. Whether a line can be returned is copied onto `order_line` when it is bought.
- Return and review photos are re-encoded to one WebP file. Return photos are served to staff only; review photos are public while the review is shown.
- The sales report and the overview subtract refunds (of returns, and parts staff gave back) from revenue, on the day the order was placed. Profit on goods also leaves out the cost of units put back into stock. Best and worst sellers still count returned units.


## Promotions

`modules/promotions` owns automatic offers and the price evaluation. `evaluate.ts` is the pure rules; `PricingService` loads what is running, applies the discount code through `discounts`, asks other `DiscountSources`, and at checkout counts what was used (`record`) and gives it back on cancel (`releaseOffers`, then `releaseDiscounts`). Cart, checkout, orders and storefront use it; it depends on `catalog` and `discounts` only, and reads the `order` table to count a customer's earlier orders.

A new discount source (loyalty points, referral credit) implements `DiscountSource` and calls `DiscountSources.register` when its module starts.

Checkout locks offers with a stock or customer limit first, then takes stock, then locks the discount code. Cancelling follows the same order.

## Loyalty

`modules/loyalty` owns points and referrals. Points are spent as a `DiscountSource` of the price evaluation (kind `loyalty`): after offers and the code, part of the order's discount and of each line's share, given back by `releaseDiscounts` on cancel. Checkout also calls `quoteLoyalty` and `recordLoyalty`; `requestRefund` and finishing a return call `syncLoyalty` in their transaction. The module imports `customers` and `promotions`.

- Tables: `loyalty_program`, `loyalty_account`, `loyalty_entry` (ledger), `loyalty_order` (what an order will earn, fixed when placed) and `referral`.
- Every ledger change holds the account row lock, so two orders cannot spend the same points.
- There is no timer: what has become due or expired is written when the account is next read or spent from, with dates computed from the delivery, so reading late changes nothing.
- The goods refunded decide what is taken back: a return's refund counts up to the value of its items, any other refund in full. An order paid wholly without money goes by the returned units.
- Address matching in referrals is by the written address, so two households that write only a ward number can be taken for one; that costs them the reward, never the order.

