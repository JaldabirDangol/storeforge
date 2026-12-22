# API design conventions

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 5. API design conventions

One REST API at `/api/v1`, split into audiences by path and host so each gets its own auth and rate limits, with one error shape and cursor pagination everywhere.

| Path prefix | Audience | Auth | Tenant comes from |
| --- | --- | --- | --- |
| `/api/v1/auth/*` | Staff sign-in, sign-up, verification, reset: cookie sessions on the dashboard host, bearer sign-in for the staff app on the api host | Better Auth handler | n/a |
| `/api/v1/admin/*` | Dashboard (on the dashboard host) and staff mobile app (on the api host) | Staff session cookie on the dashboard host; bearer token on the api host, where cookies are stripped | Active organization, checked against `member` |
| `/api/v1/store/*` | Storefront and shopper mobile app | Optional customer session (`__Host-store_session` cookie on store hosts, bearer token on the api host); guest cart token | Request host (`tenant_domain`) on store hosts; on the api host, `X-Store-Id`, checked against the shopper token and verified as a published store |
| `/api/v1/integrations/*` | Third-party systems, api host only | API key (`Authorization: Bearer sk_...`) | The key’s tenant |
| `/api/v1/webhooks/{provider}` | Payment gateways, api host only | Provider signature, no session | Payment record lookup |

**Resources and verbs**

- Plural nouns, kebab-case: `/admin/products`, `/admin/products/{id}/variants`, `/admin/orders/{id}/cancel` (actions that change state with side effects are `POST` sub-resources, not `PATCH status`).
- `GET` list, `GET /{id}`, `POST` create, `PATCH` partial update, `DELETE` archive. JSON in camelCase; database stays snake\_case.
- Money as `{ "amount": 125000, "currency": "NPR" }` in minor units. Dates as ISO 8601 UTC strings.

**Lists**

- Cursor pagination: `?limit=25&cursor=...`, response `{ "data": [...], "page": { "nextCursor": "...", "hasMore": true } }`. Maximum `limit` 100.
- Filters as plain query params (`?status=paid&createdFrom=2026-12-01`), sort as `?sort=-createdAt`. Each list endpoint declares an allowlist of filter and sort fields in its Zod schema.

**Errors** (RFC 9457 problem details)

```json
{
  "type": "https://docs.example.com/errors/insufficient-stock",
  "title": "Not enough stock",
  "status": 409,
  "code": "INSUFFICIENT_STOCK",
  "detail": "Only 2 left of Blue / M",
  "errors": [{ "path": "items[0].quantity", "code": "too_big" }],
  "requestId": "01JF..."
}
```

Stack traces and SQL never leave the server; `requestId` ties the response to the log line.

**Safety and stability**

- `Idempotency-Key` header required on `POST /store/checkout`, payment and refund endpoints. The key, a hash of the body and the stored response live in `idempotency_key` for 24 hours; a repeat returns the stored response, a repeat with a different body returns 422.
- `ETag` / `If-Match` on product and settings updates to stop two staff members overwriting each other.
- Versioning: additive changes stay in v1; breaking changes go to `/api/v2` with at least six months of overlap. The OpenAPI file is committed and CI fails on an unannounced breaking diff.
- OpenAPI 3.1 generated from the Zod contracts, served at `/api/v1/docs` (staff-only in production) and published as a static file with each release.
- Rate limits per audience: auth endpoints strict per IP and per account, `/store` moderate per IP, `/admin` per user, `/integrations` per key. Limits are stored in PostgreSQL at first (a small counter table), moved to Redis only if measured load needs it.

**General limits as built** (`platform/rate-limit/api-rate-limit.guard.ts`), per minute, on top of the stricter limits of single routes (cart, checkout, sign-in):

| What | Counted per | Default | Setting |
| --- | --- | --- | --- |
| `/admin/*` | signed-in staff member (a request without a session is refused first and not counted) | 600 | `RATE_LIMIT_ADMIN_PER_MINUTE` |
| `/store/*` | client address | 600 | `RATE_LIMIT_STORE_PER_MINUTE` |
| `/store/media/*`, `/store/logo/*` | client address, counted apart | 5 times the store limit | follows it |

Over the limit: 429 `RATE_LIMITED` with `Retry-After`. The web server passes the visitor's address on in `X-Forwarded-For` for server-rendered pages. Request bodies are limited to 1 MiB at Caddy and in the api; only `POST /admin/products/{id}/images` and `POST /admin/settings/theme/logo` take up to 11 MB.


### As built (Phase 1b, roadmap task 11)

What the plan above left open, and where the code settles it. Code: `apps/api/src/platform/` (`http/`, `logging/`, `idempotency/`), `packages/contracts/src/`, `packages/db/src/idempotency.ts`.

**Validation**

- Every route argument declared with `@Body({ schema })`, `@Query({ schema })` or `@Param(name, { schema })` is parsed by the global Zod pipe. Failure is **422** `VALIDATION_FAILED` with one `errors[]` entry per field (`path` like `items[0].quantity`, `code` from Zod). Malformed JSON stays **400** `BAD_REQUEST`; a body over 1 MB is **413**.
- A NUL byte anywhere in a body, query or path value is a 422 (`invalid_string`; on `/api/v1/auth/*` a 400), and a cursor holding one, or an integer past what its column holds, is `INVALID_CURSOR`. The api cancels any statement that runs longer than 10 s (the worker: 30 s).
- Unknown fields are rejected, not stripped: any key in the body or query that the schema does not declare, at any depth, is a 422 with `code: "unrecognized_keys"` at that key's path. This covers mass assignment (`tenantId`, `role`, `status`) and unknown filter params. A schema that really takes free-form keys says so with `z.looseObject`. Request schemas must not rename keys in a transform.

**Lists**

- `PageQuery` (`limit` 1 to 100, default 25, `cursor` up to 512 characters) plus `sortParam([...fields], default)` from `@storeforge/contracts`: `?sort=field` ascending, `?sort=-field` descending, anything off the allowlist is a 422.
- Cursors are opaque base64url JSON holding a version, the list's scope (for example `admin.orders`) and the keyset values of the last row. `cursorCodec(scope, keySchema)` encodes and checks them; a malformed cursor, an edited one or one from another list is **422** `INVALID_CURSOR`. They are not signed: they hold only values the client has seen, and RLS limits any query to the caller's tenant. `buildPage(rows, limit, keyOf, codec)` takes rows fetched with `limit + 1` and returns `{ data, page: { nextCursor, hasMore } }`.

**Idempotency keys**

