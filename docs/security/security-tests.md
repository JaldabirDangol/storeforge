# Security test plan

This plan lists the automated security tests the platform must pass: unauthorized access, cross-tenant access, privilege escalation, IDOR, invalid input, authentication abuse, payment webhook spoofing, file upload abuse and PostgreSQL row-level security (RLS). For each area it gives concrete test cases with their expected result, the tool that runs them and where they will live in the monorepo. Every test ID here (for example `SEC-RLS-04`) is the one referenced from the [controls checklist](./controls-checklist.md), which says which control each test proves; the threats behind the controls are in the [threat model](./threat-model.md). The general testing approach, test data and CI gates are in the [testing strategy](../testing/strategy.md).

**Status (19 Dec 2026, roadmap task 33).** Most IDs are named by a test. `apps/api/test/security/test-ids.test.ts` fails when an ID in this file has neither a test nor a stated reason, and it holds the list of reasons (API keys, signed webhooks, PgBouncer and rich text do not exist; SEC-XSS-02 and SEC-WH-08 are not written). Khalti and eSewa send no signed webhook, so SEC-WH-04 to 06 are tested on their return address (`apps/api/test/payments/payments.test.ts`). The "Location" columns below are the original plan; tests also live next to their module (`apps/api/test/<module>/`, `packages/db/test/`), so search by ID.

Narrower than the text of the case:

- SEC-TEN-05: only the certificate question is tested; custom domains cannot be added yet.
- SEC-TEN-06: the worker only sends mail rendered beforehand.
- SEC-RLS-12 and 13: the worker's connection limit is not tested, and there are no cross-tenant functions yet.
- SEC-RLS-15: one planted fault (a tenant table without FORCE), not one of each kind.
- SEC-OPS-03: dependency scan only, no image scan.

The design was first checked by throwaway Phase 0 proofs of concept on PostgreSQL 16; the "PoC evidence" notes below record them:

- RLS spike, 33 of 33 checks passed, plus a CI audit query that caught 4 of 4 planted faults: `phase0-review/rls/` (`02-tests.mjs`, `03-audit.sql`).
- Better Auth PoC, 24 of 24 HTTP tests passed after three fixes in our own code: `phase0-review/better-auth-poc/test/auth.test.ts`.
- Shopper auth PoC, 23 of 23 checks passed: `phase0-review/shopper-auth-poc/test/shopper-auth.test.js`.

## Tools and locations

| Tool | Used for | Planned location |
| --- | --- | --- |
| Vitest | Unit tests of security helpers (hashing, HMAC codes, signature checks, sanitizer, permission maps) | Next to the source as `*.test.ts`, for example `apps/api/src/platform/auth/otp.test.ts` |
| Vitest + Supertest | HTTP tests against the real Nest app booted in-process, with a real PostgreSQL database, connecting as the real `app_user` role | `apps/api/test/security/<area>.test.ts` |
| Vitest + `pg` | RLS and database-role tests that log in as each real role (`app_user`, `app_worker`, `app_backup`) | `packages/db/test/rls/*.test.ts`; audit SQL in `packages/db/sql/audit/rls-audit.sql` |
| Playwright | Browser and full-stack tests through Caddy: XSS rendering, CSP, cookies on real hosts, headers, CSRF from a real foreign origin | `tests/e2e/security/*.spec.ts` |
| CI scripts | Configuration checks (Compose, secrets, dependencies, images) | `.github/workflows/ci.yml`, `infrastructure/scripts/ci/` |

Conventions:

- Every test name starts with its ID, for example `it('SEC-IDOR-02 shopper A cannot open shopper B order', ...)`. `apps/api/test/security/test-ids.test.ts` fails if an ID in this file has no matching test and no stated reason.
- Every security test seeds at least two tenants (A and B) through the factories in `packages/testing`, so "the other tenant" always exists and has data with known ids.
- Route-wide tests (`SEC-AUTHZ-01`, `SEC-AUTHZ-02`, `SEC-AUTHZ-05`, `SEC-IDOR-01`) are generated from Nest's route metadata and the `@RequirePermission(...)` decorators, so a new route is tested without anyone remembering to add it. A route with no permission decorator and no explicit `@Public()` marker fails the build.
- The integration database is a real PostgreSQL 18 service container (the production version; the Phase 0 proofs of concept ran on PostgreSQL 16.15) with migrations applied by `app_migrate`; tests never connect as a superuser for the code under test. Pooled-connection RLS tests also start PgBouncer in transaction mode.
- 404 bodies for "exists in another tenant" and "does not exist" are compared byte for byte (minus `requestId`), so a foreign id cannot be told apart from a missing one.

