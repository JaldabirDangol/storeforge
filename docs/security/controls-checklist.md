# Security controls checklist

This checklist lists every security control the master specification's security section (§11) asks for, and says how the approved Phase 0 design implements each one, which OWASP ASVS 5.0 chapter and OWASP API Security Top 10 (2023) item it answers, which test will prove it, and where it stands today. Nothing here is built yet. A control is marked "Planned" unless a Phase 0 proof of concept actually exercised it; those PoCs were throwaway code (kept under `phase0-review/`), so even a PoC-tested control still has to be rebuilt and re-tested in the real codebase. The detailed test cases are in [security-tests.md](./security-tests.md); the threats behind the controls are in [threat-model.md](./threat-model.md).

## How to read the status column

| Status | Meaning |
| --- | --- |
| Planned | Designed and approved, not built, not tested. |
| Planned, PoC-tested | Not built in the product yet. A Phase 0 proof of concept on real PostgreSQL 16 ran the behaviour and passed. The PoC test becomes the starting point of the Phase 1 test. |
| Partly PoC-tested | The PoC covered part of the control (named in the row); the rest is untested. |
| Tested | Built in the product and its tests pass in CI. Used only with a link to the CI run or the phase report that records it. No control has this status yet. |

Phase 0 evidence referred to below:

- RLS spike: 33 of 33 checks passed on PostgreSQL 16.15 and PgBouncer 1.22 in transaction mode, plus a CI audit query that caught 4 of 4 planted faults. `phase0-review/rls/`
- Better Auth PoC: 24 of 24 HTTP tests passed after three fixes in our own code (NestJS 12.7.2, better-auth 1.7.30). `phase0-review/better-auth-poc/`
- Shopper auth PoC: 23 of 23 checks passed. `phase0-review/shopper-auth-poc/`

ASVS references use the ASVS 5.0 chapter numbers (V1 Encoding and Sanitization, V2 Validation and Business Logic, V3 Web Frontend Security, V4 API and Web Service, V5 File Handling, V6 Authentication, V7 Session Management, V8 Authorization, V11 Cryptography, V12 Secure Communication, V13 Configuration, V14 Data Protection, V15 Secure Coding and Architecture, V16 Security Logging and Error Handling). The target is ASVS Level 2, as set in the [threat model](./threat-model.md). API Security Top 10 items: API1 Broken Object Level Authorization, API2 Broken Authentication, API3 Broken Object Property Level Authorization, API4 Unrestricted Resource Consumption, API5 Broken Function Level Authorization, API6 Unrestricted Access to Sensitive Business Flows, API7 Server Side Request Forgery, API8 Security Misconfiguration, API9 Improper Inventory Management, API10 Unsafe Consumption of APIs.

Test IDs in the "Test" column (for example `SEC-TEN-01`) refer to [security-tests.md](./security-tests.md).

## Controls

### Authentication and sessions

