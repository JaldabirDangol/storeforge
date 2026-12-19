# Phased roadmap

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 12. Phased implementation roadmap

A sellable single-store MVP takes about 30 weeks for one full-time developer: 121.5 estimated developer-days plus a 25 percent buffer. Payment gateways, deeper customization, hosted multi-store mode, the mobile app and new industries come after launch. The task-by-task estimates are under Issue 7 near the top; revise them at each gate.

*Diagram: A sellable single-store product in about 30 weeks, buffer included (implementation roadmap · 6 phases, 5 gates)*

```mermaid
flowchart TB
  p0["Phase 0: Architecture review<br/>now"]
  g0{{"Gate: you approve the corrected architecture"}}
  p1a["Phase 1a: Validation spikes<br/>weeks 1 to 2"]
  g1a{{"Gate: each spike passes its checklist,<br/>or the stack choice it tests changes"}}
  p1b["Phase 1b: Foundation<br/>weeks 3 to 10"]
  g1b{{"Gate: cross-store tests green, and you can sign in,<br/>invite a teammate and deploy staging from CI"}}
  p2["Phase 2: Store MVP<br/>weeks 11 to 24"]
  g2{{"Gate: a demo store takes a COD order end to end<br/>on a phone, and staff fulfil it"}}
  p3["Phase 3: Release and pilot<br/>weeks 25 to 30"]
  g3{{"Gate: fresh VPS install from the docs under an hour,<br/>a restore drill succeeds, the pilot shop runs a week of real orders.<br/>First point the product can be sold"}}
  p4["Phase 4: After launch<br/>from week 30"]
  p0 --> g0 --> p1a --> g1a --> p1b --> g1b --> p2 --> g2 --> p3 --> g3 --> p4
```

Each phase ends at a gate you check before the next one starts; Phase 3’s gate, after a week-long pilot with a real shop, is the first point the product can be sold.

| Phase | Weeks | Delivers | Gate to move on |
| --- | --- | --- | --- |
| 0. Architecture review | now | This document and the decisions in section 13 | You approve the corrected architecture |
| 1a. Validation spikes | 1 to 2 | Four throwaway test builds: Drizzle, RLS on real PostgreSQL, Better Auth in NestJS, shopper login | Each spike passes its checklist, or the stack choice it tests changes |
| 1b. Foundation | 3 to 10 | Monorepo and CI, Docker dev stack, schema with RLS, staff auth with built-in roles, API plumbing, design tokens and base components, dashboard and storefront shells, staging deploy | Cross-store tests green; you can sign in, invite a teammate and deploy staging from CI |
| 2. Store MVP | 11 to 23 | Products with variants, images, inventory, storefront pages and search, cart, checkout with COD and bank transfer, shopper accounts, orders, customers, invoice, order emails, four KPI tiles, store settings, one discount code type | A demo store takes a COD order end to end on a phone, and staff fulfil it |
| 3. Release and pilot | 24 to 29 | Production install, backup and restore, upgrades, end-to-end and security tests, speed and accessibility pass, guides, one-week pilot | A fresh VPS install from the docs takes under an hour; a restore drill succeeds; the pilot shop runs a week of real orders |
| 4. After launch | from 30 | Payment gateways, deeper customization, custom roles, hosted multi-store mode, Nepali, mobile app, new industries | Each starts with its own short design review |

Tests are written inside every phase, not saved for Phase 3: no module leaves Phase 2 without its unit, integration and cross-tenant tests. Phase 3 adds the journeys, the attack tests and the measurements that need the whole system.

#### Issue 7: a roadmap one developer can finish

##### Problem

The first roadmap promised a sellable product in 28 weeks, but it was drawn phase by phase, never added up task by task. When I counted the work in developer-days, the old Phase 2 and Phase 3 alone came to more than their 15 weeks, and Phase 3 still carried custom roles, MFA, a homepage builder, reviews and a wishlist. One person also has to review every line an AI agent drafts, run the tests, fix the deploys and answer the first store owner. The old plan had no room for that.

##### Recommendation

Ship a smaller first product: a single-store install that one shop can run on its own server. Hosted multi-store mode stays in the design, and the RLS tests run from Phase 1, but it isn’t sold until after launch. The days below are your time as the one developer, assuming AI agents draft much of the code while you review, test and fix it. The “AI can draft” column shows where that assumption is strong and where it isn’t.

