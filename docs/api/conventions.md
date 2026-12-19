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


### As built (Phase 1b, roadmap task 11)

What the plan above left open, and where the code settles it. Code: `apps/api/src/platform/` (`http/`, `logging/`, `idempotency/`), `packages/contracts/src/`, `packages/db/src/idempotency.ts`.

**Validation**

- Every route argument declared with `@Body({ schema })`, `@Query({ schema })` or `@Param(name, { schema })` is parsed by the global Zod pipe. Failure is **422** `VALIDATION_FAILED` with one `errors[]` entry per field (`path` like `items[0].quantity`, `code` from Zod). Malformed JSON stays **400** `BAD_REQUEST`; a body over 1 MB is **413**.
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

### Store settings (as built, Phase 2, task 28, API half)

Code: `apps/api/src/modules/settings`, contracts in `packages/contracts/src/settings.ts`, theme engine in `packages/ui/src/lib/store-theme.ts` (`describeStoreTheme`, imported by the api as `@storeforge/ui/store-theme`). Every route needs a staff session and `settings:manage` (owner and admin; manager and staff get 403). Another business's id is a 404.

| Method and path | Notes |
| --- | --- |
| `GET`, `PATCH /admin/settings` | store name, contact email and phone, promo text, returns link, social links (at most 6), `bankTransferInstructions` (plain text, 2000 characters); `currency`, `timezone` and `locale` are returned but read only. `ETag` and `If-Match` (412 when stale). Links must be a path on the store or an https URL |
| `GET`, `PATCH /admin/settings/theme` | `logoRef`, `brandColor` (`#rrggbb`, stored lower-case), `headingFont` (one of `inter`, `fraunces`, `playfair-display`, `lora`, `space-grotesk`, `dm-serif-display`; null is Inter); a field sent as `null` is cleared. The response adds `tokens`, the computed accent family for light and dark with the measured contrast of each label. An unsaved theme is ETag `"0"` |
| `GET`, `POST /admin/shipping-zones` | a zone is a name, a list of region names, a position, an active flag and its flat rates (at most 50 zones, 10 rates each) |
| `GET`, `PATCH`, `DELETE /admin/shipping-zones/{id}` | `PATCH` with `rates` sets the zone's full list: a rate with a known `id` is updated and keeps its id, one without an id is added, one left out is deleted. An id that is not a rate of this zone is 422 `UNKNOWN_RATE`. `DELETE` removes the zone and its rates |

Settled here:

- **Theme engine.** `describeStoreTheme(hex)` is a pure function (hex in, OKLCH strings and numbers out): hue kept, chroma clamped to 0.16, light accent lowered until white text reaches 4.5:1, dark accent raised until near-black text reaches 4.5:1, hover at L minus 0.05 (plus 0.05 in dark), `accent-subtle` at L 0.95 (0.28 in dark). `adjusted` says the accent differs from the merchant's colour; the original stays as `brand`, for banners and borders only. The engine never emits merchant text: every output value is built from numbers.
- **Public theme.** `GET /store/storefront` now also carries `headingFont` and `theme` (the `tokens` above, or null without a brand colour), and fills `logoUrl` and `brandColor` from the saved theme. The web app can render the CSS from `theme` without colour maths, or keep calling `storeThemeCss(brandColor)` from `@storeforge/ui`; both give the same values. Payment instructions, contact-only settings and ids are not part of it.
- **Logo.** Stored as a reference only: an https URL, a path on the store host, or a media asset key `media/<key>`. Anything else (`javascript:`, `data:`, `http:`, `//host`, `..`) is a 422. Hand-off to the media service (task 17): until it can turn an asset key into a public URL, `logoUrl` is null for a `media/` key (`resolveLogoUrl` in `modules/settings/theme.ts` is the one place to change). The dashboard upload flow should upload the image, then PATCH the theme with the returned key.
- **Heading font files** are not served yet: the api publishes the key and the CSS stack (`HEADING_FONT_STACKS` in the contracts); the web app (task 14 follow-up) self-hosts the subsets.
- **Rates** are `{ amount, currency }` in minor units; the currency must equal the store's (422 `CURRENCY_MISMATCH`). A duplicate zone name is 409 `NAME_TAKEN`. Matching a shopper's district to a zone and picking a rate belongs to checkout (task 21).
- **Audit.** Each write adds an `audit_log` row (`settings.update`, `theme.update`, `shipping_zone.create`, `.update`, `.delete`). Settings rows hold the names of the changed fields only, never the values, so bank details stay out of the audit data.