- Mark the route `@Idempotent()`. The route must run with a tenant set (`setRequestTenant`); otherwise it fails closed with a 500.
- `Idempotency-Key`: 1 to 255 visible ASCII characters, UUID recommended. Missing: **400** `IDEMPOTENCY_KEY_REQUIRED` (this settles the "exact status" left open in `SEC-INPUT-07`); malformed: **400** `IDEMPOTENCY_KEY_INVALID`. Status codes follow the IETF `Idempotency-Key` header draft.
- The key is stored per tenant in `app.idempotency_key` (RLS enabled and forced) with a SHA-256 of method, URL and the body as canonical JSON (keys sorted), so whitespace and key order do not matter but another endpoint or resource id does.
- A repeat of a completed request returns the stored status and body, byte for byte, with `Idempotent-Replayed: true`, and the handler does not run. Same key with a different method, URL or body: **422** `IDEMPOTENCY_KEY_REUSED`. Same key while the first request still runs: **409** `IDEMPOTENCY_KEY_IN_PROGRESS` with `Retry-After: 1`.
- Only successful responses are stored. If validation or the handler fails, the key is released and the client may retry with it.
- Keys live 24 hours from the first request, then the next request with that key starts fresh. A claim whose process died is taken over by the same request after 5 minutes.
- The claim is its own short transaction, separate from the handler's. Checkout (task 21) still writes the order in one transaction; if it needs the key and the order to commit together, it can call `IdempotencyService` itself inside that work.

**Request ids and logs**

- `X-Request-Id`: an incoming value of 8 to 64 characters from `[A-Za-z0-9._:-]` is kept, anything else is replaced with a UUID. It is echoed on every response and is the `requestId` of every problem body.
- Logs are one JSON object per line on stdout: `time`, `level`, `context`, `msg`, `requestId`, `tenantId` (once the tenancy layer sets it), plus any fields passed as an object. One `request completed` line per request with method, path (no query string), status and duration. Successful health probes are not logged. Headers and bodies are never logged.
- Every log entry is redacted before it is written: values under names such as password, token, secret, cookie, authorization, session, code, otp, api key, hash, signature, email, phone and address become `[REDACTED]`, and free text is searched for bearer tokens, `sk_` keys, credentials in URLs, `__Host-`/`__Secure-` cookies, `token=`/`password=` pairs, emails and phone numbers.
- Unexpected errors are logged at `error` with message and stack (redacted), under the request's `requestId`. The response is a bare 500 problem.

**OpenAPI**

- `apps/api/openapi.json` is generated (`bun run openapi:emit`) and committed. A test fails when it differs from what the routes and contracts produce, so any API change, breaking or not, shows up in review. `@Idempotent()` adds the required `Idempotency-Key` header and the 409 and 422 responses to the route's document.


### Catalog (as built, Phase 2, task 16)

Code: `apps/api/src/modules/catalog`, contracts in `packages/contracts/src/catalog.ts`. All routes need a staff session; reads need `products:read`, everything else `products:write` (owner, admin and manager have both; staff neither). Categories use the product permissions because no separate permission exists. Another business's id is a 404 on every route.

| Method and path | Permission | Notes |
| --- | --- | --- |
| `GET /admin/categories` | `products:read` | `?sort=position\|name\|createdAt` (default `position`), `parentId` (a category id or `none`), `published`, `q`; cursor pagination |
| `POST /admin/categories` | `products:write` | slug made from the name when omitted; `parentId` must be a top-level category of this store |
| `GET`, `PATCH`, `DELETE /admin/categories/{id}` | read, write, write | `DELETE` removes the category and its product links, 409 `CATEGORY_HAS_CHILDREN` if it has subcategories |
| `POST /admin/categories/{id}/publish`, `/unpublish` | `products:write` | idempotent |
| `GET /admin/products` | `products:read` | `?sort=createdAt\|updatedAt\|title` (default `-createdAt`), `status`, `categoryId`, `q` (title contains); archived products only with `status=archived`; rows carry `variantCount`, `priceFrom`, `priceTo` |
| `POST /admin/products` | `products:write` | the product, its options, variants and category links in one transaction, as a `draft` |
| `GET /admin/products/{id}` | `products:read` | with options, variants (and their option values) and `categoryIds`; `ETag` header |
| `PATCH /admin/products/{id}` | `products:write` | title, slug, description, SEO fields, `categoryIds` (the complete list); `If-Match` honoured |
| `POST /admin/products/{id}/publish`, `/unpublish` | `products:write` | repeating changes nothing, not even the version; both also restore an archived product |
| `DELETE /admin/products/{id}` | `products:write` | archives (204); the slug stays reserved |
| `GET`, `POST /admin/products/{id}/variants` | read, write | add a variant: one value for every option |
| `PATCH`, `DELETE /admin/products/{id}/variants/{variantId}` | `products:write` | `DELETE` refuses the last variant (409 `LAST_VARIANT`) |
| `PATCH /admin/products/{id}/options/{optionId}` | `products:write` | rename, or replace the list of values; a value a variant uses cannot be removed (409 `OPTION_VALUE_IN_USE`) |

Settled here:

- **Prices** are `{ amount, currency }` with a whole, non-negative `amount` in minor units. The currency must equal the store's (`tenant_settings.currency`), otherwise 422 `CURRENCY_MISMATCH`. A compare-at price must be above the price and in the same currency.
- **Slugs** are unique per business (409 `SLUG_TAKEN`). When a create request has none, the api makes one from the title or name and appends `-2`, `-3`, ... until it is free.
- **ETag and `If-Match`** apply to the product and everything below it: the `version` number is the ETag (`"3"`). `GET` and every product write send it. A write with an `If-Match` that does not match answers **412** `PRECONDITION_FAILED` and changes nothing; without the header the write is unconditional, so a client that wants lost-update protection must send it. Concurrent writes to one product are serialised by a row lock.
- **Constraint failures** found only by the database (a SKU or slug taken at the same moment) are mapped to the same 409 codes; the whole transaction rolls back.
- **Unknown or other-store ids inside a body** (`categoryIds`, `parentId`) are 422 (`UNKNOWN_CATEGORY`, `INVALID_PARENT`) with the path of the offending entry; ids in the URL are 404.
- **Audit**: each write adds an `audit_log` row in the same transaction.
- Products and categories have no `Idempotency-Key` requirement (the convention asks for it on checkout, payment and refund endpoints only).

### Product images (as built, Phase 2, task 17)

Code: `apps/api/src/modules/catalog` (`images.*`, `media.controller.ts`, `image-store.ts`), the storage service and image pipeline in `apps/api/src/platform/storage`, table `product_image` (migration `0010`). Reads need `products:read`, everything else `products:write`. Another store's product or image id is a 404; an image addressed through a product it does not belong to is a 404 too.