| # | Task | Days | Phase | AI can draft | Risk |
| --- | --- | --- | --- | --- | --- |
| 1 | Drizzle: stable release against 1.0 RC on our schema, migrations and RLS | 2 | 1a | partly | Medium: the choice shapes all schema code |
| 2 | RLS test bench on real PostgreSQL: roles, policies, pooled connections | 2 | 1a | partly | High: a leak between stores is silent |
| 3 | Better Auth in NestJS: organizations, invitations, sessions, API keys | 3 | 1a | partly | High: the NestJS adapter is a community package |
| 4 | Shopper login: guest checkout, email codes, claiming past orders | 2 | 1a | partly | Medium |
| 5 | Write up the four results and the decisions they settle | 1 | 1a | no | Low |
| 6 | Monorepo with Bun and Turborepo, lint, type checks, CI | 3 | 1b | yes | Low |
| 7 | Docker dev stack: database, mail catcher, file storage | 1 | 1b | yes | Low |
| 8 | Core schema and migrations: store, staff, settings, audit log | 4 | 1b | partly | Medium |
| 9 | Database roles, RLS policies, tenant wrapper, cross-store tests | 4 | 1b | partly | High: isolation |
| 10 | Staff auth: sign-in, sessions, invitations, built-in roles, permission guard | 5 | 1b | partly | High: security |
| 11 | API plumbing: errors, pagination, idempotency keys, OpenAPI, logs | 3 | 1b | yes | Low |
| 12 | Design tokens and base components: forms, table, dialog, toast | 5 | 1b | partly | Medium: needs your eye for quality |
| 13 | Dashboard shell: navigation, layout, sign-in pages, empty states | 3 | 1b | yes | Low |
| 14 | Storefront shell: header, footer, theme tokens rendered on the server | 3 | 1b | partly | Medium: speed on mid-range phones |
| 15 | Staging deploy to a VPS from CI | 2 | 1b | partly | Medium |
| 16 | Products with variants and options, categories: API and dashboard screens | 8 | 2 | partly | Medium |
| 17 | Image upload and resizing, on disk or S3-compatible storage (built: disk driver, `product_image`, upload, order, alt text, delete, public and dashboard serving; S3 driver and dashboard media grid not built) | 3 | 2 | yes | Low |
| 18 | Inventory: stock per variant, adjustments with history | 3 | 2 | partly | Medium |
| 19 | Storefront pages: home with fixed sections, category, product, search, related products from the same category, sitemap and robots.txt per store host | 8.5 | 2 | partly | Medium |
| 20 | Cart for guests and signed-in shoppers | 3 | 2 | partly | Medium |
| 21 | Checkout: address, flat shipping rates, COD and bank transfer, stock check, order placed once (built: API, `/checkout` and confirmation page; see API conventions) | 6 | 2 | partly | High: money and stock |
| 22 | Shopper accounts: email-code sign-in, order history, claiming guest orders (built: API, claim at sign-in, `/account/sign-in`, `/account`, order and profile pages; see [authentication](../security/authentication.md)) | 4 | 2 | yes | High: account takeover |
| 23 | Orders in the dashboard: list, filters, detail, status changes, cancel with restock, tracking number and courier on the fulfilment, shown to the shopper (built: API, dashboard list and detail, shopper order page; see [API conventions](../api/conventions.md)) | 6 | 2 | partly | Medium |
| 24 | Printable invoice | 1 | 2 | yes | Low |
| 25 | Customers: list and detail (built: admin API and dashboard screens, read only; see [API conventions](../api/conventions.md)) | 2 | 2 | yes | Low |
| 26 | Order emails sent by the background worker | 3 | 2 | partly | Medium: delivery to real inboxes |
| 27 | Overview page with four KPI tiles from real order data | 2 | 2 | yes | Low |
| 28 | Store settings: name, logo, brand color, font, payment instructions, shipping rates | 3 | 2 | partly | Low |
| 29 | One discount code type: percent or fixed amount off the order (built: tables, admin API, evaluation and redemption service, dashboard screen; applying a code in cart and checkout comes with tasks 20 and 21) | 2 | 2 | yes | Low |
| 30 | Production Docker Compose, Caddy with automatic HTTPS, first-owner setup | 4 | 3 | partly | Medium |
| 31 | Backup and restore scripts, with a restore drill (built: `backup.sh` with row-count manifest, `restore.sh` for database and files, `restore-drill.sh`; first drill passed 19 Dec 2026, see [restore log](../operations/restore-log.md)) | 2 | 3 | partly | High: an untested backup is no backup |
| 32 | Upgrades: migrations on start, release notes | 2 | 3 | partly | Medium |
| 33 | End-to-end tests for checkout and fulfilment, security tests | 5 | 3 | partly | Medium |
| 34 | Accessibility, Lighthouse and phone speed pass, one load test | 4 | 3 | partly | Medium |
| 35 | Install guide and store-owner guide | 2 | 3 | yes | Low |
| 36 | Pilot: one real shop runs a week of orders, fix what it finds | 5 | 3 | no | High: the fixes are unknown until then |