## 1. Unauthorized access and function-level authorization

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-AUTHZ-01 | Call every `/api/v1/admin/*` route with no session, an expired session, a revoked session and a malformed cookie. Call every `/api/v1/store/me/*` route with no shopper session. | 401 problem details; nothing written | Vitest + Supertest (generated from route list) | `apps/api/test/security/unauthorized.test.ts` |
| SEC-AUTHZ-02 | For each role (owner, admin, manager, staff), call every `/admin` route. Compare with the role-to-permission map. | Allowed routes succeed; every other route returns 403; the matrix test fails if a route has no permission declared | Vitest + Supertest (generated) | `apps/api/test/security/rbac-matrix.test.ts` |
| SEC-AUTHZ-03 | A member is removed from the business, then uses their still-valid session. A user whose business was deleted or suspended calls `/admin`. | 403 (not 500) for the removed member; 403 or 404 for the deleted business; no data returned | Vitest + Supertest | `apps/api/test/security/unauthorized.test.ts` |
| SEC-AUTHZ-04 | API key created with `products:read`: reads products, tries to write products and read orders. Deleted key used. Key sent as a session to a session-only route. Manager and non-member try to mint a key. | Read works; writes and other resources 403; deleted key 401; session-only route 401; minting refused 403 | Vitest + Supertest | `apps/api/test/security/api-keys.test.ts` |
| SEC-AUTHZ-05 | Every `/api/v1/admin/*` route requested with a store host's `Host` header, every `/api/v1/store/*` route with the dashboard host, both on the api host; a request with a forged `X-Forwarded-Host` from outside the internal network. | 404 for each wrong-host route; forged header ignored | Vitest + Supertest (unit of `HostAudienceGuard`); Playwright through Caddy for the real routing | `apps/api/test/security/host-audience.test.ts`, `tests/e2e/security/host-routing.spec.ts` |

PoC evidence: the Better Auth PoC checked membership, the `orders:refund` permission and the removed-member 403. The full route matrix is not built.

## 2. Cross-tenant access

These tests attack tenant resolution itself: how the API decides which tenant a request belongs to. Object-level reads of another tenant's ids are in section 4, and the database layer in section 9.

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-TEN-01 | Staff member of A sets their active business to B (a business they are not a member of) through the session's active-organization field, a header or a query parameter. | 403; active business unchanged; no B data in any response | Vitest + Supertest | `apps/api/test/security/cross-tenant.test.ts` |
| SEC-TEN-02 | Shopper session from store A used on store B, as the `__Host-store_session` cookie (replayed by hand) and as a bearer token with `X-Store-Id` of B. Cart cookie of A sent to B. | 401 for the session; cart not found on B | Vitest + Supertest | `apps/api/test/security/cross-tenant.test.ts` |
| SEC-TEN-03 | API key of tenant A calls `/integrations` with B's ids in the path and body, and with an `X-Store-Id` header naming B. | Tenant always taken from the key; B's ids return 404; header ignored | Vitest + Supertest | `apps/api/test/security/cross-tenant.test.ts` |
| SEC-TEN-04 | Tenant A creates or updates a record that references B's ids (product with B's category, order line with B's variant, discount scoped to B's collection). | 404 or 422; composite foreign key rejects it if the service check is missing | Vitest + Supertest; a Vitest + `pg` test hits the FK directly | `apps/api/test/security/cross-tenant.test.ts`, `packages/db/test/rls/composite-keys.test.ts` |
| SEC-TEN-05 | Tenant A adds a custom domain already verified by B, and a domain it has not verified; Caddy's ask endpoint is queried for A's unverified domain. | Refused; ask endpoint answers non-2xx for unverified or foreign domains | Vitest + Supertest | `apps/api/test/security/domains.test.ts` |
| SEC-TEN-06 | A job enqueued for tenant A (email, image processing, export) carries B's ids in its payload; the worker runs it. | Worker runs the job under A's tenant; B's rows are not read or changed; job fails safely and is logged | Vitest (worker harness) | `apps/api/test/security/worker-tenancy.test.ts` |
| SEC-TEN-07 | Public storefront GET for store A is cached at Caddy (`ETag`, `s-maxage`), then the same path is requested on store B's host. | B never receives A's cached response (cache key includes host) | Playwright through Caddy | `tests/e2e/security/cache-isolation.spec.ts` |

PoC evidence: the shopper auth PoC passed the store-A-session-on-store-B case (cookie and bearer) and the cart cookie case. The rest is untested.

## 3. Privilege escalation

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-PRIV-01 | Manager invites a new member as admin or owner; staff invites anyone. | 403; no invitation row; audit entry for the refusal | Vitest + Supertest | `apps/api/test/security/privilege.test.ts` |
| SEC-PRIV-02 | Staff member changes their own role to admin; manager raises another member above manager (`beforeUpdateMemberRole`). | 403; role unchanged; audit entry | Vitest + Supertest | `apps/api/test/security/privilege.test.ts` |
| SEC-PRIV-03 | Admin makes themselves owner, removes the owner, or demotes the owner, outside the ownership-transfer flow. | 403; owner unchanged | Vitest + Supertest | `apps/api/test/security/privilege.test.ts` |
| SEC-PRIV-04 | Invitation accepted by a different signed-in email, after 48 hours, after cancellation, or twice. | Refused each time; no membership created | Vitest + Supertest | `apps/api/test/security/privilege.test.ts` |
| SEC-PRIV-05 | Member mints an API key with permissions they do not hold; request bodies on member and key endpoints include `role`, `permissions` or `organizationId`. | Refused or fields rejected with 422; key never exceeds the creator's permissions | Vitest + Supertest | `apps/api/test/security/privilege.test.ts` |