| Control | How we implement it (approved design) | ASVS 5.0 / API Top 10 | Test that proves it (planned) | Status |
| --- | --- | --- | --- | --- |
| Password hashing with Argon2id | Staff passwords go through Better Auth's custom `password.hash` / `verify` with `@node-rs/argon2`: Argon2id, memory 19 MiB, 2 iterations, 1 lane (OWASP floor), tuned on the target VPS. Minimum length 10. Shopper sign-in has no password in the MVP (emailed code); if one is added later it uses the same helper. See [authentication.md](./authentication.md). | V11 (password hashing), V6 / API2 | Integration test reads the stored hash and asserts the `$argon2id$v=19$m=19456,t=2,p=1` prefix; unit test that verify fails on a wrong password. `SEC-AUTH-01` | Built and tested in Phase 1b (`apps/api/test/auth/rules.test.ts`, case 1c) |
| Email verification before use | Staff cannot sign in or create a business until the emailed link is opened. Reset tokens single-use, 1-hour expiry, sent through the outbox. | V6 / API2 | Sign-in before verification returns 403 `EMAIL_NOT_VERIFIED`. `SEC-AUTH-02` | Staff side built and tested in Phase 1b (case 1a; reset single use and 1 hour in `abuse.test.ts`); reset email goes through a mailer port until the outbox exists |
| Server-side sessions with expiry and revocation | Staff: Better Auth database sessions, 7-day sliding expiry, revoked on password change and sign-out (cookie and bearer token both die). Shoppers: our own `customer_session`, 32 random bytes, only the SHA-256 stored, 7 days idle or 30 days total, new session on every sign-in (planted cookie revoked). | V7 / API2 | Old cookie and old bearer get 401 after sign-out; idle and absolute expiry return 401; sign-in with a planted session cookie issues a new token. `SEC-AUTH-03`, `SEC-AUTH-04` | Staff side built and tested in Phase 1b, including revoke on password change and reset (`abuse.test.ts`); shopper side built and tested (`SEC-AUTH-04` in `auth-shopper.test.ts`) |
| Secure cookies | Every session cookie uses the `__Host-` prefix (`Secure`, `Path=/`, no `Domain`), `HttpOnly`, `SameSite=Lax`, set only on its own host: staff cookie on the dashboard host, `__Host-store_session` and `__Host-store_cart` on each store host. Better Auth needs explicit cookie-name configuration (`useSecureCookies: false`, `secure: true`, explicit names). Hosted stores live on a separate registrable domain. See [deployment](../deployment/architecture.md). | V3 (cookie setup), V7 / API2, API8 | Assert `Set-Cookie` attributes exactly; assert the staff cookie is never set on a store or api host. `SEC-AUTH-05` | Staff cookie built and tested in Phase 1b: every Better Auth cookie is renamed `__Host-…` and the handler answers only on the dashboard host (cases 1b, 5g); store cookies planned |
| Auth throttling and brute-force limits | Staff: strict per-IP and per-account limits on `/api/v1/auth/*`, generic error messages. Shoppers: 3 codes per email per store per 15 min (extra requests silently dropped), 10 code requests per IP per 10 min (429), 5 wrong tries burn a code, 10 tries per email per hour. Counters live in PostgreSQL so all api instances share them. | V6 (brute force), V2 (anti-automation) / API2, API4 | 20 wrong staff passwords get rate-limited without revealing the account; shopper limits as listed. `SEC-ABUSE-01` to `SEC-ABUSE-06` | Staff limits built and tested: per IP, per account and address, per account, and per known device, in PostgreSQL (`abuse.test.ts`, `security/review-staff.test.ts`). Shopper limits built and tested (`SEC-ABUSE-02` and the try limits in `auth-shopper.test.ts`). |
| No account enumeration | Shopper code request always returns 202 with the same body for known and unknown emails (sign-up and sign-in are one flow). Staff sign-in returns one generic error. | V6 / API2 | Same status, body and headers for known and unknown email; median timing within a few ms. `SEC-ABUSE-04` | Staff side built and tested in Phase 1b for status and body (`abuse.test.ts`); timing not measured; Shopper code request built and tested with a timing check (`SEC-ABUSE-04`) |
| One-time codes stored safely | Shopper codes are 6 digits, valid 10 minutes, single use, stored as an HMAC keyed with a server secret (a plain SHA-256 of 6 digits can be brute-forced). | V6, V11 / API2 | No plain code or token in the database; code used twice, after 10 minutes, after replacement, or at another store is refused. `SEC-AUTH-06` | Built and tested (`SEC-AUTH-06` in `auth-shopper.test.ts`) |
| MFA for staff | Better Auth `twoFactor` plugin (TOTP and backup codes), enforceable per business for owners and admins. After launch, not in the MVP. | V6 / API2 | To be written when built. | Built as optional per account (`apps/api/test/auth/two-factor.test.ts`); not yet enforceable per business. See [authentication.md](./authentication.md#staff-two-factor-sign-in-as-built) |

### Request integrity and browser protections

| Control | How we implement it (approved design) | ASVS 5.0 / API Top 10 | Test that proves it (planned) | Status |
| --- | --- | --- | --- | --- |
| CSRF protection | Better Auth checks `Origin` and Fetch Metadata on its own `/api/v1/auth/*` routes. Our own Origin middleware covers every other cookie-bearing state-changing request: `Origin` must equal the host's own origin, and where the browser sends it `Sec-Fetch-Site` must be `same-origin`; otherwise 403. Applies to `/admin` and to `/store` writes. Native apps use bearer tokens on the cookie-less api host. | V3 (browser origin separation) / API8 | Cookie POST from another origin, with no Origin, and with `Sec-Fetch-Site: same-site` all get 403. `SEC-CSRF-01` to `SEC-CSRF-03` | Staff auth routes and our `/admin` routes built and tested in Phase 1b, including no Origin and `Sec-Fetch-Site: same-site` (cases 5d to 5f); store routes built with the cart (task 20), tested in `apps/api/test/cart/cart.test.ts` |
| CORS allowlist | No CORS at all: each browser frontend calls `/api` on its own host through Caddy, so the api never sends `Access-Control-Allow-Origin`. Mobile apps and integrations use the api host, which takes only bearer tokens and API keys and strips `Cookie`. If CORS is ever needed it will be an explicit allowlist per host, never `*` with credentials. | V3 (browser security headers) / API8 | Preflight and simple requests from a foreign origin get no `Access-Control-Allow-*` headers; a `Cookie` header sent to the api host is not seen by the api. `SEC-HDR-03` | Planned |
| Host and audience separation | Caddy forwards only the listed paths per host; a `HostAudienceGuard` in the api answers 404 for any path not meant for that host (for example `/api/v1/admin/*` on a store host). `X-Forwarded-Host` trusted only from the internal network. | V4, V13 / API5, API9 | Every admin route on a store host and every store route on the dashboard host returns 404. `SEC-AUTHZ-05` | Planned |
| Content Security Policy | Strict CSP set by the web app with a per-request nonce, no inline script, no `unsafe-eval`. Separate policies for dashboard and storefront hosts. | V3 / API8 | Every HTML response has a CSP header with a nonce and no `unsafe-inline` for scripts; a Playwright test injects an inline script into a product description and checks it does not run. `SEC-HDR-01`, `SEC-XSS-02` | Planned |
| Security headers | Caddy sets `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and removes `Server`. The web app adds CSP and `frame-ancestors` (clickjacking). HTTPS everywhere via Caddy automatic HTTPS. | V3, V12 / API8 | Header snapshot test on each host type; HTTP redirects to HTTPS. `SEC-HDR-02` | Planned |
| On-demand TLS restricted | Caddy asks `/internal/tls/ask?domain=` before issuing a certificate; the api answers 2xx only for a verified `tenant_domain` row. `/internal` is never forwarded from outside. | V12, V13 / API8 | Unknown domain gets a non-2xx answer; `/internal/*` from outside gets 404. `SEC-HDR-04` | Built and tested in the api (`security/tls-ask.test.ts`); not yet exercised against a real certificate authority |

### Input handling

| Control | How we implement it (approved design) | ASVS 5.0 / API Top 10 | Test that proves it (planned) | Status |
| --- | --- | --- | --- | --- |
| Input validation | Every request body, query and param is validated by a Zod schema from `packages/contracts` through a Nest validation pipe. Unknown fields are rejected. List endpoints declare an allowlist of filter and sort fields; `limit` capped at 100. Errors return RFC 9457 problem details with status 422. See [API conventions](../api/conventions.md). | V2, V4 / API3, API4 | Invalid, oversized and extra-field payloads get 422, nothing written. `SEC-INPUT-01` to `SEC-INPUT-05` | Planned |
| Mass assignment and response shaping | Explicit Zod request and response schemas; responses only contain declared fields, so hidden columns (hashes, internal flags, other tenants' ids) cannot leak and clients cannot set fields like `tenantId`, `role` or `status`. | V2, V4 / API3 | Request with `tenantId`, `role` or `paidAt` added is rejected; response snapshot contains only declared fields. `SEC-INPUT-03` | Planned |
| Business-logic integrity (pricing) | Server re-prices every checkout line from the database; client totals and prices are ignored. `Idempotency-Key` required on checkout, payment and refund endpoints. | V2 / API6 | Checkout with a changed price in the body uses the server price; same key with different body returns 422. `SEC-INPUT-06`, `SEC-INPUT-07` | Built for checkout (task 21), tested in `apps/api/test/store/checkout.test.ts`; payment and refund endpoints planned |
| Sanitization of rich text | Product descriptions and other rich text are sanitized on save with an allowlist (no `<script>`, no `style`, no event attributes, no `javascript:` URLs). | V1 / API8 | Stored description with script, `onerror` and `javascript:` comes back stripped. `SEC-XSS-01` | Planned |
| SQL injection prevention | All queries through Drizzle with bound parameters; tenant id set with `set_config('app.tenant_id', $1, true)` as a bound parameter; no SQL built from input. Sort and filter fields come from allowlists, never from raw strings. RLS limits damage but does not stop injected SQL (injected code could set another tenant id), so parameterisation is the real control. | V1, V15 / API8 | Injection strings in every filter, sort and search parameter return 422 or an empty result, never an error or extra rows; a lint rule bans `sql.raw` with non-constant input. `SEC-INPUT-04` | Planned |
| XSS prevention | React escaping by default; `dangerouslySetInnerHTML` only for sanitized rich text (lint rule enforces the single allowed wrapper); strict CSP as a second layer; merchant content runs on store hosts, a different site from the dashboard. | V1, V3 / API8 | Playwright: script payloads in product name, description, customer name and address render as text on storefront and dashboard. `SEC-XSS-02`, `SEC-XSS-03` | Planned |
| Safe file uploads | Type checked by magic bytes, 10 MB limit (also at Caddy), images re-encoded on upload (sharp in the worker), SVG refused, private bucket, random object keys, short-lived signed URLs; only published product media is served through a public read-only path. | V5 / API4, API8 | SVG, renamed executable, polyglot image and 50 MB file rejected; uploaded image is re-encoded and its EXIF stripped. `SEC-UPLOAD-01` to `SEC-UPLOAD-06` | Built for product images (task 17) and the store logo (task 28) with the disk driver; tests in `apps/api/test/security/uploads.test.ts` and `logo-upload.test.ts`. Differences from the plan: no signed URLs (the disk driver has no private bucket; dashboard previews need a session, the public path needs a published product), re-encoding runs in the api request, not the worker. Not yet run through Caddy. |
| Rate limiting (all API traffic) | Separate from auth throttling: every route has a limit per audience, `/store` per IP (with a stricter limit on checkout and order creation, plus per-phone limits on cash-on-delivery guest orders), `/admin` per signed-in user, `/integrations` per API key. Counters live in PostgreSQL (a small counter table) so every api instance shares them; moved to Redis only if measured load needs it. Over the limit returns 429 problem details with `Retry-After`. Exact numbers are set in Phase 1b and recorded in [API conventions](../api/conventions.md). | V2 (anti-automation), V4 / API4, API6 | Requests over each audience's limit get 429 with `Retry-After`; a different user, key or IP is not affected; limits hold across two api instances. `SEC-ABUSE-07`, `SEC-ABUSE-08` | Built for `/admin` (per staff member) and `/store` (per address), with the stricter cart, checkout and COD limits (`apps/api/test/security/rate-limits.test.ts`; numbers in [API conventions](../api/conventions.md)). `/integrations` does not exist yet |
| Request size and resource limits | 1 MB JSON body limit at Caddy and Nest (10 MB for upload routes), `statement_timeout` on database queries, `limit` at most 100, rate limits per audience: `/store` per IP, `/admin` per user, `/integrations` per key. | V2, V4 / API4 | 2 MB JSON body gets 413; `limit=1000` gets 422. `SEC-INPUT-05` | Built: 1 MiB at Caddy and in the api, 11 MB at Caddy for the two image uploads only, upload limits, `statement_timeout`, rate limits. The Caddy matchers were checked by hand against Caddy 2.11.9, not in CI |

### Authorization and tenant isolation

| Control | How we implement it (approved design) | ASVS 5.0 / API Top 10 | Test that proves it (planned) | Status |
| --- | --- | --- | --- | --- |
| Function-level authorization (RBAC) | Better Auth organization roles owner, admin, manager, staff mapped to `resource:action` permissions. Each controller method carries `@RequirePermission(...)`; our guard wraps `hasPermission` so a removed member gets 403, not 500. The frontend hides buttons for convenience only. See [authentication.md](./authentication.md). | V8 / API5 | Every `/admin` route with no session returns 401; as a member without the permission returns 403 (generated from the route list). `SEC-AUTHZ-01`, `SEC-AUTHZ-02` | Guard built and tested in Phase 1b (deny by default, `@Public()`, `@RequirePermission`, removed member 403; cases 3a to 3c); the generated route matrix comes with the first Phase 2 routes |
| No privilege escalation | An inviter can only grant roles at or below their own (`beforeCreateInvitation`); same rule for role changes (`beforeUpdateMemberRole`); owner change only through ownership transfer; all role changes audited. Invitations expire after 48 h and only the invited address can accept. | V8 / API5 | Manager invites an admin: refused. Staff user raises own role: 403 and audit entry. `SEC-PRIV-01` to `SEC-PRIV-05` | Built and tested in Phase 1b: invitations, role changes and removals follow the rank rule, owner never granted, refusals audited (`privilege.test.ts`) |
| Object-level authorization (IDOR) | Every lookup is `tenant_id = current and id = $id`, enforced by RLS even if the query forgets it; another tenant's row returns 404, never 403. Shopper resources also check `customer_id`. Guest order status links need their own random token. | V8 / API1 | Tenant A lists, gets, updates and deletes tenant B's ids: 404 or zero rows. Shopper A opens shopper B's order at the same store: 404. `SEC-IDOR-01` to `SEC-IDOR-05` | Partly PoC-tested (RLS and shopper session checks passed; the per-endpoint suite is not built) |
| Tenant isolation (RLS) | `tenant_id` on every tenant table with composite keys `(tenant_id, id)`; `TenantDb` wrapper sets the tenant with `set_config(..., true)` inside each request transaction; one permissive policy per table using `app.current_tenant_id()` = `nullif(current_setting('app.tenant_id', true), '')::uuid`; `ENABLE` and `FORCE ROW LEVEL SECURITY`; views with `security_invoker = true`; session-level `SET` / `set_config(..., false)` banned by lint. See [multi-tenancy](../architecture/multi-tenancy.md). | V8 (multi-tenant), V15 / API1 | Full RLS suite including pooled connections and worker role. `SEC-RLS-01` to `SEC-RLS-14` | Planned, PoC-tested (RLS spike 33/33) |
| RLS configuration audit | CI audit query fails the build if any role outside `postgres`, `app_xtenant`, `app_backup` has `BYPASSRLS`; a tenant table lacks ENABLE, FORCE, `app_owner` ownership or a permissive policy; a view lacks `security_invoker`; a `SECURITY DEFINER` function lacks a pinned `search_path` or is executable by `PUBLIC` / `app_user`; a runtime role owns or can create objects. | V13, V15 / API8 | `SEC-RLS-15` (audit), plus a test that plants faults and expects the audit to fail. | Planned, PoC-tested (caught 4 of 4 planted faults) |
| API key scope | `@better-auth/api-key` keys belong to one business, prefix `sk_org_`, shown once, stored hashed, with an explicit default permission set, never accepted as a user session, revocable, last-used time shown. | V8, V6 / API2, API5 | Key reads products but cannot write; deleted key gets 401; key not accepted on session-only routes; manager or non-member cannot mint. `SEC-AUTHZ-04` | Planned for Phase 4 with integrations (PoC-tested); not installed in Phase 1b |
| Payment confirmation and webhooks | Bank-transfer and COD payments marked paid only by `payments:confirm`, with a reference number and an audit row. Gateway webhooks (after launch) verify the provider signature on the raw body with a timestamp tolerance, are de-duplicated by `unique (provider, provider_event_id)`, and the payment status is re-fetched from the provider before any state change. | V2, V4 / API2, API10 | Bad signature, replayed event, stale timestamp and unknown payment all leave the order unpaid. `SEC-WH-01` to `SEC-WH-07` | Planned (webhooks only matter once gateways ship after launch; manual confirmation is in the MVP) |

### Logging, secrets, supply chain and operations

| Control | How we implement it (approved design) | ASVS 5.0 / API Top 10 | Test that proves it (planned) | Status |
| --- | --- | --- | --- | --- |
| Audit logs | `audit_log` table (tenant-scoped, under RLS) records who, what, when and from which IP for: sign-in failures and lockouts, role and membership changes, invitations, API key create and delete, payment confirmations, refunds, order cancellations, settings and domain changes, data exports. Append-only for `app_user` (insert and select, no update or delete). | V16 / API5 | Each listed action writes exactly one audit row with actor, tenant and IP; `app_user` cannot update or delete audit rows. `SEC-AUDIT-01`, `SEC-AUDIT-02` | Partly built: staff, membership, catalog, inventory and settings writes, sign-in failures and lockouts, with actor and IP; payment, order, API key, domain and export events come with those features |
| Error handling without leaks | Problem-details responses only, with a `requestId`; stack traces and SQL stay in server logs. Logs are structured JSON with `requestId` and `tenant_id`, and redact tokens, cookies, passwords, codes and API keys. | V16 / API8 | Forced internal error returns 500 problem details with no stack or SQL; log capture test finds no secret values. `SEC-LOG-01`, `SEC-LOG-02` | Planned |
| Secrets management | All secrets in one `.env` next to `compose.yml`, `chmod 600`, never baked into images, never committed (`.env.example` only). Each container gets only its own credentials: the worker and backup database URLs exist only in those services. Secret scanning in CI. | V13 / API8 | CI step reads `docker compose config` and fails if the worker or backup credential appears in the api service; gitleaks (or GitHub secret scanning) on every push. `SEC-OPS-01`, `SEC-OPS-02` | Planned |
| Dependency and image scanning | Lockfile (`bun.lock`) committed; exact pins for security-critical packages (better-auth, @better-auth/api-key, the NestJS adapter, drizzle-orm 0.45.4); Dependabot and OSV-Scanner in CI; images built multi-stage, base images pinned by digest, SBOM generated, scanned with Trivy. Upgrades of auth packages must pass the auth suite. | V15 / API8, API10 | CI fails on known high or critical vulnerabilities without a recorded exception. `SEC-OPS-03` | Planned |
| Backups | Nightly `pg_dump -Fc` as `app_backup` (reads everything, writes nothing), then an encrypted restic copy off-site; object storage synced to the same repository; 14 daily and 8 weekly snapshots. A backup counts only after a restore from it succeeded; monthly restore drill logged in `docs/operations/restore-log.md`. | V14 / API8 | Restore drill on a scratch VPS in the release checklist; automated test that restores the latest dump into a fresh database and compares row counts. `SEC-OPS-04` | Partly PoC-tested (RLS spike: `pg_dump` as `app_backup` read all 20 rows, `app_user` dump refused, `app_backup` delete denied; restic and restore not tested) |
| Least privilege: database | Six roles: `app_owner` (no login, owns schema), `app_migrate` (migration container, `SET ROLE app_owner` for DDL), `app_user` (api, no DDL, no BYPASSRLS, 40 connections), `app_worker` (no BYPASSRLS, 5 connections), `app_xtenant` (no login, owns reviewed cross-tenant functions), `app_backup` (read-only). Each login only from its own container network with `scram-sha-256`. | V13, V8 / API5, API8 | `app_user` escalation attempts (SET ROLE, CREATE, disable RLS, drop policy, grant BYPASSRLS, call maintenance function) all denied; worker refusals. `SEC-RLS-10` to `SEC-RLS-13` | Partly PoC-tested (role rights 10/10 denied and worker refusals passed; network restriction and `scram-sha-256` untested, the spike used trust auth) |
| Least privilege: containers and network | Only Caddy publishes ports (80, 443). `web` and `api` run as non-root with read-only root filesystems; `web` holds no database credentials. PostgreSQL and worker sit on the `internal` network only. | V13 / API8 | Compose lint test: only `caddy` has `ports`, every app service has `user` and `read_only: true`; port scan of staging shows only 80 and 443. `SEC-OPS-05` | Planned |

## Never expose

The approved design keeps the following out of every API response, HTML page, client bundle, log line, error message, URL and analytics event. Each item is enforced by the control named beside it and covered by `SEC-LOG-01`, `SEC-LOG-02` and the response-schema snapshots in `SEC-INPUT-03`.

| Never expose | Enforced by |
| --- | --- |
| Passwords, password hashes, and any Argon2 parameters tied to a user | Response schemas; log redaction |
| Session tokens, bearer tokens, cart tokens, order status-link tokens (beyond the one link sent to the shopper) | `HttpOnly` cookies; only hashes stored; log redaction |
| One-time sign-in codes and their HMACs | Stored as HMAC; never returned; log redaction |
| API keys after the one time they are shown at creation, and their hashes | `@better-auth/api-key` hashing; response schemas |
| Server secrets: `BETTER_AUTH_SECRET`, the OTP HMAC key, database URLs and passwords, S3 keys, SMTP password, backup password | `.env` only, per-service variables; no secrets in the web bundle; secret scanning |
| Another tenant's data, or whether another tenant's record exists | RLS; 404 (never 403) for foreign ids |
| Whether a shopper or staff email has an account | Uniform 202 for code requests; generic sign-in errors |
| Stack traces, SQL text, database error messages, internal file paths, library versions (`Server` header) | Problem-details errors; Caddy removes `Server` |
| Internal endpoints (`/internal/*`) and the internal api address | Caddy never forwards `/internal`; SSR calls `http://api:3000` only server-side |
| Private uploads and the private bucket | Private bucket, random keys, short-lived signed URLs |
| Sensitive payment data: full card numbers, card security codes and expiry dates | Never collected: the MVP takes cash on delivery and bank transfer; later gateways use hosted checkout so card data never touches our servers |
| Sensitive payment data: the merchant's bank account details beyond what they chose to show shoppers, shoppers' transfer references and payment screenshots (if the proposed screenshot field is built), refund details | Shown only to the shopper who placed the order and that store's staff with `orders:read` / `payments:confirm`; any screenshots in the private bucket behind short-lived signed URLs; never in logs or analytics events |
| Sensitive payment data: payment provider credentials and webhook signing secrets (after launch) | Stored encrypted in the tenant's settings, write-only in the dashboard (shown once or masked), never in responses, logs or the web bundle |
| Shopper personal data (phone, address) to anyone but the shopper and that store's staff with `customers:read` / `orders:read`; bulk export only with `customers:export`, audited | RBAC; RLS; audit log |
| OpenAPI docs at `/api/v1/docs` to the public in production | Staff-only in production |

## Master specification §11 cross-check

Every item §11 of [the master specification](../specs/01-master-specification.md) lists, word for word, with the row above that covers it. §11 also names OWASP ASVS as the verification reference and the OWASP API Security Top 10 as the threat checklist; both are used in the "ASVS 5.0 / API Top 10" column.

**Implement**

| §11 item | Covered by |
| --- | --- |
| Argon2id password hashing if handling passwords directly. | Password hashing with Argon2id |
| Secure session management. | Server-side sessions with expiry and revocation |
| Secure cookies. | Secure cookies |
| CSRF protection where applicable. | CSRF protection |
| CORS allowlists. | CORS allowlist |
| Rate limiting. | Rate limiting (all API traffic); Request size and resource limits |
| Request validation. | Input validation; Mass assignment and response shaping |
| Input sanitization where appropriate. | Sanitization of rich text |
| SQL injection prevention. | SQL injection prevention |
| XSS protection. | XSS prevention; Content Security Policy |
| Secure file uploads. | Safe file uploads |
| Content Security Policy. | Content Security Policy |
| Secure HTTP headers. | Security headers |
| Authentication throttling. | Auth throttling and brute-force limits; No account enumeration |
| Authorization checks. | Function-level authorization (RBAC); Object-level authorization (IDOR); No privilege escalation; API key scope |
| Tenant isolation. | Tenant isolation (RLS); RLS configuration audit; Host and audience separation |
| Audit logs. | Audit logs |
| Secrets management. | Secrets management |
| Dependency vulnerability scanning. | Dependency and image scanning |
| Database backups. | Backups |
| Least-privilege infrastructure. | Least privilege: database; Least privilege: containers and network |

**Never expose**

| §11 item | Covered by (rows in [Never expose](#never-expose)) |
| --- | --- |
| Password hashes. | Passwords, password hashes |
| Session tokens. | Session tokens, bearer tokens, cart tokens, order status-link tokens |
| API secrets. | API keys and their hashes; server secrets; payment provider credentials and webhook signing secrets |
| Internal stack traces. | Stack traces, SQL text, database error messages |
| Sensitive payment data. | The three "Sensitive payment data" rows |

**Security tests.** The eight test areas §11 asks for are mapped to sections of the [security test plan](./security-tests.md#master-specification-11-cross-check).

**No compliance claim without documented testing.** §11 says not to claim security compliance without documented testing. Until a control's tests exist in the product codebase and pass in CI, its status stays "Planned" (or "PoC-tested" where a Phase 0 proof of concept ran it), and no document, release note or sales page may describe the platform as ASVS-compliant or "secure" in a compliance sense. A control moves to "Tested" only with a link to the passing CI run or the phase report that records it.

## Related documents

- [Authentication and authorization](./authentication.md)
- [Threat model](./threat-model.md)
- [Security test plan](./security-tests.md)
- [Multi-tenant isolation](../architecture/multi-tenancy.md)
- [API conventions](../api/conventions.md)
- [Deployment architecture](../deployment/architecture.md)
- [Testing strategy](../testing/strategy.md)
