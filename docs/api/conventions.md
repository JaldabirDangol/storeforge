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