PoC evidence: invitation escalation (SEC-PRIV-01) passed in the Better Auth PoC after a fix; cancelled invitations were refused. The role-change hook (SEC-PRIV-02) was not tested. Custom roles come after launch and will need their own "cannot grant what you lack" tests then.

## 4. Insecure direct object references (IDOR)

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-IDOR-01 | For every tenant-owned resource route with an id (generated), staff of A lists, gets, updates and deletes B's ids. | 404 for get, update and delete; list contains only A's ids; B's rows unchanged in the database afterwards | Vitest + Supertest (generated) | `apps/api/test/security/idor.test.ts` |
| SEC-IDOR-02 | Shopper A at store S opens shopper B's order, address, and invoice at the same store; tries to update B's address. | 404; B's data unchanged | Vitest + Supertest | `apps/api/test/security/idor.test.ts` |
| SEC-IDOR-03 | Guest order status link: no token, wrong token, token of another order, valid token on another store's host, token older than 30 days. | 404 in each case | Vitest + Supertest | `apps/api/test/security/idor.test.ts` |
| SEC-IDOR-04 | Nested ids that do not belong together: variant of product X through product Y's path, order line of order X through order Y, media of another product. | 404 | Vitest + Supertest | `apps/api/test/security/idor.test.ts` |
| SEC-IDOR-05 | The 404 for B's existing id is compared with the 404 for a random uuid; ids in responses are checked to be uuids, not sequential numbers. | Identical status, body (minus `requestId`) and headers; no sequential ids | Vitest + Supertest | `apps/api/test/security/idor.test.ts` |

PoC evidence: RLS cross-tenant reads (RLS spike) and the shopper status-link token checks (shopper auth PoC) passed. The per-endpoint suite is not built.