| Method and path | Permission | Notes |
| --- | --- | --- |
| `GET /admin/products/{id}/images` | `products:read` | the gallery in order |
| `POST /admin/products/{id}/images` | `products:write` | `multipart/form-data`: field `file` (required) and `altText` (optional, up to 300 characters). 201 with the image and the product's new `ETag`. 413 above 10 MB, 422 for a file that is not a JPEG, PNG, WebP or AVIF, for an image over 40 million pixels or 20 000 px on a side, and for a missing `file`; 409 `IMAGE_LIMIT_REACHED` at 20 images |
| `PUT /admin/products/{id}/images/order` | `products:write` | `{ imageIds }`: every image of the product exactly once, in the new order (422 `IMAGE_ORDER_MISMATCH` otherwise) |
| `PATCH /admin/products/{id}/images/{imageId}` | `products:write` | `{ altText }`; an empty string clears it |
| `DELETE /admin/products/{id}/images/{imageId}` | `products:write` | removes the row and the files (204) |
| `GET /admin/media/{assetKey}/{file}` | `products:read` | the dashboard's preview of any image of the store, drafts included |
| `GET /store/media/{assetKey}/{file}` | public, store host | only while the product is published; `Cache-Control: public, max-age=300` |

Settled here:

- **What is stored.** The upload is never kept. The type is decided by its first bytes (never by the name or the declared content type; SVG, GIF, HTML, PDF and executables are refused), it is decoded within a pixel budget, turned upright by its EXIF orientation and re-encoded as **WebP and AVIF at up to four widths** (320, 640, 1024 and 1600 px, never larger than the source; a smaller image gets its own width). EXIF, GPS, ICC and XMP blocks and anything appended after the image do not survive. Files are named `w{width}.{webp|avif}` and stored as `{tenantId}/product-images/{assetKey}/…`, where `assetKey` is 128 random bits; the uploaded file name is never used.
- **Serving.** The URL carries the random `assetKey` and a file name that must be one the image was generated with; neither ever becomes a path by itself. Responses carry `Content-Type` (`image/webp` or `image/avif`), `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. The product response lists each image's files as dashboard paths (`/api/v1/admin/media/...`); the storefront builds `/api/v1/store/media/...` URLs from `assetKey` (or asks `CatalogService.publishedImages`, which returns them ready for a `srcset`).
- **Product representation.** `Product.images` is the gallery. Every image change raises the product's `version` (ETag) and honours `If-Match`, like the other product parts. Position 0 is the main image.
- **Limits.** 10 MB per file (also at Caddy), 20 images per product, two images processed at the same time per api process. Processing runs in the request, not in the worker.
- **Audit**: `image.add`, `image.update`, `image.reorder` and `image.delete` rows on the product, in the same transaction.

### Inventory (as built, Phase 2, task 18)

Code: `apps/api/src/modules/inventory`, contracts in `packages/contracts/src/inventory.ts`. Every route needs a staff session and `inventory:adjust`, for reads too: a staff member has `inventory:adjust` but not `products:read`, and must be able to see the stock they change. Owner, admin, manager and staff all hold it today. Another business's variant id is a 404 on every route.

| Method and path | Notes |
| --- | --- |
| `GET /admin/inventory` | stock of every variant of non-archived products; `?q=` (product title or SKU contains), `?productId=`, `?limit`, `?cursor`. Rows carry `variantId`, `productId`, `productTitle`, `variantLabel` (`M / Red`, null for a simple product), `sku`, `available`, `updatedAt` (null if never stocked). Ordered by product creation, then variant position; it has no sort parameter |
| `GET /admin/inventory/variants/{variantId}` | one stock row |
| `POST /admin/inventory/variants/{variantId}/adjustments` | body `{ delta \| quantity, reason, note? }`: send exactly one of `delta` (whole number, not 0, positive adds, negative removes) or `quantity` (counted total, 0 or more). `reason` is one of `received`, `recount`, `damaged`, `lost`, `returned`, `correction`, `other`; `note` up to 500 characters. 201 with `{ stock, movement }` |
| `GET /admin/inventory/variants/{variantId}/movements` | the history, newest first, cursor pagination |

Settled here:

- **Never below zero.** Removing more than is there is 409 `INSUFFICIENT_STOCK` and changes nothing (no history, no audit row). A change that would pass 1,000,000,000 is the same 409; a `delta` or `quantity` beyond that is a 422.
- **`quantity` equal to the current stock** is 422 `NO_CHANGE`, because a ledger row needs a non-zero delta. A `quantity` adjustment is recorded as the delta it made.
- **No lost updates.** Concurrent adjustments of one variant all apply: the tests run 15 parallel additions (all land, 15 distinct balances), 5 parallel removals of the last unit (one wins, four get 409) and a mixed batch (exact sum).
- **Staff cannot write `order_placed` or `order_cancelled`**; those reasons are for the orders flow and are refused in the body (422).
- **Audit:** each adjustment adds an `inventory.adjust` row (`entity_type` `variant`) in the same transaction; the ledger row names the actor.
- **No `Idempotency-Key`, no `ETag`:** an adjustment is a relative change recorded in the ledger, and a client that retries sees the new row in the history. Add `@Idempotent()` if the dashboard needs blind retries.

### Store settings (as built, Phase 2, task 28, API half)

Code: `apps/api/src/modules/settings`, contracts in `packages/contracts/src/settings.ts`, theme engine in `packages/ui/src/lib/store-theme.ts` (`describeStoreTheme`, imported by the api as `@storeforge/ui/store-theme`). Every route needs a staff session and `settings:manage` (owner and admin; manager and staff get 403). Another business's id is a 404.

| Method and path | Notes |
| --- | --- |
| `GET`, `PATCH /admin/settings` | store name, contact email and phone, promo text, returns link, social links (at most 6), `bankTransferInstructions` (plain text, 2000 characters); `currency`, `timezone` and `locale` are returned but read only. `ETag` and `If-Match` (412 when stale). Links must be a path on the store or an https URL |
| `GET`, `PATCH /admin/settings/theme` | `logoRef`, `brandColor` (`#rrggbb`, stored lower-case), `headingFont` (one of `inter`, `fraunces`, `playfair-display`, `lora`, `space-grotesk`, `dm-serif-display`; null is Inter); a field sent as `null` is cleared. The response adds `tokens`, the computed accent family for light and dark with the measured contrast of each label. An unsaved theme is ETag `"0"` |
| `POST /admin/settings/theme/logo` | `multipart/form-data` with field `file`. Same checks and limits as a product image (content sniffing, 10 MB, re-encoded, EXIF dropped); only the smallest WebP is kept and it becomes the theme logo. 201 with the theme and its new `ETag`; `If-Match` honoured; the replaced file is deleted |
| `GET /admin/settings/theme/logo/{assetKey}/{file}` | the dashboard's preview of the current logo |
| `GET /store/logo/{assetKey}/{file}` | public, store host: only the current logo of that store, `Cache-Control: public, max-age=3600` |
| `GET`, `POST /admin/shipping-zones` | a zone is a name, a list of region names, a position, an active flag and its flat rates (at most 50 zones, 10 rates each) |
| `GET`, `PATCH`, `DELETE /admin/shipping-zones/{id}` | `PATCH` with `rates` sets the zone's full list: a rate with a known `id` is updated and keeps its id, one without an id is added, one left out is deleted. An id that is not a rate of this zone is 422 `UNKNOWN_RATE`. `DELETE` removes the zone and its rates |