The tasks add up to 121.5 developer-days, about 24.5 weeks at five days a week. The two weeks of test builds (tasks 1 to 5) are timeboxed and get no buffer. The other 111.5 days get a 25 percent buffer, which adds about 5.5 weeks for sick days, holidays, a library that misbehaves and review rounds with you. That makes **about 30 weeks to a sellable MVP**:

- **Phase 1a, validation spikes:** weeks 1 to 2.
- **Phase 1b, foundation:** weeks 3 to 10.
- **Phase 2, store MVP:** weeks 11 to 24.
- **Phase 3, release and pilot:** weeks 25 to 30.

That is about the same calendar as before for noticeably less scope, because the old 28 weeks were optimistic. If client work on Fiverr takes two days a week, the same plan runs about 48 weeks. Section 12 below now follows this plan, and each phase still ends at a gate you check before the next one starts.

##### Trade-offs

- **Single-store installs only at launch:** you can’t sell a hosted plan on day one. The schema keeps tenant\_id and RLS from Phase 1, so hosted mode later means provisioning, domains and billing, not a rewrite.
- **One theme with brand settings:** you listed premium customization as a must-have, and this MVP ships only logo, brand color and font. I put deeper customization first in line after launch; if a buyer needs it at launch, it adds about five to six weeks by my estimate.
- **No payment gateway:** COD and bank transfer let a shop take orders without a gateway contract. Khalti, eSewa and Fonepay come right after launch, each with its own sandbox and webhook testing.
- **English only:** the design tokens already include a Devanagari font, so Nepali can come later without a redesign.
- **Built-in roles only:** owner, admin, manager and staff cover a small shop’s team; custom roles wait. (Four roles, as the auth design specifies; confirmed by the owner on 19 Dec 2026.)
- **A longer timeline than you may want:** I’d rather show 29 honest weeks than 28 that slip to 40.

##### What I cut and why

| Cut from the MVP | Why it can wait |
| --- | --- |
| Hosted multi-store selling and SaaS billing | Needs billing, domain onboarding and support for many shops; the first sales are single installs |
| Payment gateways | Each needs a merchant account, a sandbox and webhook tests; COD and bank transfer work on day one |
| Homepage builder, collections, navigation editor | The biggest UI work in the product; fixed homepage sections serve a first shop |
| Custom roles | Built-in roles fit a small team |
| Enforced MFA for staff | The Better Auth test build will show what it costs; enforcement comes with hosted mode |
| Reviews and wishlist | Moderation and spam work for a feature shoppers can live without at first |
| Discount rules beyond one code type | A rule engine is a project of its own |
| Nepali and other languages | Needs a translation layer and per-language content |
| Analytics beyond four KPIs | Reports need real data to design against |
| Mobile app | Uses the same API later; nothing in the MVP blocks it |
| Other industries, CRM, invoicing module | Each starts with its own design review after the shop works |


### Change on 18 December 2026: four small spec items added to the MVP

The owner chose to add four storefront and shipping items from spec §7 that the approved roadmap had not scheduled. They add 3.5 developer-days, which moves the sellable MVP from about 29 to about 30 weeks.

| Item | Task | Days | Smallest version |
|---|---|---|---|
| Sitemap | 19 | 1 | `sitemap.xml` per store host, generated from published products and categories |
| Robots configuration | 19 | 0.5 | Default `robots.txt` per store host that points to the sitemap and blocks cart, checkout and account pages |
| Related products | 19 | 1 | "More from this category" on the product page, published and in-stock products only |
| Tracking information | 23 | 1 | Tracking number and courier name on the fulfilment, shown in the shopper's order page and the shipped email |