## 5. Invalid input and injection

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-INPUT-01 | For each write endpoint: missing required fields, wrong types, out-of-range numbers (negative price or stock), invalid uuids, invalid email and phone, strings longer than the schema maximum. | 422 RFC 9457 problem details listing the fields; no row written (row count checked) | Vitest + Supertest; Vitest unit tests on the Zod schemas in `packages/contracts` | `apps/api/test/security/input.test.ts`, `packages/contracts/src/**/*.test.ts` |
| SEC-INPUT-02 | List endpoints with a sort or filter field not on the allowlist, a malformed cursor, a cursor from another tenant or endpoint. | 422 for unknown fields and malformed cursors; foreign cursor yields only the caller's rows | Vitest + Supertest | `apps/api/test/security/input.test.ts` |
| SEC-INPUT-03 | Mass assignment: bodies with extra fields such as `tenantId`, `role`, `status`, `paidAt`, `customerId`. Response snapshots for each resource. | 422 for unknown fields; snapshots contain only declared fields (no hashes, tokens, internal flags or other tenants' ids) | Vitest + Supertest | `apps/api/test/security/mass-assignment.test.ts` |
| SEC-INPUT-04 | SQL injection strings (`' or 1=1--`, `;drop table`, `set_config('app.tenant_id', ...)`, unicode quotes) in every filter, sort, search and path parameter. A lint rule bans `sql.raw` with non-constant input. | 422 or an empty result; never a 500, a SQL error or extra rows; lint fails on a planted `sql.raw(userInput)` | Vitest + Supertest; ESLint rule test | `apps/api/test/security/injection.test.ts`, `packages/config/eslint/rules/*.test.ts` |
| SEC-INPUT-05 | JSON body of 2 MB on a normal route, 11 MB on an upload route, `limit=1000`, deeply nested JSON. | 413 for oversize bodies (Caddy and Nest both checked); 422 for `limit` above 100 and for excessive nesting | Vitest + Supertest; Playwright request through Caddy | `apps/api/test/security/input.test.ts`, `tests/e2e/security/limits.spec.ts` |
| SEC-INPUT-06 | Checkout with a changed unit price, total, discount amount or shipping fee in the body; with a discount code from another store; with quantity 0 or negative. | Order uses the server's prices and rules; tampered fields ignored or rejected; invalid quantities 422 | Vitest + Supertest | `apps/api/test/security/business-logic.test.ts` |
| SEC-INPUT-07 | Checkout, payment confirmation and refund without `Idempotency-Key`; same key twice with the same body; same key with a different body. | Missing key rejected with a problem-details 4xx and no order (exact status fixed in the API conventions when built); repeat returns the stored response with no second order; different body 422 | Vitest + Supertest | `apps/api/test/security/business-logic.test.ts` |
| SEC-XSS-01 | Rich text saved with `<script>`, `onerror=`, `style`, `javascript:` and `data:` URLs, SVG inline markup. | Stored value is stripped to the allowlist; unit tests cover the sanitizer directly | Vitest (unit on sanitizer) + Supertest | `apps/api/src/platform/http/sanitize.test.ts`, `apps/api/test/security/xss.test.ts` |
| SEC-XSS-02 | A product description is written straight into the database with an inline script (bypassing the sanitizer), then the storefront page is opened. Every HTML response is checked for a CSP header. | Script does not run (Playwright listens for the side effect and CSP violation report); CSP has a nonce and no `unsafe-inline` for scripts | Playwright | `tests/e2e/security/xss.spec.ts` |
| SEC-XSS-03 | Script payloads in product name, customer name, address, order note and store name are shown on the storefront and in the dashboard (order list, order detail, customer detail). | Rendered as text; no dialog, no network call to the payload's URL; lint allows `dangerouslySetInnerHTML` only in the sanitized wrapper | Playwright; ESLint rule | `tests/e2e/security/xss.spec.ts` |

## 6. Authentication abuse

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-AUTH-01 | Staff sign-up, then the stored hash is read; verify with a wrong password. | Hash starts with `$argon2id$v=19$m=19456,t=2,p=1`; wrong password fails | Vitest unit + Supertest | `apps/api/src/platform/auth/password.test.ts`, `apps/api/test/security/auth-staff.test.ts` |
| SEC-AUTH-02 | Staff signs in, or creates a business, before opening the verification link. | 403 `EMAIL_NOT_VERIFIED`; no business created | Vitest + Supertest | `apps/api/test/security/auth-staff.test.ts` |
| SEC-AUTH-03 | Staff signs out, then reuses the old cookie and old bearer token; changes password, then another device's session is used. | 401 for both after sign-out; other sessions 401 after the password change | Vitest + Supertest | `apps/api/test/security/auth-staff.test.ts` |
| SEC-AUTH-04 | Shopper session idle for 7 days, or older than 30 days with regular use (injected clock); sign-in with a planted session cookie; logout then reuse. | 401 after expiry; planted session revoked and a new token issued; token refused after logout | Vitest + Supertest | `apps/api/test/security/auth-shopper.test.ts` |
| SEC-AUTH-05 | Every `Set-Cookie` on the dashboard and store hosts is parsed. The staff cookie is looked for on store and api host responses. | Exact attributes: `__Host-` prefix, `Secure`, `Path=/`, no `Domain`, `HttpOnly`, `SameSite=Lax`; staff cookie never set on a store or api host | Vitest + Supertest; Playwright on real hosts | `apps/api/test/security/cookies.test.ts`, `tests/e2e/security/cookies.spec.ts` |
| SEC-AUTH-06 | The database is searched for plain codes and tokens after sign-in; a code is used twice, after 10 minutes, after a newer code replaced it, and at another store. | No plain code or token stored (HMAC or SHA-256 only); every reuse refused | Vitest + Supertest | `apps/api/test/security/auth-shopper.test.ts` |
| SEC-ABUSE-01 | 20 wrong staff passwords for one account from one IP, and spread across 5 IPs; then the right password. | Rate limited (429) per IP and per account; error message identical for wrong password and unknown account | Vitest + Supertest | `apps/api/test/security/auth-abuse.test.ts` |
| SEC-ABUSE-02 | Shopper code requests: 4 for one email at one store in 15 minutes; 11 from one IP in 10 minutes. | Fourth request answered 202 with the same body but no email sent; eleventh answered 429 | Vitest + Supertest | `apps/api/test/security/auth-abuse.test.ts` |
| SEC-ABUSE-03 | Five wrong codes then the right one; 11 tries for one email across several codes within an hour. | All six refused (code burned); eleventh try refused | Vitest + Supertest | `apps/api/test/security/auth-abuse.test.ts` |
| SEC-ABUSE-04 | Known and unknown email on the shopper code request, staff sign-in and staff password-reset request; 200 samples each. | Same status, body and headers; median response time within a few milliseconds | Vitest + Supertest | `apps/api/test/security/enumeration.test.ts` |
| SEC-ABUSE-05 | Password reset: token used twice, used after 1 hour, used for another account; reset completed, then old sessions used. | Reuse and expired tokens refused; old sessions 401 after reset | Vitest + Supertest | `apps/api/test/security/auth-staff.test.ts` |
| SEC-ABUSE-06 | Two api instances share one database; requests alternate between them for the SEC-ABUSE-01 to 03 limits. | Limits hold across instances (counters in PostgreSQL) | Vitest + Supertest (two app instances in one test) | `apps/api/test/security/auth-abuse.test.ts` |
| SEC-ABUSE-07 | Many cash-on-delivery guest orders from one IP, and from one phone number across IPs; a phone or email blocked by staff places an order. | Rate limited per IP and per phone; blocked phone or email refused | Vitest + Supertest | `apps/api/test/security/order-abuse.test.ts` |
| SEC-ABUSE-08 | General rate limits outside auth: requests above the limit on a `/store` route from one IP, on `/admin` routes from one signed-in user, on `/integrations` from one API key; then the same volume from a second IP, user or key; the same test with requests alternating between two api instances. | 429 problem details with `Retry-After` once over the limit; the second IP, user or key is not affected; limits hold across instances | Vitest + Supertest | `apps/api/test/security/rate-limits.test.ts` |

PoC evidence: SEC-AUTH-01, 02, 03 (sign-out only), 05 (`session_token` only) passed in the Better Auth PoC. SEC-AUTH-04, SEC-AUTH-06, SEC-ABUSE-02, 03 and the shopper half of SEC-ABUSE-04 (median within 3 ms) passed in the shopper auth PoC. Staff rate limiting was switched off in the Better Auth PoC, so SEC-ABUSE-01 and the staff half of SEC-ABUSE-04 are untested; revoke-on-password-change and password reset were not tested.

In the product (task 22): SEC-AUTH-04, SEC-AUTH-05 (store cookie), SEC-AUTH-06, SEC-ABUSE-02, the shopper code half of SEC-ABUSE-04 (60 samples each, medians within 10 ms), SEC-TEN-02 (session only; the cart cookie comes with task 20) and SEC-AUTHZ-01 for `/store/me` run in `apps/api/test/security/auth-shopper.test.ts`. SEC-IDOR-02 is covered only for the profile until orders and addresses exist.

## 7. Payment confirmation and webhook spoofing

The MVP takes cash on delivery and manual bank transfer, so in the MVP only SEC-WH-07 guards real money movement; SEC-WH-08 (payment data stays hidden) also applies from the MVP. Gateway webhooks arrive after launch (Khalti, eSewa, Fonepay). The webhook tests are written against a test provider adapter when the webhook framework is built, then repeated per real provider using its sandbox. Where a provider sends no signature, the adapter relies on the status re-fetch, and SEC-WH-05 becomes the main test.

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-WH-01 | Webhook with a wrong signature; with a valid signature but a body changed after signing (one field edited, or JSON re-serialized). | 401; order stays unpaid; event logged | Vitest unit on the verifier + Supertest | `apps/api/src/modules/payments/webhook-signature.test.ts`, `apps/api/test/security/webhooks.test.ts` |
| SEC-WH-02 | Webhook with no signature header, or an empty one. | 401; no state change | Vitest + Supertest | `apps/api/test/security/webhooks.test.ts` |
| SEC-WH-03 | Correctly signed event with a timestamp outside the tolerance window. | Refused; no state change | Vitest + Supertest | `apps/api/test/security/webhooks.test.ts` |
| SEC-WH-04 | The same valid event delivered twice, and 10 times concurrently. | Processed once (`unique (provider, provider_event_id)`); later deliveries answered 2xx and ignored; one payment row, one audit row | Vitest + Supertest | `apps/api/test/security/webhooks.test.ts` |
| SEC-WH-05 | Valid signature, but the provider's status lookup (mocked) says unpaid, or reports a different amount or currency than the order. | Order stays unpaid; mismatch flagged for staff | Vitest + Supertest with a mocked provider | `apps/api/test/security/webhooks.test.ts` |
| SEC-WH-06 | Valid event for an unknown payment reference, or for a payment that belongs to another tenant than the one in the payload. | Ignored and logged; tenant taken from our payment record, never from the payload | Vitest + Supertest | `apps/api/test/security/webhooks.test.ts` |
| SEC-WH-07 | Manual confirmation of a bank-transfer or COD payment: without `payments:confirm`, without a reference number, twice, on another tenant's order. | 403, 422, idempotent, 404 respectively; a successful confirmation writes one audit row with user, time and IP | Vitest + Supertest | `apps/api/test/security/payments-manual.test.ts` |
| SEC-WH-08 | Sensitive payment data stays hidden: the shopper's order and status-link responses, the staff order list, and logs captured during checkout and payment confirmation are searched for the merchant's full bank details beyond what they chose to show, other shoppers' transfer references and screenshots (screenshot cases only if that proposed field is built), and (after launch) provider credentials and webhook signing secrets. If built, a transfer screenshot is fetched without a signed URL and by a staff member without `orders:read`. | None of the values appear where they should not; screenshot fetch refused (403 or 404); provider secrets are write-only in settings responses | Vitest + Supertest; Vitest (log capture) | `apps/api/test/security/payment-data.test.ts` |

## 8. File upload abuse

**Built for product images (roadmap task 17).** `apps/api/test/security/uploads.test.ts` covers SEC-UPLOAD-01 to 05 and, for 06, the rules that exist with the disk driver (see below), plus authorization per role, cross-tenant and nested-id (SEC-IDOR-04) cases for image routes. The pipeline cases of SEC-UPLOAD-03 and 05 are also unit-tested in `apps/api/test/storage/image-pipeline.test.ts` (the planned `src/.../image-pipeline.test.ts` location is not used: the api's tests live in `test/`). Not yet run: the 413 case through Caddy (`tests/e2e/security/limits.spec.ts`; Caddy's limit is in `infrastructure/caddy/snippets/routes.caddy`), the S3 driver, and RustFS. SEC-UPLOAD-06 as written assumes a private bucket with signed URLs; the disk driver has none, so the test asserts instead that the dashboard route needs a session with `products:read`, the public route answers only for published products of the host's own store (404 for draft, another store's host, the dashboard host and unknown hosts), and made-up keys and unlisted sizes are 404.

