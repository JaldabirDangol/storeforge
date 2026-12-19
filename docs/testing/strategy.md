# Testing strategy

This document says how the platform is tested: which kinds of tests exist, what each level must cover, how test data is made, which checks gate a merge or a release, and how performance is measured. It turns the master specification's testing section (§14) and the approved Phase 0 architecture into rules for Phase 1 onward. Security tests are listed case by case in the [security test plan](../security/security-tests.md); performance targets and the load-test setup are in the [performance strategy](../performance/strategy.md).

**Status: not built yet.** No test suite or CI pipeline exists in the product codebase. The only tests run so far are the throwaway Phase 0 proofs of concept: the RLS spike (33 of 33 checks, `phase0-review/rls/`), the Better Auth PoC (24 of 24 after three fixes, `phase0-review/better-auth-poc/`) and the shopper auth PoC (23 of 23, `phase0-review/shopper-auth-poc/`). Their test scripts are the starting point for the matching Phase 1 tests.

The unit, integration and end-to-end lists below cover every item in §14 of [the master specification](../specs/01-master-specification.md); the [§14 cross-check](#master-specification-14-cross-check) maps each one, word for word, to where it is covered.

## Test levels and tools

| Level | Tool | What it proves | Where it lives (planned) |
| --- | --- | --- | --- |
| Unit | Vitest (Testing Library for React components) | Pure logic is correct in isolation: pricing, rules, state machines, validators, helpers | Next to the source as `*.test.ts` / `*.test.tsx` in `apps/*` and `packages/*` |
| Integration | Vitest + Supertest, real PostgreSQL 18 (the production version) | An endpoint works end to end inside the api: validation, permission check, tenant transaction, database writes, outbox jobs | `apps/api/test/<module>/*.test.ts` |
| Database | Vitest + `pg`, logging in as the real roles | RLS, role rights, migrations and the audit query | `packages/db/test/` |
| Security | Vitest + Supertest, Vitest + `pg`, Playwright | The cases in the [security test plan](../security/security-tests.md) | `apps/api/test/security/`, `packages/db/test/rls/`, `tests/e2e/security/` |
| End-to-end | Playwright against the Docker Compose stack behind Caddy | A real user can finish a real journey in a browser on real hosts | `tests/e2e/` |
| Accessibility and visual | Playwright with axe; screenshots at 375, 768, 1280 and 1440 px, light and dark | Pages meet the accessibility budget and match the approved design | `tests/e2e/a11y/`, `tests/e2e/visual/` |
| Performance | k6; Lighthouse CI; bundle-size check | The targets in the performance strategy | `tests/load/`, `lighthouserc` at the repo root |

Notes on the tools:

- One test runner, Vitest, for api, web and packages, run through Turborepo so only affected packages are tested on a pull request. NestJS relies on decorator metadata, which Vitest's default transform does not emit; the plan is to run api tests through the SWC plugin for Vitest. This is checked during the Phase 1 repo setup and the choice recorded in [decisions](../decisions/decisions.md) if it changes.
- Integration tests boot the real Nest application in-process and call it with Supertest. They do not mock the database, the tenancy wrapper or the permission guard, because those are what break tenant isolation.
- External services are replaced at their adapter boundary only: email goes to an in-memory outbox reader (integration) or Mailpit (E2E); file storage is a temporary directory for the disk driver (and RustFS for the later S3 driver); payment providers, once they exist, are a test adapter plus each provider's sandbox before a release.

## Unit tests

Every module's business logic has unit tests. The minimum list:

- **Money and pricing:** amounts as `bigint` minor units with a currency code (paisa for NPR), as set in the [database design](../architecture/database.md), line totals, order totals, rounding, discount application (percentage, fixed, minimum order, usage limits, expiry), shipping fee rules, and tax rules once they are defined. The checkout total must be computable from the database alone (client prices are ignored).
- **Order and payment state machines:** every allowed status transition and every forbidden one, as the orders and payments modules define them, including that only a verified webhook or a staff action with `payments:confirm` moves a payment to `paid`.
- **Inventory operations:** reserve and decrement stock on order, return stock on cancel, manual adjustments with a reason, low-stock threshold detection, never below zero, and refusal of an adjustment that would go negative.
- **Permissions:** the role-to-permission map for owner, admin, manager and staff; "cannot grant what you lack" for invitations and role changes.
- **Validation:** each Zod schema in `packages/contracts` accepts valid examples and rejects invalid ones, including unknown fields, wrong types, out-of-range numbers, over-long strings and Nepal-specific fields (+977 phone numbers, province and district pairs that do not belong together).
- **Shopper sign-in helpers:** code generation, HMAC storage, expiry, try counting, session token hashing.
- **Security helpers:** Argon2id password helper, rich-text sanitizer, webhook signature verifier, idempotency body hash, cursor encoding and decoding.
- **Branding settings:** logo, colour and font validation (the MVP's only customization), and the theme engine that turns the merchant's brand colour into an accent shade whose text passes 4.5:1 contrast, as described in the [design system](../design/design-system.md).
- **Formatting:** NPR currency display, dates in Nepal time, phone numbers (+977), slug generation.
- **UI components:** components in `packages/ui` and feature components with logic (cart summary, checkout form validation, permission-aware buttons) render the right states: loading, empty, error, disabled.

## Integration tests

Every api endpoint has integration tests against a real database. Each endpoint's tests cover at least: the success path, invalid input (422), no session (401), missing permission (403), and another tenant's id (404). The route-wide versions of the last three are generated (see `SEC-AUTHZ-01`, `SEC-AUTHZ-02`, `SEC-IDOR-01` in the [security test plan](../security/security-tests.md)), so a module adds only its own business cases.

The minimum list by area:

- **Staff auth and teams:** sign-up, email verification, sign-in, sign-out, password reset, invitations, role changes, API keys (ported from the Better Auth PoC's 24 tests).
- **Shopper auth:** code request and sign-in, sessions, guest checkout, status links, claiming guest orders (ported from the shopper auth PoC's 23 checks).
- **Tenancy and RLS:** the full suite in section 9 of the security test plan, from the first week of Phase 1b, before any business module.
- **Catalog:** products, variants, options, categories, collections, media links; publish and unpublish; slugs unique per tenant.
- **Inventory:** adjustments, and two concurrent checkouts for the last unit: exactly one succeeds, stock never goes negative.
- **Cart and checkout:** add, update, remove; server-side re-pricing; COD and bank-transfer checkout; `Idempotency-Key` behaviour; order and outbox job written in one transaction.
- **Orders and payments:** order lifecycle transitions through the api, manual payment confirmation with `payments:confirm`, refunds and cancellations, audit rows.
- **Shipping, discounts, notifications:** rate calculation, discount rules through checkout, email jobs enqueued and rendered.
- **Settings and domains:** branding, module toggles, custom domain verification and Caddy's TLS ask endpoint.
- **Analytics:** reporting queries return correct totals on seeded data and only for the caller's tenant.
- **Uploads:** type checks, size limits, re-encoding, signed URLs.
- **Worker:** each job type runs under its job's tenant and is safe to retry.
- **Database operations:** each repository's create, read, update, delete and list queries against the real schema, including cursor pagination, unique constraints per tenant, composite foreign keys and multi-table writes that must commit or roll back together (an error halfway through leaves no partial order, payment or stock change).
- **Migrations:** every migration applies to an empty database and to a database seeded at the previous release; backfills compare row counts (under `FORCE ROW LEVEL SECURITY` a backfill as the owner silently touches 0 rows).
- **API contract:** the generated OpenAPI file matches the committed one; CI fails on an unannounced breaking change, as set in [API conventions](../api/conventions.md).

## End-to-end tests

Playwright runs the core journeys in Chromium against the Compose stack, with the dashboard and a store on their own hosts behind Caddy, as in production. The minimum list:

1. **Business registration.** Staff signs up, verifies the email and creates a business (on a fresh self-hosted install, the first-owner setup instead).
2. **Business onboarding.** The new owner fills store details, sets logo, colour and font, turns on cash on delivery and bank transfer, sets a shipping rate, and sees the branding on the storefront.
3. **Login.** Staff signs out and signs back in; a wrong password shows the generic error; an expired session sends the user to sign-in and back to the page they were on afterwards.
4. **Product creation.** Staff adds a product with variants and an image, publishes it, and it appears on the storefront.
5. **Product browsing.** Shopper opens the home page, a category, applies a filter and a sort, searches, and opens a product page with the right price, stock line and delivery cost.
6. **Cart.** Shopper adds two variants, changes a quantity, removes a line, reloads the page and still sees the cart, and sees the subtotal and delivery charge.
7. **Checkout.** Guest shopper checks out with cash on delivery, receives the confirmation email and opens the order status link.
8. Shopper checks out with bank transfer; staff confirms the payment with a reference number; the order shows as paid to both.
9. Shopper signs in with an emailed code and sees order history, including an earlier guest order with the same email.
10. **Order management.** Staff finds an order by search and filter, fulfils and delivers it, and the shopper sees each status; staff cancels another order and its stock returns.
11. **Customer management.** Staff searches the customer list, opens a customer, sees their contact details and order history (including a claimed guest order), and edits a contact field where the customer screen allows editing.
12. **Team invitations.** Owner invites a manager; the manager opens the emailed link and joins; an expired invitation and one opened by a different signed-in email are refused.
13. **Permission enforcement.** The manager can manage catalog and orders but does not see team or store settings in the navigation, and opening their URLs directly shows the "no access" state; actions the role lacks are hidden and refused by the API.
14. The checkout journey (7) runs again on a 375 px viewport under a slow-4G network profile with 4x CPU slowdown, as required in the [performance strategy](../performance/strategy.md).

### Failure cases

§14 says to test failure cases, not just successful flows. Every unit and integration area above includes its failure cases (invalid input, missing permission, another tenant's id, expired tokens, conflicts). The end-to-end suite also runs these failure journeys:

- Checkout when the last unit sells out between cart and Place order: the shopper sees which item is gone and no order is created.
- Checkout with a missing or invalid phone number or address: field errors appear, focus goes to the first one, nothing is submitted twice.
- Checkout where the price changed after the item was added to the cart: the new price is shown before the order is placed.
- Shopper sign-in with a wrong code, an expired code and too many tries: the generic messages from the shopper auth design appear.
- Double-clicking Place order, or retrying after a network drop: exactly one order is created (idempotency key).
- An API error while saving a product: the error banner shows a `requestId`, and the unsaved changes stay in the form.
- A staff member removed from the business while signed in: the next action shows "no access", not a crash.
- A discount code that is expired, used up or below its minimum order: refused with a clear reason.

Accessibility (axe) and screenshot checks run on the storefront home, category, product, cart, checkout, dashboard overview, order list and order detail pages. The review process for screens is described in [design research and mockups](../design/research-and-mockups.md).

## Test data

- **Factories, not fixtures files.** `packages/testing` holds typed factory functions (`createTenant`, `createStaff`, `createProduct`, `createOrder`, ...) that insert through the same code paths the app uses, with sensible defaults and overrides. Random values come from a seeded faker, so a failing run can be repeated with the same seed.
- **Always two tenants.** Every integration and security test starts with at least tenant A and tenant B, each with data. A test that only ever sees one tenant cannot catch a leak.
- **A tenant per test instead of cleaning up.** Migrations run once into a template database; each Vitest worker gets its own copy (`CREATE DATABASE ... TEMPLATE`). Each test creates fresh tenants, so tests do not see each other's rows because of RLS, and tables do not need truncating between tests. Tests that check global tables (Better Auth users, sessions) use unique emails.
- **Controlled time.** Expiry rules (10-minute codes, 7-day and 30-day sessions, 48-hour invitations, 30-day status links, 24-hour idempotency keys) are tested with an injectable clock, not by waiting.
- **Realistic Nepal data.** Names, addresses (province, district, municipality, ward), +977 phone numbers, NPR prices and Nepali text in product names, so validation and layout are tested with what real shops will enter.
- **Named seed sets.** `seed:dev` creates a small demo store for local work and E2E. `seed:perf` creates the load-test dataset: 5 tenants, 10,000 products with variants, 100,000 historical orders and 20,000 customers, as defined in the performance strategy.
- **No production data.** Customer data from a real shop is never copied into a test or development database. Bug reproductions use factories.

## CI gates

The CI workflow (`.github/workflows/ci.yml`, planned) runs on every pull request. The `main` branch is protected: a pull request merges only when every gate below is green.

| Gate | Fails the build when |
| --- | --- |
| Install and typecheck | `bun install --frozen-lockfile` changes the lockfile, or TypeScript reports an error |
| Lint | ESLint fails, including the module boundaries rule, the bans on session-level `SET` / `set_config(..., false)` and on `sql.raw` with non-constant input, the single allowed `dangerouslySetInnerHTML` wrapper, and `.only` in tests |
| Unit tests | Any unit test fails |
| Integration, database and security tests | Any test fails; the RLS audit query reports a fault; a security test ID from the [controls checklist](../security/controls-checklist.md) has no test |
| Migrations | A migration fails on an empty database or on the previous release's seeded database |
| API contract | The OpenAPI file changed in a breaking way without a version bump |
| Build | Any app or Docker image fails to build |
| End-to-end | Any core Playwright journey or Playwright security spec fails against the Compose stack |
| Accessibility and performance budgets | Lighthouse CI scores fall below 90 performance or 95 accessibility, best practices and SEO; the dashboard route's initial JS exceeds 200 KB compressed; axe reports a serious or critical issue |
| Supply chain | Secret scanning finds a secret; a known high or critical vulnerability has no recorded exception; the Compose checks fail |

Before each release, the release workflow (`.github/workflows/release.yml`, planned) also runs: the full E2E and screenshot set, k6 load tests, image scanning, the backup restore test, and payment sandbox tests once gateways exist. Coverage is reported on every pull request; the `checkout`, `orders`, `payments`, `inventory`, `customers` (auth) and `platform/tenancy` and `platform/auth` code aim for at least 80 percent line coverage. Coverage is a signal, not a gate: the gates above are the required tests.

**Flaky tests.** A flaky test is fixed or quarantined the same day. Quarantine means `skip` with a linked issue and an expiry date; quarantined security tests count as missing in the test-ID check, so they still block the merge.

## No critical feature is complete without tests

A critical feature is not done, and its roadmap task is not closed, until its tests exist and pass in CI. Critical features are:

- staff and shopper authentication, sessions and teams
- tenant isolation (RLS, tenancy wrapper, host routing)
- roles and permissions
- catalog, inventory, cart and checkout
- orders, payments (cash on delivery, bank transfer, manual confirmation, refunds) and, later, payment gateways
- discounts and shipping fees
- notifications sent through the outbox
- settings, branding and custom domains
- file uploads
- backups, restore and upgrades

For each critical feature, "done" means:

1. Unit tests for its business logic.
2. Integration tests for every endpoint it adds, including the 401, 403, 404-for-another-tenant and 422 cases.
3. A Playwright journey if a user can reach it, or an addition to an existing journey.
4. Every security test ID that the [controls checklist](../security/controls-checklist.md) assigns to it passes.
5. Docs updated where behaviour changed.

Every bug fix adds a test that fails before the fix and passes after it. The pull request template (planned) carries these five items as a checklist, and a reviewer does not approve a critical-feature pull request with an item unchecked and unexplained.

The test suites start in Phase 1b with the tenancy, RLS and auth suites, grow with each module in Phase 2, and the full end-to-end, security and load pass completes in Phase 3 before the pilot, as set in the [roadmap](../roadmap/roadmap.md).

## Master specification §14 cross-check

Each item in §14 of [the master specification](../specs/01-master-specification.md), word for word, with where this strategy covers it.

| §14 item | Covered by |
| --- | --- |
| Unit tests: Business logic. | [Unit tests](#unit-tests): money and pricing, state machines, inventory, discounts, shipping fees |
| Unit tests: Pricing calculations. | Unit tests: money and pricing |
| Unit tests: Permissions. | Unit tests: permissions |
| Unit tests: Validation. | Unit tests: validation |
| Unit tests: Inventory operations. | Unit tests: inventory operations |
| Integration tests: Database operations. | [Integration tests](#integration-tests): database operations, migrations |
| Integration tests: Authentication. | Integration tests: staff auth and teams, shopper auth |
| Integration tests: Tenant isolation. | Integration tests: tenancy and RLS; the [security test plan](../security/security-tests.md) sections 2, 4 and 9 |
| Integration tests: Orders. | Integration tests: orders and payments |
| Integration tests: Checkout. | Integration tests: cart and checkout |
| Integration tests: Payment workflows. | Integration tests: orders and payments (manual confirmation, refunds); webhook tests once gateways exist |
| End-to-end tests: Business registration. | [End-to-end](#end-to-end-tests) journey 1 |
| End-to-end tests: Business onboarding. | Journey 2 |
| End-to-end tests: Login. | Journey 3 (staff); journey 9 (shopper) |
| End-to-end tests: Product creation. | Journey 4 |
| End-to-end tests: Product browsing. | Journey 5 |
| End-to-end tests: Cart. | Journey 6 |
| End-to-end tests: Checkout. | Journeys 7, 8 and 14 |
| End-to-end tests: Order management. | Journey 10 |
| End-to-end tests: Customer management. | Journey 11 |
| End-to-end tests: Team invitations. | Journey 12 |
| End-to-end tests: Permission enforcement. | Journey 13 |
| Use realistic test data. | [Test data](#test-data): realistic Nepal data, factories, `seed:perf` |
| Test failure cases, not just successful flows. | [Failure cases](#failure-cases); the 401, 403, 404 and 422 cases required for every endpoint |
| No critical feature should be marked complete without relevant automated tests. | [No critical feature is complete without tests](#no-critical-feature-is-complete-without-tests) |

## Performance tests

Performance is tested with k6 for the api and Lighthouse CI for pages; targets, scenarios and levers are in the [performance strategy](../performance/strategy.md). The rules that matter for testing:

- **Load steps.** k6 runs at 10, 50, 100 and 250 virtual users, each step with a 2-minute ramp and 10 minutes at steady load.
- **Scenarios.** Browse catalog, add to cart, checkout with cash on delivery, and staff order list with filters, weighted about 70 / 15 / 10 / 5. Scripts live in `tests/load/`.
- **Thresholds in the script.** k6 thresholds encode the targets (p95 under 300 ms, p99 under 800 ms, error rate under 0.1 percent), so a run that misses them exits with a failure instead of producing numbers nobody reads.
- **Recorded with every run.** Environment (VPS size, baseline 2 vCPU and 4 GB RAM, PostgreSQL on the same host, Node and PostgreSQL versions, pool size), dataset (`seed:perf`: 5 tenants, 10,000 products, 100,000 orders, 20,000 customers), duration of each step, and the commit hash. A result without these fields does not count.
- **Where results go.** Each run is written to `docs/performance/YYYY-MM-DD.md` with the fields listed in the performance strategy. A target counts as met only when a dated file shows it.
- **When.** Before every release, and on any pull request that changes a hot path (catalog queries, checkout, order list, the tenancy wrapper or pool settings). Load tests never run against a production server.

Nothing has been measured yet.

## Related documents

- [Security test plan](../security/security-tests.md)
- [Security controls checklist](../security/controls-checklist.md)
- [Performance strategy](../performance/strategy.md)
- [Multi-tenant isolation](../architecture/multi-tenancy.md)
- [Monorepo folder structure](../architecture/folder-structure.md)
- [API conventions](../api/conventions.md)
- [Roadmap](../roadmap/roadmap.md)