Settled here:

- **Theme engine.** `describeStoreTheme(hex)` is a pure function (hex in, OKLCH strings and numbers out): hue kept, chroma clamped to 0.16, light accent lowered until white text reaches 4.5:1, dark accent raised until near-black text reaches 4.5:1, hover at L minus 0.05 (plus 0.05 in dark), `accent-subtle` at L 0.95 (0.28 in dark). `adjusted` says the accent differs from the merchant's colour; the original stays as `brand`, for banners and borders only. The engine never emits merchant text: every output value is built from numbers.
- **Public theme.** `GET /store/storefront` now also carries `headingFont` and `theme` (the `tokens` above, or null without a brand colour), and fills `logoUrl` and `brandColor` from the saved theme. The web app can render the CSS from `theme` without colour maths, or keep calling `storeThemeCss(brandColor)` from `@storeforge/ui`; both give the same values. Payment instructions, contact-only settings and ids are not part of it.
- **Logo.** `logoRef` is an https URL, a path on the store host, or `media/<assetKey>/<file>` written by the upload route. A PATCH may keep the current `media/` value or clear it, but naming any other is 422 `UNKNOWN_ASSET`. Files are stored under the store's own id (`{tenantId}/store-logo/…`), so a reference can never reach another store's file. The theme response adds `logoUrl` for the dashboard; the storefront's `logoUrl` is the public `/api/v1/store/logo/…` path.
- **Currency.** Settings need `settings:manage`, so `GET /admin/me` carries `business.currency` for every signed-in member (null before the store is set up).
- **Heading font files** are not served yet: the api publishes the key and the CSS stack (`HEADING_FONT_STACKS` in the contracts); the web app (task 14 follow-up) self-hosts the subsets.
- **Rates** are `{ amount, currency }` in minor units; the currency must equal the store's (422 `CURRENCY_MISMATCH`). A duplicate zone name is 409 `NAME_TAKEN`. Matching a shopper's district to a zone and picking a rate belongs to checkout (task 21).
- **Audit.** Each write adds an `audit_log` row (`settings.update`, `theme.update`, `shipping_zone.create`, `.update`, `.delete`). Settings rows hold the names of the changed fields only, never the values, so bank details stay out of the audit data.


### Cart (as built, Phase 2, task 20, API half)

Code: `apps/api/src/modules/cart`, contracts in `packages/contracts/src/cart.ts`. Public store-host routes; no storefront screens yet.

| Method and path | Notes |
| --- | --- |
| `GET /store/cart` | the cart, or an empty one with `expiresAt: null`; creates nothing |
| `POST /store/cart` | creates an empty cart, or returns the existing one (201 both ways) |
| `POST /store/cart/items` | `{ variantId, quantity? }`; adds to the line, creating the cart when needed |
| `PATCH /store/cart/items/{itemId}` | `{ quantity }` (1 to 999); lowering is always allowed |
| `DELETE /store/cart/items/{itemId}` | removes the line |