**Built for the store logo (roadmap task 28).** `apps/api/test/security/logo-upload.test.ts` covers roles, SEC-UPLOAD-01, 02, 03 (appended payload), 04 (direct to Nest only), 05 and 06, and that one store cannot name, preview or fetch another store's logo.

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-UPLOAD-01 | SVG upload, including an SVG sent as `image/png` and named `.png`. | Rejected (422); nothing stored | Vitest + Supertest | `apps/api/test/security/uploads.test.ts` |
| SEC-UPLOAD-02 | Renamed executable, HTML file and PDF named `.jpg` with `image/jpeg`. | Rejected by magic-byte check | Vitest + Supertest | `apps/api/test/security/uploads.test.ts` |
| SEC-UPLOAD-03 | Polyglot image (valid JPEG with a ZIP or script appended); image with an oversized pixel count (decompression bomb). | Polyglot re-encoded so the stored file has no trailing payload; pixel bomb refused by the pixel limit in sharp | Vitest (worker image pipeline) + Supertest | `apps/api/src/platform/storage/image-pipeline.test.ts`, `apps/api/test/security/uploads.test.ts` |
| SEC-UPLOAD-04 | 10 MB plus one byte, and 50 MB, through Caddy and directly to Nest. | 413 at both layers | Vitest + Supertest; Playwright request through Caddy | `apps/api/test/security/uploads.test.ts`, `tests/e2e/security/limits.spec.ts` |
| SEC-UPLOAD-05 | Upload a JPEG with EXIF GPS data and a filename like `../../etc/passwd.jpg`. | Stored image re-encoded, EXIF stripped; object key random, filename never used in the path; served with correct `Content-Type` and `nosniff` | Vitest + Supertest | `apps/api/test/security/uploads.test.ts` |
| SEC-UPLOAD-06 | Private object fetched without a signed URL, with an expired signed URL, and with tenant A's signed URL format pointing at B's key; unpublished product media on the public path. | 403 or 404 in every case; only published product media is public | Vitest + Supertest against the disk driver (and RustFS once the S3 driver exists) | `apps/api/test/security/uploads.test.ts` |

