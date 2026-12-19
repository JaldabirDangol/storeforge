# Feature catalogue

This document lists every feature the platform is meant to have, grouped by area, and says for each one whether it ships in the first sellable product, comes after launch, or has no slot yet. It covers every bullet in the owner's master specification ([../specs/01-master-specification.md](../specs/01-master-specification.md): core platform §6, e-commerce §7, dashboard §8, customization §9, mobile and API readiness §10) and follows the approved roadmap in [../roadmap/roadmap.md](../roadmap/roadmap.md), including its "What I cut and why" list. Nothing in this catalogue is built yet; every row is a plan.

## Roadmap phases and the spec's phases

The spec's §16 lists seven phases (0 to 6). The approved roadmap renumbered them into 0, 1a, 1b, 2, 3 and 4 so that one developer can reach a sellable single-store product in about 30 weeks. This catalogue, and every other doc in this repo, uses the roadmap's numbers. The mapping:

| Spec §16 phase | Where it lives in the roadmap |
| --- | --- |
| 0. Research and architecture | Roadmap Phase 0, architecture review. Approved by the owner on 17 December 2026. |
| 1. Foundation | Roadmap Phase 1a, validation spikes (weeks 1 to 2, new: four throwaway test builds that check the riskiest stack choices first), and Phase 1b, foundation (weeks 3 to 10). |
| 2. E-commerce MVP | Roadmap Phase 2, store MVP (weeks 11 to 24). |
| 3. Customization | Split. Built-in roles and permission checks move forward into Phase 1b. Logo, brand colour and font are in Phase 2 (task T28). Themes, storefront customization (homepage builder, collections, navigation editor) and custom roles move to Phase 4, after launch (approved decision 8). The per-business module toggle table is built in Phase 1b. |
| 4. Quality and security | Not a separate phase. Unit, integration and cross-tenant tests are written inside every phase, and error handling is part of the API plumbing in 1b (T11). End-to-end and security tests, the speed and accessibility pass and the load test are in Phase 3 (T33, T34). |
| 5. Production readiness | Roadmap Phase 3, release and pilot (weeks 25 to 30): production Docker deployment, backups with a restore drill, upgrades, install and store-owner guides, and a one-week pilot. Monitoring at launch is structured logs; the optional observability stack has no slot yet. |
| 6. Future expansion | Roadmap Phase 4, after launch (from week 31): mobile app, new industries such as restaurants, and integrations starting with payment gateways. CRM, appointments and an invoicing module are "new industries" in the roadmap, each after its own design review. |

## How to read the tables

