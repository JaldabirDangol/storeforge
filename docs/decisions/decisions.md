# Approved decisions

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 13. Decisions needed before Phase 1

Eight decisions block Phase 1; each has a recommendation, so a yes to all eight is enough to start.

| # | Decision | Options | Recommendation |
| --- | --- | --- | --- |
| 1 | Drizzle version | Pin 1.0 RC (rc.6) / start on 0.x stable | Pin 0.45.4 stable with drizzle-kit 0.31.11 (no caret) and use only the core query builder; move to 1.0 after it is final, about 1 to 2 days of work (Issue 1) |
| 2 | Shopper accounts | Separate tenant-scoped customer auth / second Better Auth instance | Separate module with emailed sign-in codes, already tested in Issue 5 (23 of 23 pass); Better Auth can’t scope an email to one store |
| 3 | First thing to sell | Single-store installs on the customer’s VPS / hosted multi-tenant SaaS | Single-store installs first; hosted multi-store selling after launch (Phase 4), on the same code with RLS on from day one |
| 4 | Dashboard host | Own host per audience (`admin.` or `app.`), each calling the API on its own origin / same host as the store under `/admin` | Own host. Dashboard, store and api hosts each get their own `/api` paths through Caddy, hosted stores sit on a separate shops domain, and every session cookie uses `__Host-` (Issue 3) |
| 5 | MVP scope cuts | Keep the full storefront list / move reviews, wishlist, homepage builder, extra languages, custom roles and MFA to after launch | Move them; ship one complete sales path first, about 29 weeks for one developer (Issue 7) |
| 6 | File storage in installs | Bundled S3-compatible container / customer’s external bucket (R2, B2, S3) | Support both, default to external for less to back up |
| 7 | Design direction | Approve section 10 as is / change font, accent or layouts | Your call, after looking at the three mockups in Issue 6; checklist at the end of section 10 |
| 8 | Store customization in the MVP | Logo, brand colour and font only / deeper theme customization in the MVP | Logo, colour and font in the MVP; deeper customization is the first job after launch. Moving it into the MVP adds about 5 to 6 weeks (Issue 7) |

Also worth deciding early, but not blocking: which transactional email provider to document as the default, and which Nepali payment gateway to integrate first after launch.

#### Review round 2: what changed

You asked for seven fixes before Phase 1. Each has its own section below with the problem, my recommendation, the trade-offs and the evidence. Four small test builds ran against a real PostgreSQL 16. They are throwaway code kept in the project files under `phase0-review/`, not Phase 1 code.

| # | Issue | What I found | Change to the plan |
| --- | --- | --- | --- |
| 1 | Drizzle | Stable 0.45.4 does everything we need; tested on our schema, migrations and RLS | Pin `drizzle-orm` 0.45.4 and `drizzle-kit` 0.31.11; move to 1.0 after it is final |
| 2 | RLS | 33 of 33 checks pass, through PgBouncer too; the old draft had three faults | Permissive tenant policy, `nullif(…, '')::uuid`, FORCE ROW LEVEL SECURITY; the worker gets no BYPASSRLS |
| 3 | Hosting and cookies | The contradiction is gone | One host per audience, each with its own `/api` paths; `__Host-` cookies; a cookie-free api host for apps |
| 4 | Better Auth | 24 of 24 tests pass, after three fixes in our own code | Adopt it behind our own thin auth layer, with exact versions |
| 5 | Shopper sign-in | 23 of 23 tests pass | Our own small module with emailed codes; Better Auth for staff only |
| 6 | Design research | 5 of 6 galleries viewed; Dribbble blocked me with a rate limit | Three mockups for your review |
| 7 | Roadmap | Counted task by task: about 29 weeks to a sellable MVP | Smaller MVP; hosted multi-store, payment gateways and the homepage builder move after launch |

Section 13 now has eight decisions. Rows 1 to 7 are updated, and row 8 is new: how much store customization the MVP needs.


## Changes after approval

| Date | Change | Effect |
|---|---|---|
| 18 Dec 2026 | The owner added sitemap, robots configuration, related products (same category) and tracking information to the MVP | +3.5 developer-days; the MVP moves from about 29 to about 30 weeks. See [../roadmap/roadmap.md](../roadmap/roadmap.md). |
| 19 Dec 2026 | File storage in installs (decision 6) changed: uploaded files are stored on the server's own disk by default, in the `media` volume, backed up with the database. The bundled MinIO container is removed: its images can no longer be pulled. An external S3-compatible service (R2, B2, S3) comes later as an option. | Nothing extra to run or pay for in a single-store install. Task 17 builds the disk driver first; `STORAGE_DRIVER=s3` follows when needed. |
| 19 Dec 2026 | Staff roles stay at four: owner, admin, manager and staff (the roadmap summary had said three). Manager runs day-to-day work (products, orders and refunds, payments, stock, customers) without settings or staff management. | No change to the build; the roadmap line now matches the auth design. |