## 9. Row-level security

These tests run against PostgreSQL directly, logging in as the real roles. They protect the last layer: a query that forgets its tenant filter. See [multi-tenant isolation](../architecture/multi-tenancy.md) for the design. All live in `packages/db/test/rls/` and use Vitest with `pg`, unless noted.

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-RLS-01 | For every table with a `tenant_id` column (list read from the catalog, not hand-written): seed A and B, then as `app_user` with A set, select, update and delete B's rows by id and without a filter. | Only A's rows visible; 0 rows changed for B | Vitest + `pg` (generated per table) | `packages/db/test/rls/tenant-tables.test.ts` |
| SEC-RLS-02 | As `app_user` with no tenant set: select and insert on every tenant table. | 0 rows; insert rejected with "new row violates row-level security policy" | Vitest + `pg` | `packages/db/test/rls/no-context.test.ts` |
| SEC-RLS-03 | With A set, insert a row with B's `tenant_id`, and update A's row to B's `tenant_id`. | Rejected by `with check` | Vitest + `pg` | `packages/db/test/rls/with-check.test.ts` |
| SEC-RLS-04 | Transaction-local context: `set_config('app.tenant_id', A, true)` in a transaction, COMMIT, then a new transaction on the same backend (same `pg_backend_pid()`) sets nothing. | Setting reads back as empty string; `app.current_tenant_id()` returns NULL without an error; 0 rows | Vitest + `pg` | `packages/db/test/rls/transaction-local.test.ts` |
| SEC-RLS-05 | Same as SEC-RLS-04 but the first transaction ends with ROLLBACK, and with an error thrown inside `TenantDb.run`. | Setting gone; 0 rows | Vitest + `pg`; Vitest on `TenantDb` | `packages/db/test/rls/transaction-local.test.ts`, `apps/api/src/platform/tenancy/tenant-db.test.ts` |
| SEC-RLS-06 | In-process `pg` pool of size 1: requests for A, B, then none, in sequence on one connection. | Each sees only its own rows; the "none" request sees 0 rows | Vitest + `pg` | `packages/db/test/rls/pooling.test.ts` |
| SEC-RLS-07 | PgBouncer in transaction mode with one server connection: client 1 sets A locally, client 2 queries with nothing set. | Client 2 sees 0 rows on the same server connection | Vitest + `pg` with PgBouncer service | `packages/db/test/rls/pgbouncer.test.ts` |
| SEC-RLS-08 | Concurrency: 1,000 interleaved requests for A and B through the real api on a pool of 2. | Every response contains only the caller's rows | Vitest + Supertest | `apps/api/test/security/rls-concurrency.test.ts` |
| SEC-RLS-09 | Control test: session-level `set_config(..., false)` and `SET` are used deliberately, and a lint test feeds code using them to the ESLint rule. | The session-level version leaks (proving the suite can detect a leak); the lint rule flags both forms | Vitest + `pg`; ESLint rule test | `packages/db/test/rls/session-leak-control.test.ts`, `packages/config/eslint/rules/*.test.ts` |
| SEC-RLS-10 | `app_user` tries: `SET ROLE` to every other role, `SET SESSION AUTHORIZATION`, `CREATE TABLE`, `CREATE FUNCTION`, `ALTER TABLE ... DISABLE ROW LEVEL SECURITY`, `DROP POLICY`, `ALTER ROLE ... BYPASSRLS`, run a maintenance function. | All denied | Vitest + `pg` | `packages/db/test/rls/roles-app-user.test.ts` |
| SEC-RLS-11 | `app_worker` with no tenant set: reads the job table and a business table; then with the job's tenant set. | Sees all jobs and 0 business rows; then only that tenant's business rows | Vitest + `pg` | `packages/db/test/rls/roles-worker.test.ts` |
| SEC-RLS-12 | `app_worker` tries: insert products with no tenant, read sessions, `SET ROLE app_xtenant`, open a 6th connection. | All refused | Vitest + `pg` | `packages/db/test/rls/roles-worker.test.ts` |
| SEC-RLS-13 | Cross-tenant maintenance functions (`SECURITY DEFINER`, owned by `app_xtenant`): run as `app_worker`, as `app_user`, as `PUBLIC`; session purge with expired and live sessions in two tenants; `app_backup` dumps, then tries to delete. | Only `app_worker` can run them; purge deletes only expired sessions; `app_backup` reads all rows and cannot write; `app_user` cannot dump | Vitest + `pg` | `packages/db/test/rls/roles-xtenant-backup.test.ts` |
| SEC-RLS-14 | FORCE and views: the table owner (`app_owner`, via `SET ROLE` from `app_migrate`) selects from a tenant table; a view queried as `app_user`; a migration backfill as `app_owner`. | Owner sees 0 rows under FORCE; views apply the caller's policy (`security_invoker`); backfill touches 0 rows, so migration tests compare row counts and use `app_xtenant` with a one-off grant | Vitest + `pg` | `packages/db/test/rls/force-and-views.test.ts` |
| SEC-RLS-15 | CI audit query: fails if a role outside `postgres`, `app_xtenant`, `app_backup` has `BYPASSRLS`; `app_xtenant` can log in or has members; a tenant table lacks ENABLE, FORCE, `app_owner` ownership or a permissive policy; a view lacks `security_invoker`; a `SECURITY DEFINER` function lacks a pinned `search_path` or is executable by `PUBLIC` or `app_user`; a runtime role owns or can create objects. A second test plants one fault of each kind in a scratch database. | Audit returns no rows on the real schema; each planted fault is reported | Vitest + `pg` running the SQL file | `packages/db/sql/audit/rls-audit.sql`, `packages/db/test/rls/audit.test.ts` |