| Scope | Meaning | Phase column |
| --- | --- | --- |
| MVP | Part of the first sellable single-store product. Built in Phase 1b, 2 or 3 of the roadmap. Each MVP row names its roadmap task number (T1 to T36) where there is one. | 1b, 2 or 3 |
| After launch | Planned for roadmap Phase 4 (from week 31). Named in the roadmap's Phase 4 row or its "What I cut and why" table, or marked for after launch in another approved Phase 0 document such as the threat model. Each item starts with its own short design review. | 4 |
| Future | In the spec or the architecture, but not scheduled in any phase yet. The design leaves room for it; nothing is promised. Spec items in this group are also listed under [Spec items that need a scheduling decision](#spec-items-that-need-a-scheduling-decision). | Not scheduled |

Phases, from [the roadmap](../roadmap/roadmap.md): 1a validation spikes (weeks 1 to 2), 1b foundation (weeks 3 to 10), 2 store MVP (weeks 11 to 24), 3 release and pilot (weeks 25 to 30), 4 after launch (from week 31).

"Built in" in the Notes column means where the code will live, not that it exists. Status for every row: **not built yet**. Where a row's detail comes from the screen list in [../design/screens.md](../design/screens.md) and that list marks it "proposed", the note says so.

---

## 1. Core platform (spec §6)

### 1.1 Businesses, tenancy and deployment

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Business (tenant) record | MVP | 1b | Better Auth's `organization` row is the tenant (T8, T10). See [../architecture/multi-tenancy.md](../architecture/multi-tenancy.md). |
| Business creation and onboarding on a fresh install | MVP | 3 | First-owner setup: create the owner account, name the store, choose currency and time zone (T30). The owner then fills store details, branding, payments and shipping in settings (T28; E2E journey 2 in [../testing/strategy.md](../testing/strategy.md)). |
| Tenant isolation with PostgreSQL RLS | MVP | 1b | `tenant_id` on every business table, permissive policy plus FORCE ROW LEVEL SECURITY, transaction-local tenant context, worker role without BYPASSRLS (T9). Cross-store tests run from Phase 1b even though only one store is sold at first. PoC: 33 of 33 checks passed (`phase0-review/rls/`). |
| Single-store install (`DEPLOYMENT_MODE=single`) | MVP | 1b to 3 | The first thing sold: one shop on its own VPS. Seeds one business and disables business sign-up. |
| Hosted multi-store mode (`DEPLOYMENT_MODE=multi`) | After launch | 4 | Same code and schema; needs business sign-up, provisioning and domain onboarding. Cut list: "Hosted multi-store selling and SaaS billing". |
| SaaS billing and subscription plans | After launch | 4 | Comes with hosted mode. `billing:manage` permission is already reserved for the owner. |
| Business sign-up from a public page | After launch | 4 | Only in hosted mode; staff email verification is required before a business is created. |
| Feature and module configuration per business (`tenant_module`) | MVP (table and check only) | 1b | The table, the module guard and the registry exist from the start so new modules can be switched per business. In the MVP only the commerce modules exist and are always on. See [business-modules.md](./business-modules.md). |
| Module registration architecture (`ModuleDefinition` registry) | MVP | 1b | Static, compile-time registry of first-party modules with their permissions, navigation, settings schema and events. No dynamic code loading (spec §9). See [business-modules.md](./business-modules.md). |
| Other business types (restaurant, appointments, wholesale and so on) | After launch | 4 | Roadmap Phase 4 "new industries", each after its own design review. How they plug in: [business-modules.md](./business-modules.md). |
| CRM module | After launch | 4 | Spec §16 Phase 6. In the cut list ("Other industries, CRM, invoicing module"); comes under "new industries" with its own design review. |
| Stand-alone invoicing module (beyond the order invoice) | After launch | 4 | Spec §16 Phase 6; in the cut list. The printable order invoice is MVP (see Orders). |

### 1.2 Staff accounts, roles and security

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Registration and authentication (staff) | MVP | 1b | Better Auth behind our own auth layer, Argon2id hashing, `__Host-` session cookie on the dashboard host (T10). In a single-store install, staff accounts are created by first-owner setup or by accepting an invitation. PoC: 24 of 24 tests after three fixes (`phase0-review/better-auth-poc/`). See [../security/authentication.md](../security/authentication.md). |
| Login and logout | MVP | 1b | Sign-out revokes the session, so the old cookie and bearer token both get 401 (tested in the PoC). Expired sessions return to the page the user was on after sign-in. |
| Email verification | MVP | 1b | Sign-in refused until the emailed link is opened (tested in the PoC). |
| Password reset | MVP | 1b | Single-use reset tokens, 1-hour expiry, sent through the outbox. Not covered by the PoC. |
| User profile (staff "your account" screen) | MVP | 1b | Name, email, password change (signs out other sessions), active sessions with sign-out (T10; design/screens.md). |
| Invite a teammate by email | MVP | 1b | 48-hour invitations; only the invited address can accept; an inviter can grant only roles at or below their own (T10). |
| Multiple users per business and user memberships | MVP | 1b | Better Auth `member` rows link a staff user to a business with a role. In single-store installs a user belongs to the one business; belonging to several businesses with a store switcher comes with hosted mode (Phase 4). |
| Predefined roles: owner, admin, manager, staff | MVP | 1b | Fixed permission sets, checked in the API on every route. |
| Granular permissions, enforced server-side | MVP | 1b | `resource:action` strings (for example `orders:refund`, `payments:confirm`) checked by our permission guard on every route; hiding a button is only a convenience (T10). |
| Custom roles per business | After launch | 4 | Cut list. Better Auth dynamic access control; no one can grant a permission they lack. |
| Two-factor sign-in (TOTP and backup codes) for staff | After launch | 4 | Cut list: "Enforced MFA for staff", enforceable per business for owners and admins when hosted mode arrives. Section 6 of the Phase 0 proposal still says "Built in Phase 3"; the roadmap's cut list is the later decision and wins. |
| Ownership transfer | MVP | 1b | Owner cannot be removed, only transferred; audited. Part of built-in roles (T10). |
| Audit logging | MVP | 1b | `audit_log` table for sign-in failures, role changes, invitations, API keys, payment confirmations, cancellations, settings changes (T8). Viewing it in the dashboard: see Dashboard. |
| Rate limits on sign-in, storefront and admin routes | MVP | 1b to 3 | Counters in PostgreSQL. Built with API plumbing (T11); tested in T33. |

### 1.3 Business settings and shared services

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Business settings: name, contact details, policy text | MVP | 2 | `tenant_settings` (T28). |
| Currency and time zone | MVP | 1b to 2 | Set in first-owner setup and settings; NPR by default. Money stored as integer paisa with a currency code. |
| Branding configuration | MVP | 2 | Logo, brand colour and heading font. See section 4. |
| Language configuration | MVP (English only) | 1b to 2 | A locale is stored per business, but English is the only language at launch. |
| Nepali language | After launch | 4 | Cut list. Design tokens already include Noto Sans Devanagari, so no redesign. |
| Other languages and per-language content | After launch | 4 | Cut list: "Nepali and other languages" need a translation layer. |
| Bikram Sambat date display | After launch | 4 | Comes with the Nepali interface (design/screens.md); AD dates until then. |
| Notification settings for the store | MVP | 2 | Proposed in design/screens.md: a read-only list of the order emails the worker sends, with "Send test email". Templates are fixed in the MVP (T26). |
| Notification preferences per staff user | Future | Not scheduled | Spec §6 item. No per-user preference design yet. |
| In-app notifications for staff | Future | Not scheduled | The `notification` table is in the schema; no MVP task builds a notification centre. |
| File management: upload and storage (local disk or S3-compatible) | MVP | 2 | Private bucket, random keys, type checked by magic bytes, 10 MB limit, images re-encoded, SVG refused (T17). Default to the customer's external bucket (decision 6). Files are managed where they are used (product media grid, logo). |
| File manager screen (browse and reuse all uploaded files) | Future | Not scheduled | No file table exists yet (task 17 keeps file data on `product_image`); no screen is planned. |
| Transactional email through the background worker | MVP | 2 | Outbox plus worker, so no email is lost if the API crashes (T26). Default provider still to be chosen. |
| Background job queue in PostgreSQL | MVP | 1b | pg-boss or a small job table; no Redis until load needs it. |
| API documentation | MVP | 1b | OpenAPI 3.1 served at `/api/v1/docs` (staff-only in production) and published as a static file with each release. See section 5. |
| Integration configuration | After launch | 4 | Payment gateway settings and business API keys (see sections 2.5 and 5). No integration exists in the MVP to configure. |
| Backups and restore | MVP | 3 | Encrypted, off-site, with a restore drill before release (T31). See [../deployment/backup-and-restore.md](../deployment/backup-and-restore.md). |
| Upgrades with migrations on start and release notes | MVP | 3 | T32. See [../deployment/upgrades.md](../deployment/upgrades.md). |
| Structured JSON logs with `requestId` and `tenant_id` | MVP | 1b | Part of API plumbing (T11). |
| Opt-in observability stack (OpenTelemetry, Grafana or SigNoz) | Future | Not scheduled | Designed as an optional Compose profile in [../performance/strategy.md](../performance/strategy.md); no task in the 36. |

---

## 2. E-commerce (spec §7)

### 2.1 Storefront

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Server-rendered storefront on its own host | MVP | 1b | TanStack Start SSR, header, footer and theme tokens rendered on the server (T14). Store cookies are `__Host-` and never shared with the dashboard. |
| Responsive layouts | MVP | 1b to 3 | Phone first; 4, 8 and 12 column grid; checked at 375, 768, 1280 and 1440 px (T12, T14, T19, T34). |
| Customizable homepage with reusable content sections | MVP (fixed section types) | 2 | Proposed in design/screens.md: a fixed list of section types (hero, category row, product grid, banner, text) that the merchant can reorder, hide and fill (T19). Not a free-form builder. |
| Homepage builder (add and configure any sections) | After launch | 4 | Cut list: "the biggest UI work in the product". `storefront_page` stores sections as typed JSON when it comes. |
| Product listings (category pages) | MVP | 2 | Product grid 2, 3 then 4 across; "Load more" with a real link fallback (T19). |
| Categories | MVP | 2 | T16, T19. |
| Collections (curated product groups) | After launch | 4 | Cut list with the homepage builder. Tables are in the schema. |
| Search | MVP | 2 | PostgreSQL trigram or full-text index on product title (T19). |
| Filters | MVP | 2 | Price, size, colour and in-stock filters on category pages, in a bottom sheet on phones (T19; proposed in design/screens.md). |
| Sorting | MVP | 2 | Sort on category and search pages (T19). |
| Product detail pages | MVP | 2 | Variant choice as buttons, price and delivery cost visible near Add to cart (T19). |
| Product variants | MVP | 2 | See Products. |
| Product images and galleries | MVP | 2 | Image carousel on phones, thumbnails from 1024 px; AVIF and WebP in several widths with `srcset` (T17, T19). |
| Product reviews and ratings | After launch | 4 | Cut list: needs moderation and spam work. |
| Wishlist | After launch | 4 | Cut list. |
| Shopping cart for guests and signed-in shoppers | MVP | 2 | Guest cart keyed on a hashed opaque `__Host-store_cart` token (T20). |
| Guest checkout as the main path | MVP | 2 | No account needed; the order gets a status link with its own token (T21). |
| Checkout: address, delivery charge, COD and bank transfer | MVP | 2 | Server re-prices every line, conditional stock update prevents overselling, `Idempotency-Key` stops double orders (T21). Nepal address fields: province, district, municipality, phone. |
| Customer accounts with emailed sign-in codes | MVP | 2 | Our own tenant-scoped module, not Better Auth: 6-digit code, 10 minutes, 5 tries (T22). PoC: 23 of 23 checks (`phase0-review/shopper-auth-poc/`). |
| Order history for signed-in shoppers | MVP | 2 | T22. |
| Claiming past guest orders after sign-in | MVP | 2 | Only after the emailed code is verified, only within the same store (T22). |
| Saved shopper addresses | MVP | 2 | `customer_address`. Per design/screens.md, saved addresses come in T22 if time allows; otherwise checkout prefills the last used address. |
| Shopper password sign-in | Future | Not scheduled | MVP uses emailed codes only. |
| Shopper phone (SMS) sign-in | After launch | 4 | Second channel on the same shopper auth tables, when a merchant needs it (design/screens.md). |
| Coupons (discount codes) | MVP | 2 | One code type; see Discounts (T29). |
| Discounts beyond one code type | After launch | 4 | See Discounts. |
| Related products | MVP | 2 | "More from this category" on the product page (T19). Added by the owner on 18 Dec 2026. |
| SEO metadata: page titles, descriptions, clean URLs | MVP | 2 to 3 | Per-product SEO fields in the product editor, per-tenant slugs, Lighthouse SEO 95+ checked in CI on storefront pages (T16, T19, T34). |
| Sitemap | MVP | 2 | `sitemap.xml` per store host from published products and categories (T19). Added by the owner on 18 Dec 2026. |
| Robots configuration | MVP | 2 | Default `robots.txt` per store host (T19). Added by the owner on 18 Dec 2026. |
| Policy and contact pages (returns, delivery, privacy, contact) | MVP | 2 | Plain text pages filled in settings (T28; proposed in design/screens.md). |
| Custom content pages (free-form) | After launch | 4 | With the homepage builder (`storefront_page`). |
| Navigation menu editor | After launch | 4 | Cut list. MVP uses a fixed menu built from categories. |
| Store's own domain | MVP (single install) | 3 | A single-store install serves the owner's own domain through Caddy with automatic HTTPS (T30). On-demand TLS for many hosted store domains comes with hosted mode (Phase 4). |

### 2.2 Products

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Simple products | MVP | 2 | A simple product has one default variant, so price, SKU and stock always live on the variant (T16). |
| Variable products with options (for example size and colour) | MVP | 2 | `product_option`, `product_option_value`, `product_variant` (T16). |
| Product attributes | MVP (as variant options) | 2 | Attributes that make variants (size, colour) are options. Descriptive attributes that do not make variants, such as a specification table for electronics, are not designed: see the scheduling list. |
| SKU | MVP | 2 | Per variant (T16). |
| Pricing | MVP | 2 | Integer minor units with a currency code, per variant (T16). |
| Sale pricing (compare-at price) | MVP | 2 | Compare-at price per variant in the product editor and on the product page (T16, T19; design/screens.md). |
| Stock tracking | MVP | 2 | See Inventory (T18). |
| Product status (draft, published, archived) | MVP | 2 | Archive instead of delete; orders keep snapshots so edits never rewrite history (T16). |
| Multiple images | MVP | 2 | Media grid in the product editor (T17). API built (upload, order, alt text, delete); the grid is a dashboard screen, not built. |
| Categories | MVP | 2 | T16. |
| Search metadata | MVP | 2 | SEO title and description per product (T16). |
| Rich text description, sanitized on save | MVP | 2 | Allowlist sanitizer, no scripts or styles (T16). |
| Edit conflict protection (`ETag` / `If-Match`) | MVP | 2 | Stops two staff members overwriting each other (T11, T16). |
| Bulk import and export (CSV) | Future | Not scheduled | Not in the 36 tasks; product import is not designed yet. |
| Digital products and downloads | Future | Not scheduled | Not in the spec or the Phase 0 design. |

### 2.3 Inventory

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Stock quantities, variant-level | MVP | 2 | `inventory_level` per variant (T18). |
| Stock adjustments with a reason | MVP | 2 | Adjust dialog on the inventory screen (T18). |
| Inventory movement history | MVP | 2 | Append-only `inventory_movement` with reason and user (T18). |
| Prevent overselling with transaction-safe stock updates | MVP | 2 | Conditional `available >= qty` update inside the order transaction (T21). |
| Restock on cancel | MVP | 2 | Matching inventory movement in the same transaction (T23). |
| Low-stock alerts in the dashboard | MVP | 2 | Low-stock threshold per variant, a low-stock filter on the inventory screen, and a count in the overview's "Needs attention" block (T18, T27; design/screens.md). |
| Low-stock email alerts | Future | Not scheduled | Designed as an outbox subscriber with a partial index ready; not one of the 36 tasks. |
| Several stock locations | Future | Not scheduled | `stock_location` exists with one default location in the MVP. |

### 2.4 Orders

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Order creation, placed once, with a per-store order number | MVP | 2 | One database transaction; `order_counter` per tenant; idempotent checkout (T21). |
| Order history | MVP | 2 | Staff see each order's status history in `order_event` (T23); shoppers see their orders in their account (T22). |
| Order list with filters | MVP | 2 | Cursor pagination, filter and sort allowlists (T23). |
| Order status management | MVP | 2 | Allowed transitions only; illegal ones return 409 (T23). |
| Payment status | MVP | 2 | Pending, paid, refunded per order; shown in the list and detail (T21, T23). |
| Shipping status | MVP | 2 | Fulfilment states such as to ship, out for delivery and delivered, with a `fulfillment` record; `orders:fulfil` permission (T23). |
| Order cancellation with restock | MVP | 2 | T23. |
| Refund workflow (recorded) | MVP | 2 | Cancelling a paid order writes a `refund` record; the money itself is returned outside the platform until gateways exist (T23). |
| Gateway refunds (money sent back through Khalti, eSewa, Fonepay) | After launch | 4 | Comes with payment gateways. |
| Order notes | MVP | 2 | Staff notes in the `order_event` log (T23). |
| Printable invoices | MVP | 2 | A4 print layout in NPR (T24). |
| Email notifications | MVP | 2 | Order placed and status changes; sent by the worker from outbox events (T26). |
| Guest order status page | MVP | 2 | Reached through the tokenised link in the order email, valid 30 days (T21). |
| Block a phone number or email from ordering (fake COD protection) | MVP | 3 | Staff block from an order or the Customers page; checkout refuses both. Built with the Phase 3 fixes. |
| Phone OTP for cash-on-delivery orders | Future | Not scheduled | "In a later phase" in the threat model. |

### 2.5 Payments

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Extensible payment-provider architecture | MVP | 2 | The payments module has one adapter per provider (`cod`, `bank-transfer`); gateway adapters are added later behind the same interface (T21). |
| Cash on delivery | MVP | 2 | Needed in Nepal from day one (T21). |
| Manual bank transfer with staff confirmation | MVP | 2 | Payment instructions in store settings (T28). Only `payments:confirm` can mark it paid, with a reference number, and every confirmation is audited. |
| Payment never assumed from a frontend response | MVP | 2 | A payment changes state only through a staff action with `payments:confirm` or, later, a verified webhook. |
| No raw card details stored | MVP (rule) | 1b onward | No card data is collected in the MVP. Gateways after launch use the provider's own pages or tokens. |
| Payments stored as integer minor units with currency | MVP | 1b | No floating point anywhere in pricing. |
| Khalti, eSewa and Fonepay gateways | After launch | 4 | Cut list. Each needs a merchant account, a sandbox and webhook tests. Which one first is still open. |
| Payment webhooks verified securely | After launch | 4 | Signature checked on the raw body, timestamp tolerance, `unique (provider, provider_event_id)`, status re-fetched from the provider. Designed now, built with the first gateway. |
| Daily bank-transfer reconciliation report | After launch | 4 | Threat-model mitigation; not one of the 36 tasks. MVP relies on the audit log. |
| Card payments through an international processor | Future | Not scheduled | Not in the Phase 0 design. |

### 2.6 Shipping

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Delivery zones | MVP | 2 | Proposed in design/screens.md: flat rates by zone (for example Kathmandu valley, major cities, rest of Nepal), using the `shipping_zone` and `shipping_rate` tables (T21, T28). The roadmap's "flat shipping rates" are one flat rate per zone. |
| Shipping methods | MVP (one per zone) | 2 | Each zone has one delivery method with its rate and delivery time, chosen at checkout. Several methods per zone (for example standard and express) are not scheduled. |
| Shipping charges | MVP | 2 | Shown in the cart before checkout, with an optional free-delivery threshold (T20, T21, T28). |
| Delivery status | MVP | 2 | Fulfilment states on the order, emailed to the shopper (T23, T26). |
| Tracking information | MVP | 2 | Tracking number and courier name on the fulfilment, shown to the shopper (T23). Added by the owner on 18 Dec 2026. |
| Courier integrations | Future | Not scheduled | Not designed yet. |
| Nepal address format (province, district, municipality, phone) | MVP | 2 | Phone is required because COD riders call (T21). |

### 2.7 Discounts

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| One discount code type: percent or fixed amount off the order | MVP | 2 | Optional minimum, usage limit and dates; redemptions recorded in `discount_redemption` (T29). |
| Discount rules beyond one code type (per product, buy X get Y, automatic) | After launch | 4 | Cut list: "A rule engine is a project of its own". |

---

## 3. Dashboard (spec §8)

### 3.1 Overview

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Revenue overview | MVP | 2 | Revenue KPI figure, in NPR with lakh grouping (T27). |
| Orders overview | MVP | 2 | Orders KPI figure and the "Needs attention" block: bank transfers to verify, low-stock variants, orders to ship today (T27; design/screens.md). |
| Sales chart | MVP | 2 | Revenue line chart for the last 30 days (T27; design/screens.md). |
| Recent orders | MVP | 2 | On the overview (T27). |
| Low-stock alerts | MVP | 2 | In "Needs attention", linked to the inventory low-stock filter (T18, T27). |
| Quick actions | MVP | 1b to 2 | Command menu (Ctrl/Cmd K) in the dashboard shell (T13) and a "New" action on the overview (Phase 0 mockup). |
| Customer statistics | After launch | 4 | Cut list: "Analytics beyond four KPIs". The customer list shows orders and total spent per customer in the MVP (T25). |
| Top-selling products | Future | Not scheduled | Shown in the Phase 0 overview sketch but not in the overview's screen list in design/screens.md; see the scheduling list. |
| Recent activities feed | Future | Not scheduled | Audit rows are written from Phase 1b and each order shows its own timeline, but no activity feed is designed; see the scheduling list. |
| Analytics and reports beyond four KPIs | After launch | 4 | Cut list: reports need real data to design against. |
| Figures from real database data only | MVP | 2 | No hardcoded statistics in production screens; KPIs tested against a fixed seed (T27). |

### 3.2 Management sections

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Dashboard on its own host with navigation and layout | MVP | 1b | T13. Design: "the calm ledger" in [../design/design-system.md](../design/design-system.md). |
| Sign-in, verification, invitation and reset pages | MVP | 1b | T10, T13. |
| Products, categories and images | MVP | 2 | T16, T17. |
| Inventory | MVP | 2 | T18. |
| Orders | MVP | 2 | List, detail, verify-payment sheet (T23). |
| Customers list and detail | MVP | 2 | T25. |
| Customer export | Future | Not scheduled | `customers:export` permission reserved; export is audited when built. |
| Discounts | MVP | 2 | Code list and editor for the one MVP type (T29). |
| Shipping settings | MVP | 2 | Zones, rates, delivery times (T28). |
| Payments settings | MVP | 2 | COD on/off; bank transfer on/off with account details and instructions (T28). |
| Team: invite, change role, remove | MVP | 1b | Built-in roles only (T10, T13). Team screen at `/admin/team` (built 19 December 2026). |
| Roles | MVP (built-in, read-only) | 1b | Members are assigned one of the built-in roles. A role editor comes with custom roles (Phase 4). |
| Settings | MVP | 2 | Store details, branding, payments, shipping, notifications (T28). |
| Store customization | MVP | 2 | Branding screen with live preview (T28). See section 4. |
| Integrations | After launch | 4 | Payment gateway settings and API keys. |
| Audit log viewer | Future | Not scheduled | Rows are written from Phase 1b; a screen to browse them is not one of the 36 tasks. |
| Loading, empty, error and success states | MVP | 1b | Skeletons, empty states, error banners with `requestId`, success toasts (T12, T13). |
| NPR money display with lakh grouping and tabular figures | MVP | 1b | `Intl.NumberFormat('en-IN')`, for example Rs 1,25,000 (T12). |
| Light and dark themes | MVP | 1b | Tokens are defined for both in [../design/design-system.md](../design/design-system.md), and each screen is screenshot-checked in light and dark (T12). |
| Dashboard initial JS under 200 KB compressed per route | MVP | 1b to 3 | Bundle-size check on every pull request ([../performance/strategy.md](../performance/strategy.md)). |

---

## 4. Customization and extensibility (spec §9)

Approved decision 8: the MVP ships logo, brand colour and font only. Deeper customization is the first job after launch; moving it into the MVP would add about 5 to 6 weeks.

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| Business-specific branding: logo | MVP | 2 | T28. |
| Colour themes: brand colour | MVP | 2 | Drives the storefront's primary button and accents; contrast checked against text tokens (T28). Light and dark are built in. |
| Typography configuration: heading font from a curated list of six | MVP | 2 | T28. Body text stays Inter. |
| Storefront themes: one built-in theme | MVP | 1b to 2 | T14, T19. |
| Deeper theme customization (layouts, more tokens, section styles) | After launch | 4 | Roadmap Phase 4 row; "first in line after launch". |
| Several themes or a theme marketplace | Future | Not scheduled | Not designed. Third-party theme code is not planned for the initial version (see [business-modules.md](./business-modules.md)). |
| Configurable navigation | After launch | 4 | Navigation menu editor (cut list). MVP menu is built from categories. |
| Feature toggles | MVP (table and check only) | 1b | `tenant_module` per business; small switches inside a module (for example "allow cash on delivery") are that module's settings. |
| Business-specific settings | MVP | 1b to 2 | `tenant_settings` plus each module's validated settings. |
| Custom domain support | MVP (single install) / After launch (hosted) | 3 / 4 | See Storefront. |
| Module registration architecture | MVP | 1b | See section 1.1 and [business-modules.md](./business-modules.md). |
| Homepage builder, collections, custom content pages | After launch | 4 | See Storefront. |
| Custom CSS or code injection by store owners | Future | Not scheduled | Not designed; would conflict with the strict nonce-based CSP. Any proposal needs a security review first. |

---

## 5. Mobile and API readiness (spec §10)

No separate mobile application is built in the MVP. All backend functionality is reachable through documented APIs.

| Feature | Scope | Phase | Notes |
| --- | --- | --- | --- |
| One versioned REST API (`/api/v1`) that owns every business rule | MVP | 1b | The web app holds no business rules and no database connection, so a mobile app needs no new backend (T11). See [../api/conventions.md](../api/conventions.md). |
| Business logic not coupled to server-rendered frontend functions | MVP (rule) | 1b onward | Only `apps/api` imports `packages/db`; a dependency check enforces it. |
| OpenAPI 3.1 document generated from Zod contracts | MVP | 1b | Committed; CI fails on an unannounced breaking change (T11). |
| Stable API contracts: shared Zod contracts and typed API client packages | MVP | 1b | `packages/contracts`, `packages/api-client` (T6, T11). Additive changes stay in v1. |
| Consistent error responses, API pagination, idempotency keys | MVP | 1b | Problem-details errors, cursor pagination (T11). |
| Upload support through the API | MVP | 2 | Image upload endpoints under `/api/v1`, usable by any client (T17). |
| Mobile-friendly checkout and order flows | MVP | 2 | Phone-first storefront; checkout journey tested at 375 px under slow 4G (T21, E2E 14). |
| Mobile-compatible authentication | MVP (designed and tested in PoC) / After launch (shipped) | 1b / 4 | Staff: bearer token from Better Auth's `bearer` plugin, tested in the PoC. Shoppers: the token in the response body, sent as a bearer header, tested in the shopper PoC. Used by apps after launch. |
| Token and session lifecycle design | MVP | 1b to 2 | Staff sessions revoked on sign-out and password change; shopper sessions end after 7 days idle or 30 days total; only token hashes are stored. See [../security/authentication.md](../security/authentication.md). |
| Token-only API host for mobile apps and integrations | After launch | 4 | Designed (Issue 3): strips cookies, takes bearer tokens and API keys only. Switched on when `API_HOST` is set, which the MVP does not need. |
| Staff mobile app (React Native with Expo) | After launch | 4 | Roadmap Phase 4 "mobile app"; spec §16 Phase 6. `apps/mobile` is not created before launch. |
| Shopper mobile app | After launch | 4 | Same API with the shopper token plus `X-Store-Id`. Whether staff or shopper app comes first is decided in its design review. |
| Integration API keys scoped to one business | After launch | 4 | `@better-auth/api-key`, hashed, shown once, permission-scoped; tested in the Better Auth PoC. |
| Outgoing webhooks for integrations | Future | Not scheduled | The outbox could feed them; not designed. |
| Push notifications | Future | Not scheduled | Comes with a mobile app design review. |
| API `v2` with six months of `v1` overlap | Future | Not scheduled | The versioning rule is set now; there is no v2 plan. |

---

## Spec items that need a scheduling decision

These are bullets in spec §6 to §10 that the approved roadmap does not place in any phase. On 18 December 2026 the owner moved sitemap, robots configuration, related products and tracking information into the MVP; the six below stay unscheduled until after launch. Each needs the owner's decision (MVP, after launch, or dropped) before code is written for it, recorded in [../roadmap/roadmap.md](../roadmap/roadmap.md) first.

| Spec item | Section | Current state | Note for the decision |
| --- | --- | --- | --- |
| Product attributes that do not make variants | §7 Products | Not designed | Matters for electronics and fashion stores (spec §2). |
| Several shipping methods per zone | §7 Shipping | One method per zone in the MVP | Standard and express, for example. |
| Top-selling products | §8 Dashboard | In the Phase 0 sketch only | Decide when T27 starts, with the four KPI figures. |
| Recent activities | §8 Dashboard | Not designed | Could read from `audit_log`; overlaps with the audit log viewer. |
| Notification preferences per user | §6 Core | Not designed | Store-level email settings are in the MVP (proposed). |
| File manager screen | §6 Core | Not designed | Uploads work where they are used in the MVP. |

## Keeping this catalogue in sync

- A feature changes scope only through the roadmap. Update [../roadmap/roadmap.md](../roadmap/roadmap.md) first, then this file, in the same pull request.
- When a row is built, add "Built in vX.Y" to its Notes and link the test that proves it. Do not mark a row built because its table exists.
- Acceptance criteria for the whole product are in [acceptance-criteria.md](./acceptance-criteria.md).