- **Response:** every call returns the whole `Cart` (lines, `itemCount`, `subtotal`, `readyForCheckout`, `expiresAt`), with `Cache-Control: no-store`. Prices are the catalog's current ones; no request field carries a price. Delivery and discounts are added at checkout.
- **Line status:** `ok`, `insufficient_stock` or `out_of_stock` (with `availableQuantity`), `unavailable` (unpublished, archived or deleted; no price, not in the subtotal).
- **Errors:** 404 for a variant that is not a published product of this store, and for a line or cart that is not the caller's; 409 `INSUFFICIENT_STOCK` or `ITEM_UNAVAILABLE`; 422 `CART_FULL` (50 different items); 429 `RATE_LIMITED` with `Retry-After`.
- **Identity:** `__Host-store_cart` cookie (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, 30 days, renewed by every change) holding 32 random bytes; only its SHA-256 is stored. A token the server did not issue is never adopted. On the api host the same token travels in the `X-Cart-Token` header instead (see [Shopper app on the api host](#shopper-app-on-the-api-host-as-built)).
- **Origin:** on every `@StoreRoute()` the allowed origin is the store's own, `https://<request host>`. State-changing requests need `Sec-Fetch-Site: same-origin`, or without that header a matching `Origin`. Without a cookie, a request with neither header is allowed (not a browser); one naming another origin is refused.
- **Limits:** per client address and store, 120 cart changes a minute and 60 new carts an hour, counted in `app.rate_limit`. Reads are not limited; the general `/store` limit is still open.
- **Server rendering:** a server-side call must pass the shopper's `Cookie` and `X-Forwarded-Host`. Changes are best called by the browser directly; a server function that proxies them must also pass `Origin`, `Sec-Fetch-Site` and the client address, and hand `Set-Cookie` back.
- **Audit:** shopper cart changes write no `audit_log` rows; the audit log records sensitive staff and account actions.

### Shopper accounts (as built, Phase 2, task 22)

`POST /store/auth/code`, `/verify`, `/logout`, `GET`, `PATCH /store/me` and `GET /store/me/orders` (see Checkout below), described in [authentication.md](../security/authentication.md#phase-2-shopper-accounts-as-built-roadmap-task-22-api-half). A wrong, used, replaced or expired code is one 400 `INVALID_OR_EXPIRED_CODE`; limits answer 429 `RATE_LIMITED` with `Retry-After`. No `Idempotency-Key` is needed.

### Shopper app on the api host (as built)

Code: `apps/api/src/platform/tenancy/store-tenant.guard.ts`, `modules/cart/cart-token.ts`, `modules/customers/shopper-push.controller.ts`, `modules/notifications/order-push.ts` and `push-delivery.ts`, `platform/push/`; contracts `CART_TOKEN_HEADER`, `STORE_ID_HEADER` (`checkout.ts`) and `push.ts`; migration `0048_shopper_push_tokens`. Tests: `apps/api/test/store/native-app.test.ts`, `push-tokens.test.ts`.

- **Store.** Every `/store/*` route also answers on `API_HOST` (never on the dashboard host). There `X-Store-Id`, the store's UUID, names the store: it needs a verified `tenant_domain` row, and in single mode must be the store of `STORE_HOST`. Missing, malformed or unknown is the same 404 `NOT_FOUND` as an unknown host. Cached like hosts (30 s, unknown ids 5 s). On a store host the header is ignored. Addresses the api builds (the payment return address, the status link in order mail) use the store's verified host (the oldest if it has several; single mode `STORE_HOST`), never the api host.
- **Session.** Sign in with `X-Client: native` (`POST /store/auth/verify`, `/auth/phone/verify`): `{ customer, token }`, no cookie. Then `Authorization: Bearer <token>`; another store's token is 401. `POST /store/auth/logout` with the bearer revokes it.
- **Cart.** Request header `X-Cart-Token` instead of the cookie (same 43-character base64url check; anything else is no cart) on the cart routes, `POST /store/checkout/quote`, `POST /store/checkout` and `POST /store/me/orders/{id}/reorder`. Every response that would set the cookie answers `X-Cart-Token` with the current token; one that would clear it (`GET /store/cart` for a cart that is gone or expired) answers it empty, meaning forget it. No cart cookie is read or set there.
- **Origin.** Native calls carry no cookie, `Origin` or `Sec-Fetch-Site` and pass the Origin check. A write that names an `Origin` (any page, the store's own included) or a `Sec-Fetch-Site` other than `same-origin` is 403 `ORIGIN_NOT_ALLOWED` there.
- **Paying.** `POST /store/orders/{id}/pay` (`X-Order-Token`) and `POST /store/me/orders/{id}/pay` work there. The provider gets `https://<store host>/api/v1/store/payments/{attemptId}/return`, which stays on the store host and answers 303 to `https://<store host>/orders/{orderId}?payment=<state>`. The app shows the provider's page in a WebView and closes it when it reaches that address.

| Method and path | Notes |
| --- | --- |
| `PUT /store/me/push-tokens` | signed-in shopper; `{ token, platform }`, an Expo token (`ExponentPushToken[...]` or `ExpoPushToken[...]`, at most 200 characters) and `ios` or `android`; 204. A token another account of this store registered moves to this one. At most 10 per shopper; the one registered longest ago goes first |
| `DELETE /store/me/push-tokens` | `{ token }`; 204, also when it was not registered. The app calls it before signing out |

- **Sending.** Off unless `PUSH_DRIVER=expo` (api and worker; [self-hosting](../deployment/self-hosting.md#shopper-app-push-notifications-optional)). The staff actions that send order texts (confirmed, shipped, delivered, cancelled) queue a `push-order` outbox row in the same transaction, only for an order of an account with a device. It holds the customer id and the notice: title `Order #1042 shipped`, a short body and `data: { orderId }`, no personal data. The worker looks the devices up when it sends, posts to Expo (at most 100 messages a request, `EXPO_ACCESS_TOKEN` as bearer when set), deletes tokens whose ticket says `DeviceNotRegistered` and logs other refusals. A failed request is retried with the outbox backoff. Push receipts are not fetched.
- **Table** `customer_push_token`: forced RLS, unique `(tenant_id, token)`, deleted with the account. `app_user` may SELECT, INSERT, DELETE and UPDATE `customer_id`, `platform`, `updated_at`; `app_worker` may SELECT the id, customer and token columns and DELETE.

### Discount codes (as built, Phase 2, task 29)

Code: `apps/api/src/modules/discounts`, contracts in `packages/contracts/src/discounts.ts`, dashboard screen `/admin/discounts`. Every route needs a staff session and the new permission `discounts:manage` (owner, admin and manager; staff get 403). Another business's id is a 404.

| Method and path | Notes |
| --- | --- |
| `GET /admin/discounts` | newest first, cursor pagination, `q` (code contains). Each row carries `usedCount` and `status` (`active`, `scheduled`, `expired`, `used_up`, `disabled`) |
| `POST /admin/discounts` | `{ code, type: 'percent'\|'fixed', percentOff \| amountOff, minimumOrder?, startsAt?, endsAt?, usageLimit?, active? }`; 409 `CODE_TAKEN` |
| `GET`, `PATCH /admin/discounts/{id}` | `PATCH` changes the fields sent; `null` clears `minimumOrder`, `startsAt`, `endsAt`, `usageLimit`; changing `type` needs the matching value |
| `DELETE /admin/discounts/{id}` | only a code no order used (204); otherwise 409 `DISCOUNT_IN_USE`, and `active: false` disables it |

Settled here:

- **Codes** are 3 to 32 letters, digits, `-` or `_`, stored upper-case, unique per business; matching ignores case.
- **Amounts.** The code applies to the item subtotal, never the delivery charge. A percentage is a whole number from 1 to 100 and is rounded down to a whole minor unit; a fixed amount takes off at most the subtotal. `amountOff` and `minimumOrder` must be in the store currency. A minimum is inclusive; the window includes `startsAt` and excludes `endsAt`.
- **Rules that span fields** (value for the type, currency, end after start, limit not below `usedCount`) are 422 `INVALID_DISCOUNT` with a path per field.
- **Refusal at checkout** is 422 `DISCOUNT_NOT_APPLICABLE` with `errors[0]` = `{ path: 'discountCode', code }`, where `code` is `unknown_code`, `disabled`, `not_started`, `expired`, `used_up`, `below_minimum`, `currency_mismatch` or `nothing_to_discount`.
- **Audit:** `discount.create`, `discount.update`, `discount.delete`, in the same transaction.
- No `ETag`: two staff editing one code is last write wins.


### Customers (as built, Phase 2, task 25)

Read only, permission `customers:read` (owner, admin, manager).

| Endpoint | Behaviour |
| --- | --- |
| `GET /admin/customers` | shopper accounts, newest first, cursor pagination, `q` (name, email, account or order phone). Each row carries `phone`, `district`, `orderCount`, `totalSpent`, `lastOrderAt`. Cancelled orders are not counted |
| `GET /admin/customers/{id}` | the same plus `lastAddress` (delivery address of the latest order) |
| `GET /admin/customers/{id}/orders` | newest first, cursor pagination |

A customer's orders are those on the account plus guest orders (no account) with the same email in any letter case, marked `guest: true`. An account exists only for a verified address. Guests who never signed in are not listed. Differences from [screens](../design/screens.md): no list filters or column sorting, and no saved addresses (none are stored yet). Export (`customers:export`) is not built.

### Checkout (as built, Phase 2, task 21)

Code: `apps/api/src/modules/checkout`, contracts in `packages/contracts/src/checkout.ts`, storefront pages `/checkout` and `/orders/{orderId}`. Store host only; guests and signed-in shoppers.

| Method and path | Notes |
| --- | --- |
| `POST /store/checkout/quote` | `{ province?, district?, rateId?, discountCode? }`; lines, delivery options, discount (or `discountError`), total, payment methods. Writes nothing |
| `POST /store/checkout` | `Idempotency-Key` required; address, `rateId`, `paymentMethod` (`cod`, `bank_transfer`), `discountCode?`, `expectedTotal?`; 201 `{ orderId, number, accessToken }` |
| `GET /store/orders/{orderId}` | token in the `X-Order-Token` header, valid 30 days; a wrong token or another store's order is 404 |
| `GET /store/me/orders` | signed-in shopper (task 22): their orders at this store, newest first, cursor pagination (`limit` up to 50). Each row: number, statuses, payment, `itemCount`, total |
| `GET /store/me/orders/{id}` | signed-in shopper: one of their orders, as the token route answers it. Another customer's order is 404. No 30-day limit |

- **One transaction** locks the cart, re-prices it, takes stock, takes the next order number of the store, writes `order`, `order_line`, `payment` (status `pending`) and the discount redemption, empties the cart, writes the `order.place` audit row (no personal data) and completes the idempotency key. So a retry cannot place a second order, even after a crash.
- **Money.** The server computes every amount; unknown body fields are 422. `expectedTotal` only refuses (409 `PRICE_CHANGED`). A discount applies to items, never delivery.
- **Delivery.** Zones naming the district apply; else those naming the province; else those with no regions. Names match ignoring case. Bank transfer is offered only when the store has instructions.
- **Errors:** 409 `CART_EMPTY`, `ITEM_UNAVAILABLE`, `INSUFFICIENT_STOCK`, `PRICE_CHANGED`; 422 `DELIVERY_UNAVAILABLE`, `PAYMENT_UNAVAILABLE`, `EMAIL_REQUIRED` (guest), `DISCOUNT_NOT_APPLICABLE`.
- **Limits** (429 with `Retry-After`), per client address and store: 120 quotes a minute, 20 code tries per 10 minutes, 20 orders per 10 minutes, 60 order views a minute. Cash on delivery: 5 orders a day per phone number and store.
- **Claiming.** A shopper's code sign-in gives them this store's guest orders with the same email in any letter case (`OrderClaims`, a sign-in hook). An order that has a customer is never moved. Migration `0020_order_claim` lets the api change `customer_id` of an order.
- **Planned, not built:** the outbox row (task 26), the token link in email, district dropdowns. The stored idempotency response holds the access token for 24 hours.

### Order management (as built, Phase 2, task 23)

Code: `apps/api/src/modules/orders`, contracts in `packages/contracts/src/orders.ts`, dashboard `/admin/orders`. Migration `0019_orders_admin` adds `order_event` (append-only), `fulfillment` and `refund`, and lets the api change only the status columns of `order` and `payment` (`0020_order_claim` adds `order.customer_id`, for claiming at sign-in).

| Endpoint | Permission | Behaviour |
| --- | --- | --- |
| `GET /admin/orders` | `orders:read` | newest first, cursor pagination; `q` (number, name, phone, email), `status`, `fulfillment` (`to_ship`, `out_for_delivery`, `delivered`), `paymentMethod`, `paymentStatus`, `from`, `to` (days in the store's time zone). No sort parameter |
| `GET /admin/orders/{id}` | `orders:read` | lines, address, payment, shipment, refund due, history |
| `POST .../confirm` | `orders:fulfil` | `pending` to `confirmed` |
| `POST .../ship` | `orders:fulfil` | `{ courier?, trackingNumber? }`; a confirmed order goes out for delivery |
| `PATCH .../fulfillment` | `orders:fulfil` | corrects courier or tracking number |
| `POST .../deliver` | `orders:fulfil` | out for delivery to delivered; the order becomes `fulfilled` |
| `POST .../cancel` | `orders:refund` | `{ reason? }`; any order not delivered. Restocks, gives back the discount use, records a `refund` if it was paid |
| `POST .../refund/paid` | `orders:refund` | `{ reference? }`; records once that the refund owed was sent |
| `GET`, `POST /admin/blocked-contacts`, `DELETE .../{id}` | `orders:fulfil` | phone numbers and emails checkout refuses (`ORDER_NOT_ACCEPTED`) |
| `POST .../payment/confirm` | `payments:confirm` | `{ reference? }`, required for a bank transfer (422 `REFERENCE_REQUIRED`); also marks COD collected |
| `POST .../notes` | `orders:fulfil` | `{ note }`, kept in the history (not in the audit log) |

- An action the order's state does not allow is 409 `INVALID_ORDER_STATE`. Every change locks the order row, so concurrent requests run in turn and a cancel restocks once. The change, its `order_event` and its audit row are one transaction.
- The shopper's order page shows the delivery state, courier, tracking number and whether payment was received.
- **Not built:** returns, sending refund money (staff record it with `POST .../refund/paid`), bulk actions, label printing, tab counts, the separate verify-payment sheet. Shipping is not blocked while a bank transfer is unpaid. Orders placed before 0019 have no `placed` history entry.

### Printable invoice (as built, Phase 2, task 24)

Code: `OrdersService.invoice` in `apps/api/src/modules/orders`, contract `OrderInvoice` in `packages/contracts/src/orders.ts`, page `apps/web/src/features/orders/invoice.tsx` at `/admin/orders/{id}/invoice` (linked as "Print invoice" from the order page).

| Endpoint | Permission | Behaviour |
| --- | --- | --- |
| `GET /admin/orders/{id}/invoice` | `orders:read` | store name, contact email and phone, logo URL and time zone, with the order's own snapshot: number, date, status, customer and address, lines, subtotal, discount, delivery, total, payment state and any refund due. No history or staff notes. Another store's order is 404 |
| `GET /admin/orders/invoice-logo/{assetKey}/{file}` | `orders:read` | the store's current uploaded logo (`private, max-age=3600`), so staff who cannot open settings still see it; any other asset is 404 |

- Store details and the order are read in one transaction. Prices and titles come from `order_line`, so renaming or repricing a product later does not change an invoice.
- The page is an A4 sheet (`@page size: A4`, 14 mm margins) without the dashboard sidebar, always in light colours, dated in the store's time zone. Print uses the browser's print dialog, which can also save a PDF; the worker does not generate invoice PDFs yet.
- A cancelled order prints with a "Cancelled" line. An https logo is shown as is; a logo given as a store-host path is not shown on the dashboard host.
- **Not built:** a shopper-facing invoice (the shopper's order page already shows the same figures), a business tax number (PAN or VAT) on the invoice, separate invoice numbers, and stored PDF copies.

### Storefront pages (as built, Phase 2, task 19)

Public, read-only, on a store host only (the host names the store). Published categories and products only; anything else is 404. Contracts: `packages/contracts/src/storefront-pages.ts`.

| Endpoint | Returns |
| --- | --- |
| `GET /api/v1/store/home` | Published top-level categories with a picture, the 8 newest products, and one "collection" (the first category with products) |
| `GET /api/v1/store/categories/{slug}` | The category (with parent and subcategories), `total`, filter facets (option values, price range) and a cursor page of products, subcategories included |
| `GET /api/v1/store/search?q=` | Published products matching every word of `q` (see Search below), best match first; empty `q` returns nothing |
| `GET /api/v1/store/search/suggest?q=` | Popular searches, categories and products for the search field; with no `q`, popular searches only |
| `GET /api/v1/store/products/{slug}` | Images, options, variants with availability, breadcrumb category, up to 4 related products (same category, in stock) and the active delivery zones |
| `GET /api/v1/store/sitemap` | Slugs and update times of published categories and products |

Listings take `limit` (default 24, at most 48), `cursor` and `sort` (`publishedAt`, `price`, `title`, `-` for descending; default `-publishedAt`). Categories also take `minPrice`, `maxPrice` (minor units, compared with the cheapest variant), `inStock=true` and repeatable `option=Name:Value` (values of one option are alternatives; one variant must satisfy all options and the stock filter).

Responses never carry SKUs, stock counts (except "only N left" when N is 5 or less), tenant ids or internal state. `sitemap.xml` and `robots.txt` are served by the web app from the sitemap endpoint, per host. No `s-maxage` caching at Caddy. The general storefront limit applies (above).

### Search (as built)

PostgreSQL only. A word of `q` matches a product when it is part of the title or brand, when full-text search (`english`) finds it in the title, brand, description or specifications, or when it names a category of the product. A price phrase ("under Rs 30k") becomes a price filter. `sort` defaults to `relevance` (title first, then brand, category, text rank); the other sorts of the category page work too.

- **Typos.** Only when nothing matches the words as typed, words of 4 letters or more also match with two neighbouring letters swapped, or by `pg_trgm` word similarity to the title or brand. The answer then has `closeMatches: true`.
- **Synonyms.** `GET` and `POST /api/v1/admin/search/synonyms`, `DELETE .../{id}` (read `products:read`, change `products:write`). A group is 2 to 10 words or short phrases; searching one finds all. At most 200 groups.
- **What is counted.** One search of a first page without filters adds 1 to the count of its words for the day. No visitor, session or address is stored. Text with `@` or six or more digits, or over 60 characters, is not counted. Kept 90 days, at most 2,000 new words a day.
- **Popular.** A search is offered to shoppers only after it was made 3 times in 30 days and found something.
- **Report.** `GET /api/v1/admin/search/report?days=30` (`products:read`): the most frequent searches and those that found nothing.
- **No search indexes.** Under row-level security PostgreSQL cannot use a GIN index for `ILIKE`, `@@` or trigram operators (they are not leakproof), so search reads the store's published products. Measure again above roughly 20,000 products.

The comparison page (`/compare?p=slug&p=slug`, at most 4) reads the public product endpoint; the chosen list stays in the browser.

### Recommendations (as built)

`/api/v1/store/activity`, `/api/v1/store/recommendations` and `/api/v1/admin/recommendations/performance` are described in [recommendations.md](../architecture/recommendations.md#endpoints). `sort=recommended` on the category and search endpoints uses the same scores; its cursor is a place in the order, so a product can move between pages if the shopper does something in between.

### Text pages, product extras and analytics (as built)

Code: `apps/api/src/modules/content`, contracts in `packages/contracts/src/content.ts`, table `store_page` (migration `0036`), dashboard `/admin/pages`, storefront `/pages/{slug}`.

| Method and path | Permission | Notes |
| --- | --- | --- |
| `GET /admin/pages`, `GET /admin/pages/{slug}` | `settings:manage` | the five pages `privacy`, `terms`, `returns`, `about`, `contact`; one never saved is a starting template (`template: true`, ETag `"0"`) |
| `PUT /admin/pages/{slug}` | `settings:manage` | `{ title, body, published }`, `If-Match` honoured; publishing a text that still holds the template's review marker is 422 `PAGE_NOT_REVIEWED` |
| `GET /store/pages/{slug}` | public, store host | published pages only, else 404 |

- A body is plain text (`## ` heading, `- ` list item); the web app never reads it as HTML.
- `GET /store/storefront` adds `pages` (footer links) and `analytics`; `returnsUrl` falls back to a published returns page. `GET /store/sitemap` adds `pages`.
- **Products** take `specifications` (up to 30 `{ name, value }`) and `videoUrl` (YouTube or Vimeo over https). The storefront gets only the player address built from the video id, and loads it after a click.
- **Analytics ids** (`gaMeasurementId`, `metaPixelId` in `/admin/settings`). The storefront loads the scripts only after the shopper accepts, never when Global Privacy Control is on, and never in a document that showed an order page (its address holds the access token). The web server adds the providers' hosts to the Content-Security-Policy only for pages of a store that set an id (`apps/web/csp.mjs`).

### Bulk work and reports (as built)

Code: `apps/api/src/modules/bulk` (CSV, prices, stock), `modules/orders` (report, export, bulk order actions), `modules/inventory` (low stock). Contracts in `packages/contracts/src/{bulk,reports,inventory}.ts`. Migration `0037_bulk_and_reports`. Another store's id is a 404, or a `NOT_FOUND` result inside a bulk answer.

| Endpoint | Permission | Behaviour |
| --- | --- | --- |
| `GET /admin/inventory/low-stock`, `GET .../alert-settings` | `inventory:adjust` | variants of published products at or below the threshold (default 5) |
| `PUT /admin/inventory/alert-settings` | `settings:manage` | `{ threshold, emailEnabled }`; mails what is low and not yet told |
| `GET /admin/bulk/products/export` | `products:read` | CSV, one row per variant, at most 10,000 |
| `POST /admin/bulk/products/import` | `products:write`, `inventory:adjust` | `{ csv, dryRun }`, at most 2,000 rows and 700,000 characters |
| `GET /admin/bulk/variants` | `products:read` | price, was price, cost price and stock, cursor pagination |
| `POST /admin/bulk/prices` | `products:write` | `{ items }` or `{ variantIds, percent }`, at most 500; all or none |
| `POST /admin/bulk/stock` | `inventory:adjust` | `{ items, reason, note? }`; through the ledger; all or none |
| `POST /admin/bulk/orders/status`, `.../cancel` | `orders:fulfil`, `orders:refund` | at most 50; each order on its own, with its history, audit row and mail |
| `GET /admin/reports/sales` | `orders:read`, `products:read` | `from`, `to` (store days, at most 366; default the last 30) |
| `GET /admin/reports/orders/export` | `orders:read`, `customers:export` | CSV, at most 5,000 orders |

- **Low stock mail:** checked in the transaction that changes stock. A `stock_alert` row marks a variant as told until its stock rises above the threshold. Without a store contact email nothing is sent or marked.
- **Import:** rows with one `handle` are one product. A known handle updates it (empty cells keep the value; `stock` is the counted total; new variants of an existing product are refused). Anything else makes a draft. Any error means nothing is written; `dryRun` is the same work rolled back.
- **CSV safety:** a cell starting with `=`, `+`, `-`, `@`, tab or line break gets a leading apostrophe; import removes it again.
- **Cost price:** optional `costPrice` on a variant, never in storefront responses. A database trigger copies it to `order_line.unit_cost` when an order is placed, so later changes do not rewrite profit. Units without one are reported as `uncostedUnits` and left out of profit. Profit is goods only: line totals less their share of the order discount, less cost.


### Online payments and refunds (as built)

Code: `apps/api/src/modules/payments`, contracts in `packages/contracts/src/payments.ts`. Providers are written from their official documentation: [Khalti ePayment](https://docs.khalti.com/khalti-epayment/), [Khalti refund](https://docs.khalti.com/api/refund/) and [eSewa ePay](https://developer.esewa.com.np/pages/Epay). Fonepay publishes none, so it is not built.

| Method and path | Permission | Notes |
| --- | --- | --- |
| `POST /store/orders/{id}/pay` | order token | `Idempotency-Key`. Returns a redirect, a form to post (eSewa) or `paid` |
| `POST /store/me/orders/{id}/pay` | shopper | the same from the order history |
| `GET /store/payments/{attemptId}/return` | public, store host | where the provider sends the browser; verifies, then 303 to the order page |
| `GET /admin/payments`, `GET /admin/orders/{id}/payments` | `orders:read` | attempts and refunds |
| `POST /admin/payments/{attemptId}/check` | `payments:confirm` | asks the provider now |
| `POST /admin/orders/{id}/refunds` | `orders:refund` | records money owed, never more than was paid |
| `POST /admin/orders/{id}/refunds/{refundId}/send` | `orders:refund` | through Khalti's refund API |
| `POST /admin/orders/{id}/refund/paid` | `orders:refund` | records that everything owed was sent some other way |
| `POST /admin/returns` | `orders:fulfil` | `{ orderId, reason, details?, items }`: staff file a return for a shopper (phone, counter); same checks as the shopper's own request, 409 `RETURN_NOT_ALLOWED` when the order cannot be returned now |
| `GET /admin/overview/refunds-owed` | `orders:refund` | refunds not yet sent back, oldest ten listed; `late` counts payments that arrived after their order was cancelled |
| `GET /admin/loyalty/customers/{id}` | `customers:read` | a customer's points balance and the newest 100 ledger entries |
| `POST /admin/loyalty/customers/{id}/adjust` | `loyalty:adjust` (owner, admin) | `{ points, reason }`; audited; 422 `ADJUSTMENT_TOO_LARGE` below zero, 409 `LOYALTY_OFF` when the store has no program |
| `GET`, `PUT /admin/settings/payments` | `settings:manage` | which configured providers checkout offers |
| `POST /internal/payments/reconcile` | internal network only | the worker's round for one store |

- **No signed webhooks.** Neither provider sends one. Nothing in the returning browser's address is read; the api asks the provider's status check, compares the amount with the payment, and marks it paid under the order's row lock.
- **Expiry.** An unpaid online order is cancelled `PAYMENT_HOLD_MINUTES` after it was placed, once no attempt can still take money. A provider that answers `Pending` or `AMBIGUOUS`, or does not answer, keeps the order and its stock until a person decides.
- **Late and double payments.** Money that arrives for a cancelled order is recorded with a refund owed. A second payment for a paid order, a wrong amount and a refund made at the provider are marked "Needs a look".
- **For other modules:** `RefundService` (`request(tx, ...)`, then `send(...)` or a manual record).

With returns: a return's refund is written through the same `requestRefund` (one per return, `refund.return_id`), so it shares the order's ceiling. It is sent through the order's `POST .../refunds/{refundId}/send` or recorded on the return (`POST /admin/returns/{id}/refund/paid`); `POST /admin/orders/{id}/refund/paid` settles only the refunds that belong to no return. Sales reports subtract every refund of an order that is not cancelled. An attempt still `open` blocks account deletion.

### Offers and the price evaluation (as built)

`GET|POST /api/v1/admin/promotions`, `GET|PUT|DELETE /api/v1/admin/promotions/{id}` (`discounts:manage`). `PUT` replaces the settings; units already sold stay counted. A used offer cannot be deleted (409 `PROMOTION_IN_USE`); at most 100 can be on and not over.

One evaluation (`PricingService` in `modules/promotions`) prices listings, the product page, the cart, the quote and checkout. The order stores the result and payment charges the order. Order of application:

1. Each line gets at most one item offer: flash sale, product discount, quantity tier, buy X get Y or bundle. An offer over several lines is used only when it saves more than the best single offers on those lines together. A flash sale with less stock left than the line's quantity discounts only the units left.
2. The largest order discount whose minimum is met by what is left.
3. One discount code on what is left. Its minimum order is measured there too.
4. Free delivery, from a rule (minimum spend judged after 1 and 2) or a code.
5. Other discount sources registered with `DiscountSources`, on what is left of the items.

Percentages are rounded down to a minor unit, per unit for item offers. Listings show only flash sales and product discounts, and filter and sort by the price before them.

Cart, quote and order responses carry `discounts: [{ kind, name, amount }]`. `free_shipping` entries are delivery waived and are not subtracted from the total; every other entry is. `discount` is only the code's share of the items.

The quote takes an optional `email` and `phone` so that first-order and per-customer codes can be checked before ordering. An order counts as the same customer's when the account, the email or the last 10 digits of the phone match; cancelled orders do not count. Both endpoints are rate limited when a code is sent, but a refusal does tell the sender that those details have ordered before. An offer with a per-customer limit is given to signed-in shoppers only. Placing an order returns 409 `PRICE_CHANGED` when a sale sold out in between and `expectedTotal` no longer holds.

Returns refund the line's recorded share (`order_line.discount_amount`); no offer is taken back when part of a bundle or tier is returned.

### Loyalty points and referrals (as built)

| Method and path | Who | What |
| --- | --- | --- |
| `GET`, `PUT /admin/loyalty` | `settings:manage` | The rules. No saved row means everything is off |
| `GET /store/me/loyalty` | signed-in shopper | Balance, pending points, next expiry, last 50 entries, referral code and counts |

- `POST /store/checkout/quote` and `POST /store/checkout` take `redeemPoints` and `referralCode`. The quote answers with `loyalty` (balance, most usable, earned by this order) and `referral.refused`.
- Points that cannot be used are 422 `POINTS_NOT_REDEEMABLE`. A referral code never refuses an order: one that does not qualify (the friend's phone, email or address matches the referrer's, the phone has ordered before, the limit is reached) is ignored without saying which.
- A code works once its owner has had an order delivered.
- Points spent appear among an order's `discounts` as kind `loyalty`, and are part of its discount.