PoC evidence: every case in this section except SEC-RLS-08 (concurrency through the api) was run by the RLS spike (33 of 33 checks; audit caught 4 of 4 planted faults) in `phase0-review/rls/`. Login restrictions per container network and `scram-sha-256` were not tested (the spike used trust authentication); they are covered by a Compose and `pg_hba.conf` check under `SEC-OPS-05`.

## 10. Supporting controls

These tests are referenced by the controls checklist and protect the areas above.

| ID | Test case | Expected | Tool | Location |
| --- | --- | --- | --- | --- |
| SEC-CSRF-01 | Cookie-bearing POST, PATCH and DELETE to `/admin` and `/store` writes from a foreign origin page. | 403; nothing written | Playwright (real foreign origin) + Vitest + Supertest | `tests/e2e/security/csrf.spec.ts`, `apps/api/test/security/csrf.test.ts` |
| SEC-CSRF-02 | Same requests with no `Origin` header. | 403 | Vitest + Supertest | `apps/api/test/security/csrf.test.ts` |
| SEC-CSRF-03 | `Origin` correct but `Sec-Fetch-Site: same-site` (sibling subdomain, the self-hosted case); bearer requests on the api host. | 403 for the same-site cookie request; bearer requests unaffected | Vitest + Supertest | `apps/api/test/security/csrf.test.ts` |
| SEC-HDR-01 | Every HTML response on dashboard and store hosts. | CSP with a per-request nonce, no `unsafe-inline` or `unsafe-eval` for scripts, `frame-ancestors` set; nonce differs between requests | Playwright | `tests/e2e/security/headers.spec.ts` |
| SEC-HDR-02 | Header snapshot per host type; plain HTTP request. | HSTS, `nosniff`, `Referrer-Policy` present, no `Server` header; HTTP redirects to HTTPS | Playwright through Caddy | `tests/e2e/security/headers.spec.ts` |
| SEC-HDR-03 | Preflight and simple requests from a foreign origin to every host; a `Cookie` header sent to the api host. | No `Access-Control-Allow-*` headers; the api does not see the cookie | Playwright through Caddy | `tests/e2e/security/headers.spec.ts` |
| SEC-HDR-04 | Caddy's TLS ask endpoint with an unknown domain; `/internal/*` requested from outside. | Non-2xx; 404 | Vitest + Supertest (built); Playwright through Caddy (planned) | `apps/api/test/security/tls-ask.test.ts`, `tests/e2e/security/headers.spec.ts` |
| SEC-LOG-01 | A test-only route forces an internal error and a database error. | 500 problem details with `requestId`; no stack trace, SQL, file path or library version | Vitest + Supertest | `apps/api/test/security/errors.test.ts` |
| SEC-LOG-02 | Log output captured during the whole auth and checkout suites is searched for known secret values (passwords, tokens, codes, API keys, cookies). | None found; redaction markers present | Vitest (log capture) | `apps/api/test/security/log-redaction.test.ts` |
| SEC-AUDIT-01 | Each audited action (sign-in failure, role change, invitation, API key create and delete, payment confirmation, refund, cancellation, settings and domain change, export). | Exactly one audit row each, with actor, tenant, time and IP | Vitest + Supertest | `apps/api/test/security/audit.test.ts` |
| SEC-AUDIT-02 | `app_user` updates and deletes an audit row. | Denied | Vitest + `pg` | `packages/db/test/rls/audit-append-only.test.ts` |
| SEC-OPS-01 | Read `docker compose config`. | Fails if the worker or backup database credential appears in the api or web service | CI script | `infrastructure/scripts/ci/check-compose-secrets.ts` |
| SEC-OPS-02 | Secret scanning on every push. | Build fails on a detected secret | gitleaks (or GitHub secret scanning) | `.github/workflows/ci.yml` |
| SEC-OPS-03 | Dependency and image scan. | Fails on known high or critical vulnerabilities without a recorded exception | OSV-Scanner, Dependabot, Trivy | `.github/workflows/ci.yml` |
| SEC-OPS-04 | Restore the latest dump into a fresh database and compare row counts; monthly manual drill on a scratch VPS. | Counts match; drill logged | CI script + release checklist | `infrastructure/scripts/ci/restore-test.sh`, `docs/operations/restore-log.md` |
| SEC-OPS-05 | Compose lint and staging port scan; `pg_hba.conf` check. | Only `caddy` publishes ports; app services have `user` and `read_only: true`; staging exposes only 80 and 443; each database role allowed only from its own network with `scram-sha-256` | CI script; nmap in the release job | `infrastructure/scripts/ci/check-compose.ts` |

