# Final acceptance criteria

This document lists the 18 conditions from the owner's master specification (§18 of [../specs/01-master-specification.md](../specs/01-master-specification.md)) that the product must demonstrate before it counts as complete. The spec is clear that "the product is not complete merely because it runs". For each criterion this file says how it will be shown to the owner, which automated tests will prove it, in which roadmap phase it is built, and where it stands today. Nothing here is built yet. Where a Phase 0 proof of concept (throwaway code, kept under `phase0-review/`) gives partial evidence, the status says "PoC only"; that code still has to be rebuilt and re-tested in the real codebase.

## How to read this

- **Criterion**: the spec's own wording, in the spec's order.
- **Demonstration**: what the owner sees, live or on staging, before the criterion is signed off.
- **Automated tests**: planned tests that must be green in CI. Test IDs such as `SEC-RLS-01` are in [../security/security-tests.md](../security/security-tests.md); E2E journey numbers (E2E 1 to 14) and the failure journeys are the lists in [../testing/strategy.md](../testing/strategy.md#end-to-end-tests). Roadmap task numbers (T1 to T36) are in [../roadmap/roadmap.md](../roadmap/roadmap.md).
- **Phase**: the roadmap's numbering, not the spec's §16 numbering: 1b foundation (weeks 3 to 10), 2 store MVP (weeks 11 to 24), 3 release and pilot (weeks 25 to 30), 4 after launch. How the two numberings map is explained in [features.md](./features.md#roadmap-phases-and-the-specs-phases).
- **Status**: what is built and what has been verified so far, or "Not started". A criterion is met only when its demonstration has been done and its tests are green on the release candidate; record the date and commit in the Sign-off table at the end.

Phase 0 evidence cited below:

- RLS spike: 33 of 33 checks passed on PostgreSQL 16 and through PgBouncer in transaction mode (`phase0-review/rls/`).
- Better Auth PoC: 24 of 24 HTTP tests passed after three fixes in our own code (`phase0-review/better-auth-poc/`).
- Shopper auth PoC: 23 of 23 checks passed (`phase0-review/shopper-auth-poc/`).

## Summary

| # | Criterion (spec §18) | Phase | Status |
| --- | --- | --- | --- |
| 1 | A customer can create a business. | 1b, 3 | Built, tests pass |
| 2 | The business owner can invite team members. | 1b | Built, tests pass |
| 3 | Permissions are enforced. | 1b, then every module | Built, tests pass |
| 4 | A business can configure its branding. | 2 | Built, tests pass |
| 5 | Products can be created and managed. | 2 | Partly built |
| 6 | Customers can browse the storefront. | 2 | Built, tests pass |
| 7 | Customers can add products to their cart. | 2 | Built, tests pass |
| 8 | Customers can complete a checkout using supported payment methods. | 2 | Built, tests pass |
| 9 | Orders can be managed. | 2 | Built, tests pass |
| 10 | Inventory is updated safely. | 2 | Built, tests pass |
| 11 | Tenant data remains isolated. | 1b, then every module | Built, tests pass |
| 12 | The frontend works on mobile screens. | 1b to 3 | Partly verified |
| 13 | APIs are documented and usable independently. | 1b to 2 | Partly verified |
| 14 | Critical security tests pass. | 1b to 3 | Tests pass locally |
| 15 | Performance is measured against defined targets. | 1b to 3 | Partly met |
| 16 | The system can be deployed on a customer's VPS. | 3 | Drilled locally |
| 17 | Database backups can be restored. | 3 | Drilled locally |
| 18 | The system has usable documentation. | Every phase, finished in 3 | Written |

## Criteria in detail

### 1. A customer can create a business.

The first product sold is a single-store install (approved decision 8), so "creating a business" at launch means the first-owner setup on a fresh install. Public business sign-up comes with hosted multi-store mode after launch (Phase 4).

- **Demonstration:** on a fresh install, the first-owner setup creates the owner account, names the store and sets currency (NPR) and time zone. The owner verifies their email, signs in and lands on an empty dashboard for that business. In single-store mode, the public business sign-up route is not available.
- **Automated tests:** E2E 1 (first-owner setup path) and E2E 3; first-owner setup test (T30); sign-in refused until the email is verified; the setup runs once and cannot be repeated to take over an existing install; `DEPLOYMENT_MODE=single` seeds exactly one business and disables business sign-up; the new business gets its `tenant_settings` row and its tenant tables start empty.
- **Phase:** 1b (business record and staff sign-up, T8 and T10), 3 (first-owner setup, T30). **Status:** Built, tests pass. First-owner setup is built. The production install drill and browser tests create the owner, set the password and sign in. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 2. The business owner can invite team members.

- **Demonstration:** the owner invites a manager by email; the manager accepts with the invited address and appears in Settings: team with the manager role. Show an expired invitation, a cancelled one and an attempt to accept with a different account, each refused.
- **Automated tests:** E2E 12; invitation expiry (48 hours), cancel and wrong-account cases; only the invited address can accept; an inviter cannot grant a role above their own; staff without the permission cannot invite; invitation email sent through the outbox (`SEC-AUTH-*`). See [../security/authentication.md](../security/authentication.md).
- **Phase:** 1b (T10, team screen T13). **Status:** Built, tests pass. Invitation API, Team screen and accept page are built. A browser test invites, accepts, refuses an over-rank action and removes. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 3. Permissions are enforced.

- **Demonstration:** a manager can edit products and orders but cannot open team or store settings; a staff member cannot confirm a bank transfer (`payments:confirm`) or refund; a removed member is refused on their next request. Each refusal is shown in the dashboard and directly against the API, to prove the check is on the server and not only a hidden button.
- **Automated tests:** E2E 13 and the "removed while signed in" failure journey; every `/admin` route with no session returns 401 and without the permission returns 403, generated from the route list; 403 without `payments:confirm`; removed member gets 403, not 500; role changes follow the same "not above your own" rule as invitations; 20 wrong passwords are rate-limited without revealing the account; cross-origin cookie POST refused (`SEC-AUTH-*`, `SEC-CSRF-*`, `SEC-ABUSE-*`).
- **Phase:** 1b (permission guard, T10), then every Phase 2 module declares its permissions and adds its own 401/403 tests. **Status:** Built, tests pass. A route matrix generated from the route metadata checks sign-in, role permissions and cross-store ids. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 4. A business can configure its branding.

MVP branding is logo, brand colour and heading font only (approved decision 8).

- **Demonstration:** in Settings: branding, upload a logo, pick a brand colour and one of six heading fonts; the preview shows the contrast result; the storefront shows the change after saving. A colour too light for white text is kept for decoration while buttons use the computed shade.
- **Automated tests:** E2E 2; unit tests for the brand-colour-to-token conversion (white text on `accent` reaches 4.5:1); logo upload follows the upload rules (`SEC-UPLOAD-*`); screenshot checks of storefront pages in light and dark; only `settings:manage` can save. See [../design/design-system.md](../design/design-system.md).
- **Phase:** 2 (T28). **Status:** Built, tests pass. Name, logo, brand colour and heading font are in Settings; the browser tests set up a store. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 5. Products can be created and managed.

- **Demonstration:** create a product with size and colour options, upload images, set price, compare-at price and SKU per variant, set its category and SEO fields, publish it, edit it, then archive it and see that past orders still show it as sold.
- **Automated tests:** E2E 4 and the "API error while saving a product" failure journey; unit tests for variant generation and price rules; integration tests for product, variant and category endpoints with validation (422 on bad payloads, unknown fields rejected); `ETag` / `If-Match` conflict returns 412; rich text sanitized on save; upload rejects SVG, renamed executables and 50 MB files (`SEC-UPLOAD-01` to `SEC-UPLOAD-06`); cross-tenant tests for each table.
- **Phase:** 2 (T16, T17). **Status:** Partly built. Products, options, variants, categories and images are built with dashboard screens. Descriptions are plain text; rich text is not built. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 6. Customers can browse the storefront.

- **Demonstration:** on a mid-range Android phone over mobile data, open the store home, a category with sort and filters, search for a product and open it; sizes show as buttons, and price and delivery cost are visible before checkout.
- **Automated tests:** E2E 5; integration tests for storefront list, search and product endpoints, including unpublished and archived products returning 404; storefront pages answer only on their own store host; Lighthouse CI on home, category and product pages (see criterion 15).
- **Phase:** 2 (T19, on the storefront shell from 1b, T14). **Status:** Built, tests pass. Storefront pages are built; browser tests and Lighthouse (phone profile) pass locally. No check on a real phone. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 7. Customers can add products to their cart.

- **Demonstration:** as a guest, add two variants to the cart, change a quantity, remove a line and reload the page; the cart is still there and shows subtotal and delivery charge. Sign in with an emailed code and continue with a cart. Try to add more than the stock allows and get a clear message.
- **Automated tests:** E2E 6; guest cart keyed on a hashed opaque `__Host-store_cart` token; one store's cart cookie is not found on another store; cart prices are recomputed by the server, never taken from the request; quantity above available stock refused; cart endpoints reject unknown variant ids and other stores' variant ids.
- **Phase:** 2 (T20). **Status:** Built, tests pass. Cart is built and used by the browser checkout journeys. Cart editing has no browser journey. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 8. Customers can complete a checkout using supported payment methods.

The supported methods at launch are cash on delivery and manual bank transfer. Payment gateways come after launch.

- **Demonstration:** as a guest on a phone, check out with COD using a Nepal address (province, district, municipality, phone), receive the confirmation email and open the order status link. Check out a second order with bank transfer and see the store's payment instructions on the order-placed page. Show a request with an edited price in the body producing an order at the real price, and resend the same checkout to get the same order back. Then, as a shopper who ordered as a guest, sign in with an emailed 6-digit code and see that earlier order in the history. This is the Phase 2 gate together with criterion 9.
- **Automated tests:** E2E 7, E2E 8, E2E 9 and E2E 14, plus the checkout failure journeys (invalid address, changed price, double-click on Place order, invalid discount code, wrong or expired sign-in code); integration test that the order, lines, payment (`pending`), inventory movements and outbox row are written in one transaction; worker test that the outbox row becomes one email in Mailpit; status-link token test (wrong token returns 404); checkout with a changed price uses the server price (`SEC-INPUT-06`); same `Idempotency-Key` returns the stored response, different body returns 422 (`SEC-INPUT-07`); discount code applied once and recorded in `discount_redemption`; no payment is marked paid because of a frontend response. Shopper sign-in: codes stored as HMAC, valid 10 minutes, single use, burned after 5 wrong tries; per-email and per-IP limits; new session on success, old one revoked; `__Host-store_session` cookie flags; guest orders claimed only after verification and only in the same store; session ends after 7 days idle or 30 days total; the same email at a second store is a separate customer.
- **Phase:** 2 (T21 checkout, T22 shopper accounts, T26 emails, T29 discount code). **Status:** Built, tests pass. Cash on delivery and bank transfer checkout pass in the browser, including a 375 px phone profile. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 9. Orders can be managed.

- **Demonstration:** staff filter the order list, open an order, move it through its statuses, record fulfilment, print the invoice, and cancel a different order, whose stock returns. A manager with `payments:confirm` marks a bank-transfer order paid with a reference number; the order shows paid to staff and shopper; the audit log shows who did it, when and from which IP. The shopper gets an email at each status change. Staff open the customer and see the order in their history.
- **Automated tests:** E2E 8, E2E 10 and E2E 11; unit tests for allowed status transitions (illegal ones return 409); cancel writes a matching inventory movement and an `order_event` in one transaction, and a `refund` record for a paid order; reference number required to confirm a transfer (422 without); one audit row per confirmation (`SEC-AUDIT-01`); `app_user` cannot update or delete audit rows (`SEC-AUDIT-02`); invoice renders with the order's snapshot data; list filters and sort reject fields outside the allowlist.
- **Phase:** 2 (T23, T24, T25, T26). **Status:** Built, tests pass. A browser journey takes cash on delivery through to delivered and confirms a bank transfer. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 10. Inventory is updated safely.

- **Demonstration:** adjust stock with a reason and see the history per variant; two shoppers race for the last unit, one order succeeds and the other gets a clear "not enough stock" message; cancel an order and see its stock return with a matching history entry.
- **Automated tests:** the "last unit sells out between cart and Place order" failure journey and the cancel part of E2E 10; concurrent checkout test on the last unit never leaves `available` below zero (conditional `available >= qty` update inside the order transaction); a failed checkout leaves no inventory movement behind; every stock change writes an append-only `inventory_movement` with reason and user; cancel restocks in the same transaction as the status change; stock is per variant; cross-tenant tests for inventory tables.
- **Phase:** 2 (T18, T21, T23). **Status:** Built, tests pass. Stock screen, checkout decrement and restock are built, with race tests in the API. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 11. Tenant data remains isolated.

- **Demonstration:** with two businesses seeded on staging, sign in to A and try to open B's product, order and customer by id in the dashboard and through the API; each returns 404. Show the CI audit report.
- **Automated tests:** for every tenant-owned table, A lists, gets, updates and deletes B's ids and gets 404 or zero rows; query with no tenant set returns zero rows; pooled-connection reuse returns zero rows; insert with another tenant's id is rejected by `with check`; role tests for `app_user` and `app_worker` (no BYPASSRLS); CI audit query for BYPASSRLS, missing ENABLE/FORCE/policy, views without `security_invoker` (`SEC-RLS-01` to `SEC-RLS-09`). See [../architecture/multi-tenancy.md](../architecture/multi-tenancy.md).
- **Phase:** 1b (T9), and every Phase 2 module adds its own cross-tenant tests before it ships. Cross-store tests run from Phase 1b even though only single-store installs are sold at launch. **Status:** Built, tests pass. Row-level security tests cover every tenant table, including 1,000 interleaved requests. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 12. The frontend works on mobile screens.

- **Demonstration:** on a mid-range Android phone over mobile data, complete the browse, cart and checkout journey and open the order status page; on the same phone, the owner opens the dashboard overview and processes an order. Show screenshots at 375, 768, 1280 and 1440 px in light and dark.
- **Automated tests:** E2E 14 (checkout at 375 px under slow 4G with 4x CPU slowdown); screenshot comparison at the four widths for storefront and dashboard screens; data tables switch to card layouts on narrow screens; axe checks in Playwright on the main pages (the full accessibility audit is under "Other release checks" below).
- **Phase:** 1b (tokens and shells, T12 to T14), 2 (every screen), 3 (final pass, T34). **Status:** Partly verified. Storefront checkout passes at 375 px. Dashboard screens have not been checked on phones. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 13. APIs are documented and usable independently.

- **Demonstration:** open the OpenAPI document for the release and use the typed client, with no web app running, to list products, place a COD order and update an order status. Show that the web app has no database connection.
- **Automated tests:** generated OpenAPI file matches the committed one and CI fails on an unannounced breaking change; contract tests from the shared Zod schemas; dependency check that only `apps/api` imports `packages/db`; problem-details error shape on every 4xx and 5xx; cursor pagination on every list endpoint. See [../api/conventions.md](../api/conventions.md).
- **Phase:** 1b (T11) and every Phase 2 module. **Status:** Partly verified. The api publishes openapi.json and the typed client is generated from it. No outside integrator has used it. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 14. Critical security tests pass.

- **Demonstration:** show the CI run on the release candidate with every case in [../security/security-tests.md](../security/security-tests.md) green, and walk through [../security/controls-checklist.md](../security/controls-checklist.md) with each MVP control marked built and tested.
- **Automated tests:** the full security plan: auth, authorization, RLS, CSRF, input and mass assignment, uploads, headers and CSP, logging and error leaks, audit, operations (dependency and image scanning, non-root containers). Webhook cases (`SEC-WH-*`) apply once the first payment gateway exists after launch.
- **Phase:** 1b to 3 (T9, T10, T11, T33). **Status:** Tests pass locally. Every ID in the security test plan has a named test or a stated reason. The new CI jobs have not run on GitHub. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 15. Performance is measured against defined targets.

The targets are defined in [../performance/strategy.md](../performance/strategy.md).

- **Demonstration:** a dated results file in `docs/performance/` from the release candidate shows each target next to its measured value: Lighthouse Performance 90+, LCP under 2.5 s, INP under 200 ms, CLS under 0.1, dashboard route JS under 200 KB compressed, API p95 under 300 ms and p99 under 800 ms, error rate under 0.1 percent. Any missed target is listed with its cause and plan.
- **Automated tests:** Lighthouse CI budgets on storefront home, category, product, cart and checkout and on dashboard overview and order list (every pull request); bundle-size check; k6 load runs at 10, 50, 100 and 250 virtual users on the `seed:perf` dataset before release.
- **Phase:** 3 (T34), with budgets in CI from Phase 1b. **Status:** Partly met. Lighthouse budgets pass. The load test meets its targets at 10 users but not at 50 or more, on a busy machine. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 16. The system can be deployed on a customer's VPS.

- **Demonstration:** someone other than the developer follows [../deployment/self-hosting.md](../deployment/self-hosting.md) on a new VPS (baseline 2 vCPU, 4 GB RAM), gets the dashboard and shop on their own HTTPS hosts, and creates the first owner, in under an hour. Then upgrade that store from the previous release to the release candidate with migrations running on start, and show that no order, product or customer was lost. Both are part of the Phase 3 gate.
- **Automated tests:** release workflow builds the images and starts the production Compose stack in CI; smoke test checks both hosts answer over HTTPS behind Caddy and that `/api/v1` health returns 200; first-owner setup test (T30); migration test on an empty database and on one seeded at the previous release; backfill row-count checks under FORCE ROW LEVEL SECURITY. See [../deployment/upgrades.md](../deployment/upgrades.md).
- **Phase:** 3 (T30, T32), with a staging deploy from CI in 1b (T15). **Status:** Drilled locally. Install and upgrade drills pass with a local certificate authority. Not done on a real VPS with a real domain. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 17. Database backups can be restored.

- **Demonstration:** take an encrypted backup of a store with orders, restore it on a fresh VPS, and sign in to see the same data. This restore drill is part of the Phase 3 gate.
- **Automated tests:** release workflow backup and restore test (row counts and checksums compared); `app_backup` can read and cannot write; the backup is encrypted and stored off the server. See [../deployment/backup-and-restore.md](../deployment/backup-and-restore.md).
- **Phase:** 3 (T31). **Status:** Drilled locally. Backup, loss of the data volumes and restore pass against a local restic repository. Not done off-site or on a second server. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

### 18. The system has usable documentation.

- **Demonstration:** the install guide is proved by criterion 16 (a fresh install from the docs alone, in under an hour). A store owner who has not seen the product sets up the pilot store (branding, payments, shipping rates, first products) using only the store-owner guide. The repo's `docs/` tree covers architecture, API, security, deployment, upgrades and backups, and each critical workflow (checkout, payment confirmation, cancel and restock, backup and restore) has a written description.
- **Automated tests:** the OpenAPI document is generated and published with each release (criterion 13). Proposed: a link check over `docs/` in CI so that moved files do not leave broken links.
- **Phase:** docs are written in every phase; install guide and store-owner guide in 3 (T35). **Status:** Written. Install guide and store owner guide exist; nobody new to the product has followed them yet. Checked 19 December 2026 on one machine, not yet on a release candidate; demonstration not done.

## Other release checks from the spec

These come from other sections of the spec, not §18, but are checked at the same release gate.

- **Dashboard figures come from real data (spec §8).** With seeded orders, the four KPI figures on the overview match figures counted by hand from the order list for the same period, in NPR with lakh grouping. Tests: integration tests computing each KPI on a fixed seed; cancelled orders and other tenants' orders excluded; time-zone boundary test using the store's time zone. Phase 2 (T27). Status: the four tiles are built; the hand-count demonstration has not been done.
- **Accessibility audit (spec §13 and §16).** Complete checkout and order processing using only the keyboard; axe in Playwright shows no serious or critical issues on storefront home, category, product, cart, checkout, dashboard overview, order list and order detail; Lighthouse Accessibility 95+, Best Practices 95+ and SEO 95+ (storefront) in CI. Phase 3 (T34), with checks running from Phase 1b (T12). Status: keyboard-only and axe browser tests and Lighthouse pass locally (19 December 2026).
- **Modules can be added without changing the core (spec §9).** The module registry lists the commerce modules with their declared permissions, navigation entries and settings schema; switching a sample module off for one business in `tenant_module` makes its routes return 404 and its menu entries disappear for that business only; the CI dependency check fails on a planted cross-module import. Phase 1b (registry, toggle table and dependency check). Status: Not started. See [business-modules.md](./business-modules.md) and [../architecture/modules.md](../architecture/modules.md).

## Report for every completed phase

Spec §18 asks for a report at the end of every completed phase. Each phase report contains:

- What was implemented.
- Files created or modified.
- Architectural decisions.
- Tests executed.
- Test results.
- Known issues.
- Security considerations.
- Performance measurements.
- Remaining work.

The spec adds: "Never claim something is implemented or tested unless it actually is." Each report also names which of the 18 criteria above moved forward and links the CI runs that show it.

## Sign-off

Fill in one row per criterion when it is met on the release candidate. A criterion without a date, commit and green CI run is not met.

| # | Demonstrated on (date) | Commit | CI run | Signed off by |
| --- | --- | --- | --- | --- |
| 1 | | | | Built, tests pass |
| 2 | | | | Built, tests pass |
| 3 | | | | Built, tests pass |
| 4 | | | | Built, tests pass |
| 5 | | | | Partly built |
| 6 | | | | Built, tests pass |
| 7 | | | | Built, tests pass |
| 8 | | | | Built, tests pass |
| 9 | | | | Built, tests pass |
| 10 | | | | Built, tests pass |
| 11 | | | | Built, tests pass |
| 12 | | | | Partly verified |
| 13 | | | | Partly verified |
| 14 | | | | Tests pass locally |
| 15 | | | | Partly met |
| 16 | | | | Drilled locally |
| 17 | | | | Drilled locally |
| 18 | | | | Written |