Built from the [Phase 2 review](./review-phase2.md), in `apps/api/test/security/`: `review-staff.test.ts` (invitation authority, lockout, audit rows; parts of SEC-PRIV-01, SEC-ABUSE-01 and SEC-AUDIT-01), `review-signup.test.ts` (invited addresses), `review-platform.test.ts` (the reset-link case of SEC-LOG-02, bad input, query timeout) and `tls-ask.test.ts` (SEC-HDR-04).

## Master specification §11 cross-check

§11 of [the master specification](../specs/01-master-specification.md) asks for security tests in eight areas. Each one, word for word, with the section of this plan that covers it:

| §11 "Create security tests for" | Covered in |
| --- | --- |
| Unauthorized access. | [1. Unauthorized access and function-level authorization](#1-unauthorized-access-and-function-level-authorization) (`SEC-AUTHZ-01` to `SEC-AUTHZ-05`) |
| Cross-tenant access. | [2. Cross-tenant access](#2-cross-tenant-access) and [9. Row-level security](#9-row-level-security) |
| Privilege escalation. | [3. Privilege escalation](#3-privilege-escalation) |
| IDOR. | [4. Insecure direct object references (IDOR)](#4-insecure-direct-object-references-idor) |
| Invalid input. | [5. Invalid input and injection](#5-invalid-input-and-injection) |
| Authentication abuse. | [6. Authentication abuse](#6-authentication-abuse) |
| Payment webhook spoofing. | [7. Payment confirmation and webhook spoofing](#7-payment-confirmation-and-webhook-spoofing) |
| File upload abuse. | [8. File upload abuse](#8-file-upload-abuse) |

The "Never expose" items in §11 (password hashes, session tokens, API secrets, internal stack traces, sensitive payment data) are tested by `SEC-INPUT-03`, `SEC-LOG-01`, `SEC-LOG-02` and `SEC-WH-08`; general rate limiting by `SEC-ABUSE-07` and `SEC-ABUSE-08`.

§11 also says: "Do not claim security compliance without documented testing." No document or release note may call the platform compliant with OWASP ASVS or any other standard until these tests exist in the product codebase, pass in CI, and the phase report lists the run. Passing Phase 0 proof-of-concept checks is not that evidence.

## When the tests run

| Trigger | Runs |
| --- | --- |
| Every pull request | All Vitest, Supertest and RLS tests in this file; the RLS audit; the test-ID check; lint rules; secret, dependency and Compose checks; Playwright security specs against the Compose stack |
| Before each release | Everything above, plus image scanning, the restore test, the staging port scan and webhook tests against each live provider's sandbox (once gateways exist) |
| When an auth package is upgraded | The full section 6 suite must pass before the upgrade merges (better-auth, @better-auth/api-key and the NestJS adapter are pinned exactly) |

A failing security test blocks the merge. A test may be skipped only with a linked issue and an expiry date in the skip reason, and the test-ID check counts a skipped test as missing.

## Related documents

- [Controls checklist](./controls-checklist.md)
- [Threat model](./threat-model.md)
- [Authentication and authorization](./authentication.md)
- [Multi-tenant isolation](../architecture/multi-tenancy.md)
- [API conventions](../api/conventions.md)
- [Testing strategy](../testing/strategy.md)
