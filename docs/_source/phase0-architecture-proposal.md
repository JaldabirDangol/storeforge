# Business platform: Phase 0 architecture proposal

Dec 17, 2026 · @jaldabirddd

## Summary and pushbacks

The stack holds up: build a NestJS modular monolith on Node 26, a TanStack Start frontend, PostgreSQL with Drizzle, and Better Auth, shipped as one Docker Compose bundle. Five changes to the spec make it safer and smaller, and none of them changes your stack choice.

1. **Let Better Auth’s organization plugin be the tenant, membership, role and invitation system.** It already ships owner/admin/member roles, custom roles stored per organization, 48-hour invitations and an active organization on the session. That removes four of the spec’s suggested modules (Tenants, Memberships, Roles, Permissions) as hand-built code.
2. **Keep shop customers separate from staff logins.** Staff are Better Auth users who belong to businesses. Shoppers belong to one store, and the same email at two stores is two customers. Customer accounts get their own small, tenant-scoped auth module, not rows in Better Auth’s global user table.
3. **Serve the API on the same origin as each frontend, under `/api`, through Caddy.** The dashboard and each store host get their own /api paths, so sessions stay first-party \_\_Host- cookies with no CORS. Mobile apps and integrations use a separate api host that takes only bearer tokens and API keys (Issue 3).
4. **Turn on PostgreSQL Row-Level Security from the first migration, behind a tenant-scoped transaction wrapper.** Retrofitting RLS later is much harder than starting with it, and it costs one `set_config` per request.
5. **Cut the MVP to one complete sales path.** The homepage builder, reviews, wishlist, extra languages, enforced MFA, custom roles, payment gateways and hosted multi-store selling move to after launch (Phase 4, Issue 7). Two things stay: cash on delivery and bank transfer, both needed in Nepal from day one.

What I checked on 17 December 2026:

| Piece | Status today | What it means for us |
| --- | --- | --- |
| [TanStack Start](https://tanstack.com/blog/tanstack-start-1-0) | 1.0 stable since 13 Oct 2026, built on Vite and Nitro | Usable but young. Pin exact versions, keep business logic out of server functions. |
| [Start self-hosting](https://tanstack.com/start/latest/docs/framework/react/guide/hosting) | Nitro plugin, `vite build`, run `node .output/server/index.mjs` | Runs as a plain Node container. |
| [NestJS](https://newreleases.io/project/npm/@nestjs/core/release/12.2.0) | 12.7.2 is the latest on npm (16 Dec 2026) and passed the Issue 4 test; v12 [moved to ESM](https://infoq.com/news/2026/04/nestjs-12-roadmap-esm) | Start on 12 with ESM, Express adapter. |
| [Node.js](https://nodejs.org/en/blog/announcements/evolving-the-nodejs-release-schedule) | Node 26 is the current LTS (entered LTS Oct 2026) | Use Node 26 images in production. |
| [Better Auth + NestJS](https://better-auth.com/docs/integrations/nestjs.md) | Community package `@thallesp/nestjs-better-auth`; Fastify support is beta | Use Express, wrap the package behind our own guard so it can be swapped. |
| [Better Auth security](https://better-auth.com/docs/reference/security.md) | scrypt by default, custom hash allowed; origin checks; SameSite=Lax, httpOnly, Secure cookies | Plug in Argon2id to meet the spec, configure `trustedOrigins` per environment. |
| [Better Auth organizations](https://better-auth.com/docs/plugins/organization.md) | Roles, dynamic custom roles, invitations, teams | Becomes our tenancy and RBAC base. |
| [Better Auth Expo](https://better-auth.com/docs/integrations/expo.md) | Session cookie kept in SecureStore, app scheme in `trustedOrigins` | Mobile login is covered without a second auth system. |
| [Drizzle ORM](https://orm.drizzle.team/docs/latest-releases) | 0.45.4 (8 Oct 2026), latest stable; 1.0 is still at rc.6 | Pin 0.45.4 with drizzle-kit 0.31.11; move to 1.0 after it is final (Issue 1). |
| [Drizzle RLS](https://orm.drizzle.team/docs/rls) | `.enableRLS()`, `pgPolicy`, `pgRole` in migrations, tested on 0.45.4 | Policies live in the schema and migrate with it. |
| [Turborepo + Bun](https://turborepo.dev/blog/turbo-2-6) | Bun package manager stable since Turborepo 2.6, including `bun.lock` v1 | Your Bun workspaces + Turborepo plan works. |
| [PostgreSQL](https://phoronix.com/news/PostgreSQL-19-Released) | 19 released 19 Nov 2026 | Launch on 18; move to 19 after its first minor releases. |

### Review round 2: what changed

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

### Issue 1: Drizzle 1.0 RC or stable

Use stable Drizzle: pin `drizzle-orm` 0.45.4 and `drizzle-kit` 0.31.11 exactly, and move to 1.0 as one planned task after 1.0 is final. Everything our schema needs works on 0.45.4, including RLS policies in migrations; I checked it against a real PostgreSQL database.

**Problem.** The first draft pinned 1.0.0-rc.6. A release candidate should be frozen, but this one is not: rc.6 (20 Nov 2026) still changed how values are decoded, the migration snapshot format and how the PostgreSQL driver is packaged. Drizzle’s roadmap lists four open items before 1.0, including down migrations and changes to `migrate`, and gives no date. Pinning the RC means taking breaking changes in the database layer, which is where tenant isolation lives.

**Recommendation.**

- Pin `drizzle-orm@0.45.4` and `drizzle-kit@0.31.11` with no caret, on the `pg` (node-postgres) 8.x driver.
- Write repositories with the core query builder: select, insert, update, delete and transactions. Skip relational queries (`relations()` with `db.query`) in Phase 1, because 1.0 removes that API and lists no breaking change for the core builder.
- Turn on RLS with `.enableRLS()` and write policies with `pgPolicy` and `pgRole('app_user').existing()`. 1.0 deprecates `.enableRLS()` but still accepts it.
- Upgrade after 1.0 is final and has a first patch release: run `drizzle-kit up` to convert the migrations folder, then `drizzle-kit check`, swap `.enableRLS()` for `pgTable.withRLS(...)`, replay every migration on an empty database in CI and rerun the RLS tests. Without relational queries I estimate one to two days.

|  | 0.45.4 (stable) | 1.0.0-rc.6 |
| --- | --- | --- |
| npm tag | `latest`; patches on 21 Sep and 8 Oct 2026 | `rc`; breaking changes in rc.5 (21 Oct) and rc.6 (20 Nov) |
| RLS in migrations | `.enableRLS()`, `pgPolicy`, `pgRole`; tested below | `pgTable.withRLS()`, same `pgPolicy` and `pgRole` |
| Relational queries | v1 API, removed in 1.0 | v2 API (`defineRelations()`) |
| Migrations | one journal file; applies migrations newer than the last one applied | one folder per migration; applies any missing migration; rollbacks still on the roadmap |
| Cost later | one upgrade task, about 1 to 2 days | none for 1.0, but each RC can break the build |

**Trade-offs.**

- We pay for one migration later instead of none. Staying on the core builder keeps it small.
- We give up what only 1.0 has: relational queries v2, validators built into `drizzle-orm`, and a migrator that also applies older migrations merged from other branches. The MVP needs none of them, and `drizzle-zod` still works on 0.45.
- Fixes to 0.x may slow down once 1.0 ships. If 1.0 is final before Phase 1 ends, upgrade then instead of carrying 0.x into Phase 2.
- `npm audit` reports four moderate warnings for `drizzle-kit` 0.31.11, all from an old `esbuild` dev-server advisory. `drizzle-kit` runs only on developer machines and in CI, not in the API image.

**Evidence.**

- Versions and dates come from the npm registry, read with `npm view` on 17 Dec 2026: `drizzle-orm` 0.45.4 (8 Oct 2026) and `drizzle-kit` 0.31.11 (21 Sep 2026) carry the `latest` tag; 1.0.0-rc.6 (20 Nov 2026) carries `rc`. The first RC came out on 30 Apr 2026.
- Spike on 17 Dec 2026, throwaway, on local PostgreSQL 16 with `uuidv7()` stubbed (it is built in from PostgreSQL 18). The schema had a tenant table, customer and order tables with composite primary keys `(tenant_id, id)`, a composite foreign key, an enum and a `bigint` money column. `drizzle-kit generate` wrote `ENABLE ROW LEVEL SECURITY`, `CREATE POLICY … AS RESTRICTIVE … TO "app_user"` and the composite foreign key, and wrote a later policy change as `ALTER POLICY`.
- In the same spike, the migrator ran as `app_owner`. As `app_user`, inside a transaction that called `set_config('app.tenant_id', …, true)`, tenant A saw only its own order through both the core builder and a relational query, tenant B saw only its own, and an insert for the other tenant was rejected by the restrictive policy. The generated SQL also had a permissive policy for app\_user, which is required: a restrictive policy alone hides every row (Issue 2, test 1a). A plain query on the same pooled connection after the transaction returned no rows.
- One finding for the RLS policy in section 7: once a transaction that set `app.tenant_id` ends, the setting reads as an empty string on that connection, not as NULL. The original policy, `current_setting('app.tenant_id', true)::uuid`, then failed with “invalid input syntax for type uuid” instead of returning no rows. `nullif(current_setting('app.tenant_id', true), '')::uuid` fixed it and still returns no rows.
- Pages read on 17 Dec 2026: [upgrading to v1](https://orm.drizzle.team/docs/upgrade-v1), [v0 to v1 changes](https://orm.drizzle.team/docs/v0-v1-changes), [rc.6 release notes](https://orm.drizzle.team/docs/latest-releases/drizzle-orm-v1rc6), [roadmap](https://orm.drizzle.team/roadmap), [row-level security](https://orm.drizzle.team/docs/rls).

### Issue 2: RLS, checked on a real database

The tenant rules hold on a real PostgreSQL once three faults in the first draft are fixed: all 33 checks passed on PostgreSQL 16.15 with PgBouncer 1.22, and the worker no longer needs `BYPASSRLS`.

**Problem.** The first draft would not have worked as written.

- It used a restrictive policy on its own. PostgreSQL grants rows only through permissive policies, so with restrictive policies alone nobody sees any row. Every tenant query would have returned nothing.
- It cast the setting with `current_setting('app.tenant_id', true)::uuid`. Once a transaction-local setting ends, that connection reads it back as an empty string, not NULL, and the cast fails with “invalid input syntax for type uuid”. Every pooled connection that had served a tenant would have broken.
- It left out `FORCE ROW LEVEL SECURITY` and gave the worker a `BYPASSRLS` role. Without FORCE, the table owner skips the policies, and so does every default view and `SECURITY DEFINER` function it owns. A bypass role for the worker means one missing filter in a job touches every shop.

**Recommendation.**

- One permissive policy per tenant table, for all commands, with `using` and `with check` on `tenant_id = app.current_tenant_id()`. That function returns `nullif(current_setting('app.tenant_id', true), '')::uuid`, so a missing and an empty setting both mean no tenant. A restrictive policy is added only beside the permissive one, to narrow it.
- `ENABLE` and `FORCE ROW LEVEL SECURITY` on every tenant table, all owned by `app_owner`, which nobody logs in as.
- The tenant is set only by `set_config('app.tenant_id', $1, true)` inside the request’s transaction. Session-level `set_config(..., false)` and `SET` are banned by a lint rule.
- Views are created with `security_invoker = true`.
- Six roles, each with its own credential:

| Role | Logs in | `BYPASSRLS` | Used by | Rights |
| --- | --- | --- | --- | --- |
| `app_owner` | no | no | nobody directly | owns the schema, tables, policies and views |
| `app_migrate` | yes, migration container only | no | one-off migration job | inherits nothing; `SET ROLE app_owner` for schema changes, `SET ROLE app_xtenant` for cross-tenant data backfills |
| `app_user` | yes, api container | no | API | read and write on tenant tables; no DDL; 40 connections at most |
| `app_worker` | yes, worker container | no | job worker | reads and locks every job row; other tables only with the job’s tenant set; runs the listed maintenance functions; 5 connections |
| `app_xtenant` | no | yes | nobody; owns the maintenance functions | rights only on the tables those functions touch |
| `app_backup` | yes, backup container | yes | `pg_dump` | reads everything through `pg_read_all_data`, writes nothing; 2 connections |

**How the worker is restricted.** I compared two designs. With a `BYPASSRLS` worker, a job query that forgets its tenant filter reads or changes every shop, on every table the worker can reach. The chosen design gives the worker no bypass. It sees every tenant’s jobs through extra policies on the job table only. It then runs each job in its own transaction with that job’s tenant set, so the same policies as the API apply. Work that really spans tenants, such as purging expired sessions or platform totals, goes through a short list of `SECURITY DEFINER` functions owned by `app_xtenant`, each with a pinned `search_path` and runnable by `app_worker` only. The worker’s database URL exists only in the worker service’s environment, and the backup credential only in the backup service’s. In production each login is allowed only from its own container network, with `scram-sha-256`; the spike used trust authentication, so that part is not tested yet.

**How it is tested.** The checks below run in CI against the real roles. A CI audit query also fails the build in six cases: a role other than `postgres`, `app_xtenant` or `app_backup` has `BYPASSRLS`; `app_xtenant` can log in or gains a member; a tenant table lacks ENABLE, FORCE, `app_owner` as owner or a permissive policy; a view lacks `security_invoker`; a `SECURITY DEFINER` function lacks a pinned `search_path` or can be run by `PUBLIC` or `app_user`; a runtime role owns objects or can create them. I planted four faults and it caught all four. A further CI step, not yet written, will read `docker compose config` and fail if the worker or backup credential shows up in the api service.

**Trade-offs.**

- Every request runs in a transaction and pays one extra round trip for `set_config`.
- Each cross-tenant task needs a migration that adds a reviewed function. That is slower than writing a query in the worker, and it keeps every bypass visible in review.
- Under FORCE, a data backfill run as `app_owner` updates 0 rows without any error. Migration authors switch to `app_xtenant` with a grant for that migration only, and migration tests compare row counts.
- RLS stops a query that forgot its tenant filter. It does not stop code that can run any SQL as `app_user`, because that code can set another tenant’s id itself. All queries stay parameterised, with no SQL built from input.
- Foreign-key and unique checks ignore RLS. Composite keys on `(tenant_id, id)` mean such a check can only match rows of the caller’s own tenant.
- PgBouncer in transaction mode works with this design. Named prepared statements need `max_prepared_statements` above 0; node-postgres uses unnamed statements unless a query is given a name.

**Evidence.** Spike on 17 Dec 2026, throwaway, on PostgreSQL 16.15 and PgBouncer 1.22.0 in transaction mode with one server connection, using node-postgres 8.23.1 with a pool of 2. Scripts, raw output and the audit are in the project files under `phase0-review/rls`. The behaviour matches the PostgreSQL manual pages for [CREATE POLICY](https://www.postgresql.org/docs/current/sql-createpolicy.html), [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [set\_config](https://www.postgresql.org/docs/current/functions-admin.html) and [CREATE VIEW](https://www.postgresql.org/docs/current/sql-createview.html), and the [PgBouncer features page](https://www.pgbouncer.org/features.html).

| Check | Expected | Result |
| --- | --- | --- |
| Restrictive policy alone, tenant set | 0 rows | 0 rows |
| Permissive tenant policy, then a restrictive rule added | 5 of 10 rows, then 3 | 5, then 3 |
| Local setting, then COMMIT or ROLLBACK; next request on the same connection | setting gone, 0 rows | empty string, 0 rows, same backend |
| Insert with no tenant, or with another tenant’s id | rejected | “new row violates row-level security policy” |
| Update another tenant’s rows by id | 0 rows changed | 0 rows |
| Session-level `set_config`, next request sets nothing | leaks (the bug to avoid) | next request saw tenant A’s 10 rows |
| Old `::uuid` cast on a reused connection | error | “invalid input syntax for type uuid”; the `nullif` version returned NULL |
| Table owner with FORCE off, then on | all rows, then 0 | 20, then 0 |
| Migration as owner under FORCE: add column, index, check, then backfill | schema changes work, backfill touches 0 rows | as expected; as `app_xtenant` with a one-off grant, 20 rows |
| `app_user` tries 10 escalations: `SET ROLE`, `SET SESSION AUTHORIZATION`, `CREATE`, disable RLS, drop policy, grant itself `BYPASSRLS`, run a maintenance function | all denied | 10 of 10 denied |
| Worker: jobs with no tenant, then products under the job’s tenant | 3 jobs and 0 products, then 10 products | as expected |
| Worker: insert products, read sessions, `SET ROLE app_xtenant`, open a 6th connection | all refused | all refused |
| Worker runs the session purge function | 2 expired sessions deleted across both shops, 2 kept | as expected |
| `pg_dump` as `app_backup`, as `app_user`; `app_backup` deletes | 20 rows; refused; denied | as expected |
| PgBouncer: client 2 after client 1’s local setting, then after a session-level one | 0 rows, then a leak | 0 rows on the same server connection, then 10 leaked rows |
| Default view against a `security_invoker` view, FORCE off | default view leaks | 10 rows against 3; with FORCE the default view returns 0 |
| `EXPLAIN` as `app_user` on 100,020 products | index scan | index scan, tenant condition inside the index condition |
| CI audit with four planted faults | four flagged | all four flagged |

### Issue 3: one hosting and cookie layout

**Problem.** Sections 1 and 5 routed every browser call through `/api` on the same host, while section 13 recommended a separate `admin.` host for the dashboard and section 6 put the staff cookie on that host. Read together, they left open whether the dashboard and the storefront share an origin, which cookie lives on which host, and how mobile apps reach the API. The two ideas fit once stated precisely: every host a browser visits gets its own `/api/*` route to the one api service, so each frontend calls the API on its own origin, and hosts are split by audience.

**Recommendation.** Three kinds of host in front of one api service. A browser only ever talks to the host it loaded the page from.

| Host | Serves | Sign-in | Cookie | API paths Caddy forwards |
| --- | --- | --- | --- | --- |
| `app.<platform>.com` (hosted) | Dashboard | Staff session | `__Host-` staff session | `/api/v1/auth/*`, `/api/v1/admin/*`, `/api/v1/health/*` |
| `<store>.<platform>shops.com` (hosted) | Storefront | Optional shopper session, guest cart | `__Host-store_session` | `/api/v1/store/*` |
| `shop.merchant.com` (custom domain) | Storefront | Same as a hosted store | `__Host-store_session` | `/api/v1/store/*` |
| `api.<platform>.com` (hosted) | Mobile apps, integrations, payment webhooks | Bearer tokens and API keys only | None; Caddy strips `Cookie` | `/api/v1/*` |
| `shop.example.com` (self-hosted) | Storefront | Optional shopper session, guest cart | `__Host-store_session` | `/api/v1/store/*` |
| `admin.example.com` (self-hosted) | Dashboard | Staff session | `__Host-` staff session | `/api/v1/auth/*`, `/api/v1/admin/*`, `/api/v1/health/*` |

A self-hosted install adds `api.example.com` only when a mobile app ships. The marketing site at `<platform>.com` gets no `/api` route.

- **No CORS anywhere.** The dashboard calls `/api/v1/admin/...` on its own host and the storefront calls `/api/v1/store/...` on its own, so every browser call is same-origin and the api never sends `Access-Control-Allow-Origin`.
- **Stores on a separate registrable domain in hosted mode.** `<platform>shops.com` and `<platform>.com` are different sites to a browser, so a store page cannot set a cookie the dashboard receives, and `SameSite=Lax` keeps the staff cookie off any cross-site POST a store page sends. Merchant theme code and embeds run on store hosts, which is where cross-site scripting is most likely, so this is the boundary that matters most.
- **`__Host-` on every session cookie.** The prefix forces `Secure`, `Path=/` and no `Domain` attribute, and the browser rejects the cookie otherwise. One store subdomain therefore cannot plant a session cookie for another store (cookie tossing), even though all hosted stores share `<platform>shops.com`.
- **Audience checked twice.** Caddy forwards only the paths in the table for each host. In the api, a `HostAudienceGuard` classifies the host as dashboard, store or api host and answers 404 for anything else, such as `/api/v1/admin/*` on a store host.
- **Server-side rendering.** TanStack Start server functions call `http://api:3000` on the internal network, forward the incoming cookie and send the original host in `X-Forwarded-Host`. The api trusts that header only from the internal network.
- **Custom domains and store subdomains** use Caddy’s on-demand TLS. Caddy calls an internal api endpoint with `?domain=` before it requests a certificate, and the api answers 2xx only for a verified `tenant_domain` row, so nobody can make the server request certificates for names we do not serve. The same block serves hosted subdomains, so launch needs no wildcard certificate.

**Self-hosted install.** `shop.example.com` and `admin.example.com` share the site `example.com`, so `SameSite=Lax` does not stop the shop from sending a request to the admin host. Three checks close that gap: `__Host-` cookies (nothing planted from the shop host), Better Auth’s origin checks on `/api/v1/auth/*`, and on `/api/v1/admin/*` a rule that every state-changing request carries `Origin: https://admin.example.com` exactly and, where the browser sends it, `Sec-Fetch-Site: same-origin`. A request from the shop arrives as `same-site` and gets 403. Serving the dashboard under `/admin` on the shop host would save one DNS record, but storefront scripts would then run in the same origin as staff sessions; I recommend against it.

**Better Auth cookie names need explicit configuration.** Better Auth 1.7.30, the current npm release, names its cookies `__Secure-better-auth.session_token` on HTTPS. That cookie is host-only and `Secure`, but `__Secure-` still allows a `Domain` attribute, so it does not block cookie tossing. Its source (`dist/cookies/index.mjs`) prepends `__Secure-` to any configured name while secure cookies are on, so naming a cookie `__Host-…` would give `__Secure-__Host-…`. The configuration that should produce real `__Host-` cookies is `advanced.useSecureCookies: false`, `advanced.defaultCookieAttributes: { secure: true }`, and `advanced.cookies.<cookie>.name` set to `__Host-ba.<cookie>` for `session_token`, `session_data`, `account_data` and `dont_remember`. The Better Auth proof of concept (issue 4) has to confirm that sign-in, session reads and sign-out work with those names. If it does not work, the fallback is the default `__Secure-` cookie plus the Origin and Fetch-Metadata checks above; hosted mode stays safe because stores sit on another registrable domain.

**Mobile apps** talk to the api host only. The staff app holds a Better Auth bearer token in SecureStore and sends `Authorization: Bearer`. Better Auth’s Expo plugin replays the session as a `Cookie` header, which the api host strips, so the staff app uses the bearer plugin instead. The shopper app sends its `customer_session` token as a bearer header plus `X-Store-Id`, and the api checks that the token belongs to that store. Native requests carry no ambient cookies, so cross-site request forgery does not apply; stripping cookies on the api host stops a browser from using it as a cookie-authenticated side door.

**Trade-offs**

- Hosted mode needs a second domain (`<platform>shops.com`) and DNS for both. A self-hosted install needs two DNS records, three once the mobile app ships.
- More Caddy site blocks and a host check in the api. A wrong host list fails closed with 404, which is the safe direction but can confuse a first-time self-hoster, so the setup script writes the Caddyfile from `ADMIN_HOST`, `STORE_HOST` and `API_HOST`.
- On-demand TLS issues a certificate on the first visit to each store host, so that first request is slower and the certificate authority’s rate limits apply. With many stores, `*.<platform>shops.com` can move to one wildcard certificate, which needs a Caddy build with a DNS provider module.
- All hosted stores share the site `<platform>shops.com`. `__Host-` cookies keep their sessions apart; submitting the domain to the Public Suffix List would make each store its own site to browsers, and can wait until after launch.
- No CORS means a merchant cannot call the API from their own browser frontend on another origin in v1. Server-to-server calls with API keys still work.
- Local development runs the same Caddyfile with `app.localhost`, `shop.localhost` and `api.localhost`. Caddy issues certificates from its own local authority for `.localhost` names, so `__Host-` cookies, which need HTTPS, behave as in production.

**Evidence.** Pages opened on 17 Dec 2026: [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) for the `__Host-` and `__Secure-` rules, host-only cookies and `SameSite=Lax`; [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https) and [Caddy global options](https://caddyserver.com/docs/caddyfile/options) for on-demand TLS (`ask` receives `?domain=`, 2xx approves, on-demand must be restricted) and local certificates; [Better Auth cookies](https://www.better-auth.com/docs/concepts/cookies) and [Better Auth options](https://www.better-auth.com/docs/reference/options); [Public Suffix List](https://publicsuffix.org/learn/) for cookie boundaries. I also read the cookie code in the `better-auth` 1.7.30 package downloaded from npm.

### Issue 4: Better Auth proof of concept

Better Auth passed all 24 tests, but only after we added three small pieces of our own code. My recommendation is to adopt it, with those pieces kept in our own auth module and pinned versions.

**Problem.** Phase 1 was going to depend on two things nobody had run together: Better Auth’s organization plugin and the community NestJS module `@thallesp/nestjs-better-auth`. Nobody had checked membership, roles, invitations or API access against real HTTP calls. If any of them failed, the gap would appear after the staff dashboard was built on top.

**What I built.** A throwaway NestJS app with 24 automated tests. Each test sends real HTTP requests to the app on a random port, backed by a real PostgreSQL 16.15 database. It is not Phase 1 code. Versions tested on 17 Dec 2026, all npm `latest`:

- NestJS 12.7.2 on the Express 5.3 adapter, with `bodyParser: false`
- better-auth 1.7.30, with the organization, bearer and `@better-auth/api-key` 1.7.30 plugins
- @thallesp/nestjs-better-auth 2.8.1, @node-rs/argon2 2.2.2 and TypeScript 6.0.3
- Node 22.23. The production target, Node 26, was not available on the test machine.

The access-control setup:

- Roles: owner, admin, manager and staff.
- Better Auth’s own resources: organization, member, invitation and apiKey.
- Our resources: `products` read/write and `orders` read/refund.

Code, README and the full test output are in `/mnt/project-files/phase0-review/better-auth-poc/`.

| Area | What the tests showed | Result |
| --- | --- | --- |
| Email verification | Sign-in is refused with 403 `EMAIL_NOT_VERIFIED` until the emailed link is opened | Pass |
| Session cookie | Sent as `__Host-staff_session; Path=/; HttpOnly; Secure; SameSite=Lax`, with no `Domain`. Session reads and sign-out work with that name | Pass |
| Passwords | Stored as `$argon2id$v=19$m=19456,t=2,p=1` through the custom hash | Pass |
| Sign-out | The old cookie and the old bearer token both get 401 on the next request | Pass |
| Membership | Own business 200. Another business’s URL 404, so a stranger can’t probe ids. Switching to a business you don’t belong to is refused with 403 | Pass |
| Permissions | `@RequirePermission({orders:["refund"]})`: staff 403, manager and owner allowed. A refund always lands in the caller’s active business | Pass |
| Removed member | Next request 403 | Pass after fix (was 500) |
| Invitations | Invite as manager, accept, role stored. Cancelled, expired (48 h) and wrong-account acceptances refused. Staff can’t invite | Pass |
| Invite escalation | A manager invites someone as admin | Pass after fix (was 200) |
| Bearer token | The token from sign-in works with no cookie | Pass |
| Business API key | Owner mints `sk_org_…` and it is stored hashed. The key reads products, can’t write and isn’t accepted as a user session. It dies on delete. A manager or a non-member can’t mint one | Pass |
| CSRF, auth routes | Cookie POST from an untrusted Origin, or with no Origin, refused with 403 | Pass |
| CSRF, our routes | Cookie POST from another origin got 201 on a route without our middleware, and 403 with it | Pass after fix |

**Findings and risks**

1. **Invitations allow privilege escalation by default.** Better Auth only stops non-owners from inviting an owner. A manager with `invitation:create` could invite an admin. Our `beforeCreateInvitation` hook refuses any role above the inviter’s own. Role changes need the same rule through `beforeUpdateMemberRole`, which this proof of concept did not test.
2. **Better Auth’s CSRF check covers only its own `/api/auth` routes.** Our API routes need the Origin middleware for every cookie-bearing write. The tests show this middleware is required.
3. **`hasPermission` throws instead of returning false** when the caller has been removed from the business. Without a try/catch in our guard, the request ended in an HTTP 500.
4. **A refused business switch also clears the current one** (by design in `crud-org.mjs`). The dashboard has to handle “no active business” and send the user back to the business picker.
5. **`__Host-` works, but only through configuration.** The config is `useSecureCookies: false`, an explicit cookie name and `secure: true`. Only `session_token` was renamed, because the session cookie cache is off. If the cache is turned on later, its cookies need the same treatment.
6. **API keys need explicit permissions.** A key needs `permissions.defaultPermissions`, or every permission check on it fails. A key that lacks a permission is reported as `KEY_NOT_FOUND`, which our logs should translate.
7. **One session lookup per request.** The community module’s global guard calls `getSession` on every request, anonymous routes included. That is one database read per request. The session cookie cache would cut those reads, at the cost of revocation waiting up to the cache’s lifetime.
8. **The community module has one maintainer.** It is MIT-licensed, first published in June 2025 and has 31 releases. 2.8.1 and 3.0.0-rc.4 both came out on 13 Dec 2026. Its TypeScript peer range stops at 6 while npm `latest` is 7. Download counts couldn’t be checked from this machine.
9. ESM caused no trouble. Nest 12, Better Auth and the module all ran as native ESM with `emitDecoratorMetadata`.

Not covered: two-factor, the Expo plugin, password reset, email change, rate limiting (switched off for the tests), Fastify and Node 26.

**Recommendation: adopt, with a thin layer of our own.** Pin exact versions of better-auth, @better-auth/api-key and the community module. Keep four pieces in our own auth module:

- the membership guard;
- the permission guard;
- the API-key guard;
- the Origin middleware, plus the invitation and role-change hooks.

The community module then only mounts the handler and reads the session, which is a small part to replace if it stalls. The 24 tests become the Phase 1 auth suite and gate every upgrade.

**Trade-offs.** Better Auth already provides sessions, verification, invitations, business roles, bearer tokens and hashed API keys. That saves weeks of security-sensitive code. In return, we own three patches and must keep them working. Better Auth moves fast: 1.7.0 shipped in Aug 2026, 1.7.30 on 7 Dec 2026, and 1.8 is in beta, so every upgrade needs the test suite. The NestJS adapter depends on one person, which is why the layer we own stays thick and the borrowed part stays thin.

### Issue 5: shopper sign-in, checked

The separate shopper sign-in holds up: a test build on real PostgreSQL passed all 23 checks on 17 December 2026, after four design fixes listed below.

**Problem.** Shoppers belong to one store, not to the platform. The same email at two stores has to be two customers who can’t see each other’s orders or carry a session from one store to the other. Section 6 described this, but nothing had been tested, and four details were open: how codes are stored, how guessing is stopped, how guest orders join an account later, and whether Better Auth could do the job instead.

**What I tested.** A throwaway Node 22 service (plain `node:http`, `pg` 8, 237 lines) on PostgreSQL 16.15. Five customer tables have row-level security: one permissive tenant policy each, `FORCE ROW LEVEL SECURITY`, and an app role without `BYPASSRLS`. Every request runs in one transaction with `set_config('app.tenant_id', $1, true)`. The code, README and test output are in the project files under `phase0-review/shopper-auth-poc`; none of it is Phase 1 code.

**Design, as tested**

1. **Ask for a code.** The shopper types an email. The API always answers 202 with the same body. Within limits it emails a new 6-digit code, valid for 10 minutes, and replaces any code still live for that email. Limits: 3 codes per email per store per 15 minutes (extra requests are dropped silently), and 10 requests per IP per 10 minutes (answered 429).
2. **Enter the code.** A code works once. Five wrong tries burn it, and an email gets at most 10 tries an hour across all its codes. Success creates the customer if new, so signing up and signing in are one flow. It marks the email verified, claims guest orders, revokes any session cookie the browser sent and issues a new session.
3. **Session.** The token is 32 random bytes; the database keeps only its SHA-256. It expires after 7 days idle or 30 days in total. The browser gets `__Host-store_session` (host-only, `Secure`, `HttpOnly`, `SameSite=Lax`); a native app gets the token in the response body and sends it as a bearer header. Every lookup runs under the store’s RLS context and also compares `tenant_id`.
4. **Guest checkout.** The cart is an opaque random token in a `__Host-store_cart` cookie, stored hashed. The order keeps the email with `customer_id` empty. The confirmation email carries a status link: order id plus a random token, stored hashed, valid 30 days.
5. **Claiming.** Only a successful code check claims orders, and only those with no customer, in the same store, with the same email in any letter case. A signed-in checkout uses the account’s email and ignores any email typed into the form.
6. **Email change** (designed, not tested): the shopper verifies the new address by code, then every session for that customer is revoked.

**Results.** All 23 checks passed.

| What was checked | Result |
| --- | --- |
| Same email at store A and store B | Two customers with different ids |
| `Case@Example.com` then `case@example.COM` at one store | One customer |
| Code sign-in | Session works; cookie has `Path=/`, `Secure`, `HttpOnly`, `SameSite=Lax`, no `Domain` |
| Stored values | No plain code or token in the database |
| Five wrong codes, then the right one | All six refused |
| Code used after 10 minutes, used twice, or replaced by a newer code | Refused |
| Store A’s code entered on store B | Refused |
| Known vs unknown email | Same status, body and headers; median response times within 3 ms |
| Fifth code request for one email in 15 minutes | Same 202 answer, no email sent |
| Eleventh code request from one IP | 429 |
| Store A’s session on store B, as cookie or bearer | 401 |
| Sign-in with a planted session cookie | Old session revoked, new token issued |
| Session idle 7 days, or 31 days old with regular use | 401 |
| Logout | Token refused afterwards, not only the cookie cleared |
| Guest checkout | Order has no customer; status link needs its token, fails on store B and after 30 days |
| Store A’s cart cookie on store B | Not found |
| Claiming | Takes both same-email orders at store A; leaves other emails and store B alone; nothing claimed after a wrong code |
| RLS | Cross-store reads return no rows; no tenant set returns no rows and refuses writes; the tenant id is gone after the transaction |

**What the test build changed in the design**

- **Code storage.** A plain SHA-256 of a 6-digit code can be reversed by trying all one million values, so the code is stored as an HMAC keyed with a server secret.
- **Guessing.** Five tries per code limit nothing if anyone can ask for new codes, so code issuing and total tries per email are capped too.
- **Cart token.** An opaque random token replaces the planned signed token. It is only a lookup key, so there is nothing to sign.
- **Enumeration.** Merging sign-up into sign-in means the code request runs the same path for every email and can’t reveal whether an account exists.

**Better Auth for shoppers.** Its [database page](https://www.better-auth.com/docs/concepts/database) marks the user email as unique and documents no per-tenant uniqueness. Tables can be renamed (`modelName`, `fields`) and given extra columns (`additionalFields`), but a shared email column would still need one Better Auth instance per store or an email rewritten to include the store id. Its [email OTP plugin](https://www.better-auth.com/docs/plugins/email-otp) defaults to 5-minute codes and 3 tries, and stores codes in plain text unless `storeOTP` is changed.

**Recommendation.** Keep shoppers in our own small module with the design above, and Better Auth for staff only. In Phase 1, port it to a NestJS module on Drizzle, keep rate-limit counters in PostgreSQL so every API instance shares them, and apply the same Origin check as the staff routes to every state-changing call.

**Trade-offs**

- **Email delivery.** Sign-in only works when the code arrives. Guest checkout needs no code, so buying never depends on it. Use a transactional email service with SPF, DKIM and DMARC set on the sending domain, and watch the bounce rate.
- **Owning auth code.** About 260 lines and three tables are ours to maintain and fix; the 23 tests move into CI with them.
- **Lockout.** Anyone who knows a shopper’s email can use up its tries and block that shopper’s sign-in for up to an hour. That is acceptable for the MVP; a later fix counts tries per email and IP.
- **Wrong email at checkout.** A guest who types someone else’s email puts that order, address included, into the other person’s account once they sign in. That person already received the order emails, so it reveals little more.
- **Phone sign-in.** SMS codes can come later as a second channel on the same tables and limits. Each SMS costs money and needs an SMS provider that delivers in Nepal, so it waits until a merchant asks for it.

### Issue 6: design research and mockups

I opened five of the six galleries without signing in and built three static mockups from the section 10 design system; Dribbble was blocked. The mockups are pictures to react to, not product code.

**Problem.** The first draft set the design rules from written guidance only and left gallery research for Phase 1, so you had nothing to look at before approving the look of the product.

**What I viewed.** All pages were opened on 17 December 2026 in a cloud browser, signed out, with the most private cookie choice.

| Site | Pages viewed | Status | Lessons for this product |
| --- | --- | --- | --- |
| [Awwwards](https://www.awwwards.com/websites/e-commerce/) | E-commerce listing; Keanis; the 44º North product-detail element; Bécane Paris mobile product page | Loaded | Put the colour choice right under the image on mobile; show delivery and returns as small marks beside the price |
| Dribbble | None | Blocked: a rate-limit page for the day | None |
| [Behance](https://www.behance.net/) | Search for “ecommerce admin dashboard”; Wandr’s Fanatics design-system case study | Loaded | One token set with named owners; dense tables stay readable. Most search results were concept shots with invented figures |
| [Mobbin](https://mobbin.com/) | Public web category pages for admin dashboards (Okta, Clerk, Dropbox, Confluence) and filtering (Databricks, Front, Uptime) | Partly: deeper pages need sign-in | Task lists and small figures with a change and its period; filters as chips with date presets; a dark theme designed on its own |
| [Godly](https://godly.website/) | Redirects to recent.design; its Ecommerce and SaaS filters | Loaded | Shop sites keep the frame quiet and let product images bring the colour; no admin screens here |
| [Refero](https://refero.design/) | Home page; Dashboard screens for web apps; product-details previews | Partly: 6 of 1,731 dashboard screens visible without sign-in | One headline figure and a plain line chart (Mercury); variant pickers as large bordered buttons (Apple) |

Per-site notes are in `/mnt/project-files/phase0-review/design-research/reference-notes.md`, and 11 screenshots are in its `screens/` folder. Two of them follow.

&#91;image: Mobbin filtering pages: Databricks, Front, Uptime\]

Mobbin, filtering pages: chips, a popover, a dark overview and date presets.

&#91;image: Refero product-details previews\]

Refero, product-details previews: Apple’s model and size pickers as bordered buttons.

**Lessons.** Real admin products open on what needs doing, so the overview keeps “Needs attention” first and the four figures beside it. Filters work as removable chips, which the orders mockup uses. Shop pages that work on a phone show the variant choice and the price before anything else, and sizes read best as buttons. I left out what the concept shots lean on: gradient tiles, glow, invented charts, and award-site art direction that a small Nepali shop cannot supply photography for.

**Mockups.** All three use the sample shop Himal Thread Co. with made-up Nepali names, districts and NPR amounts, and every image is marked as sample data. The product images are drawn placeholders, not photographs. Each mockup is one HTML file with inline CSS and Inter from Google Fonts, in `/mnt/project-files/phase0-review/design-research/mockups/` (`dashboard-overview.html`, `orders.html`, `product-page.html`; open the overview with `?theme=dark` for the dark theme).

The PNGs were not rendered with Playwright. This environment blocks the Chromium download, and auto mode refused my attempt to lift that block, so it needs your approval. I rendered with WeasyPrint, an HTML-to-PDF engine, then converted to PNG. It runs no JavaScript and draws SVG `currentColor` as black, so the render script sets icon colours directly; the HTML files keep `currentColor`. I have not yet checked the HTML files in a real browser.

Dashboard overview, 1440 × 900, light theme: “Needs attention” leads, then revenue, orders, average order and cash still to collect.

&#91;image: Dashboard overview mockup, light theme\]

The same overview in the dark theme.

&#91;image: Dashboard overview mockup, dark theme\]

Orders, 1440 × 900: the Unfulfilled view with three orders selected for bulk packing and order #1042 open in the side sheet.

&#91;image: Orders page mockup with side sheet\]

Product page, 390 × 844: the first phone screen, with the cash-on-delivery badge, colour picker and sticky Add to bag.

&#91;image: Product page mockup, phone, first screen\]

Product page on a phone, full length: size buttons, the low-stock line, the delivery estimate for Kathmandu and returns.

&#91;image: Product page mockup, phone, full length\]

Product page, 1280 × 800: gallery on the left, choices and the delivery estimate on the right.

&#91;image: Product page mockup, desktop\]

**Trade-offs.** Static images cost a day and settle layout and tone, but they show no hover, focus, loading, empty or error states. Placeholders hide how real merchant photos sit next to the merchant colour. Mobbin and Refero showed only public pages; a paid account would show more flows, which I don’t think approval needs.

**Next steps.**

- [ ] Review the six images and say what to change.
- [ ] Approve the Playwright browser download so the HTML can be checked in Chromium, or open the HTML files yourself.
- [ ] Mock checkout with Nepal address fields, the empty and error states, and Nepali text in Noto Sans Devanagari before Phase 1 builds those screens.

### Issue 7: a roadmap one developer can finish

#### Problem

The first roadmap promised a sellable product in 28 weeks, but it was drawn phase by phase, never added up task by task. When I counted the work in developer-days, the old Phase 2 and Phase 3 alone came to more than their 15 weeks, and Phase 3 still carried custom roles, MFA, a homepage builder, reviews and a wishlist. One person also has to review every line an AI agent drafts, run the tests, fix the deploys and answer the first store owner. The old plan had no room for that.

#### Recommendation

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
| 17 | Image upload and resizing, on disk or S3-compatible storage | 3 | 2 | yes | Low |
| 18 | Inventory: stock per variant, adjustments with history | 3 | 2 | partly | Medium |
| 19 | Storefront pages: home with fixed sections, category, product, search | 6 | 2 | partly | Medium |
| 20 | Cart for guests and signed-in shoppers | 3 | 2 | partly | Medium |
| 21 | Checkout: address, flat shipping rates, COD and bank transfer, stock check, order placed once | 6 | 2 | partly | High: money and stock |
| 22 | Shopper accounts: email-code sign-in, order history, claiming guest orders | 4 | 2 | partly | High: account takeover |
| 23 | Orders in the dashboard: list, filters, detail, status changes, cancel with restock | 5 | 2 | partly | Medium |
| 24 | Printable invoice | 1 | 2 | yes | Low |
| 25 | Customers: list and detail | 2 | 2 | yes | Low |
| 26 | Order emails sent by the background worker | 3 | 2 | partly | Medium: delivery to real inboxes |
| 27 | Overview page with four KPI tiles from real order data | 2 | 2 | yes | Low |
| 28 | Store settings: name, logo, brand color, font, payment instructions, shipping rates | 3 | 2 | partly | Low |
| 29 | One discount code type: percent or fixed amount off the order | 2 | 2 | yes | Low |
| 30 | Production Docker Compose, Caddy with automatic HTTPS, first-owner setup | 4 | 3 | partly | Medium |
| 31 | Backup and restore scripts, with a restore drill | 2 | 3 | partly | High: an untested backup is no backup |
| 32 | Upgrades: migrations on start, release notes | 2 | 3 | partly | Medium |
| 33 | End-to-end tests for checkout and fulfilment, security tests | 5 | 3 | partly | Medium |
| 34 | Accessibility, Lighthouse and phone speed pass, one load test | 4 | 3 | partly | Medium |
| 35 | Install guide and store-owner guide | 2 | 3 | yes | Low |
| 36 | Pilot: one real shop runs a week of orders, fix what it finds | 5 | 3 | no | High: the fixes are unknown until then |

The tasks add up to 118 developer-days, about 24 weeks at five days a week. The two weeks of test builds (tasks 1 to 5) are timeboxed and get no buffer. The other 108 days get a 25 percent buffer, which adds about 5.5 weeks for sick days, holidays, a library that misbehaves and review rounds with you. That makes **about 29 weeks to a sellable MVP**:

- **Phase 1a, validation spikes:** weeks 1 to 2.
- **Phase 1b, foundation:** weeks 3 to 10.
- **Phase 2, store MVP:** weeks 11 to 23.
- **Phase 3, release and pilot:** weeks 24 to 29.

That is about the same calendar as before for noticeably less scope, because the old 28 weeks were optimistic. If client work on Fiverr takes two days a week, the same plan runs about 48 weeks. Section 12 below now follows this plan, and each phase still ends at a gate you check before the next one starts.

#### Trade-offs

- **Single-store installs only at launch:** you can’t sell a hosted plan on day one. The schema keeps tenant\_id and RLS from Phase 1, so hosted mode later means provisioning, domains and billing, not a rewrite.
- **One theme with brand settings:** you listed premium customization as a must-have, and this MVP ships only logo, brand color and font. I put deeper customization first in line after launch; if a buyer needs it at launch, it adds about five to six weeks by my estimate.
- **No payment gateway:** COD and bank transfer let a shop take orders without a gateway contract. Khalti, eSewa and Fonepay come right after launch, each with its own sandbox and webhook testing.
- **English only:** the design tokens already include a Devanagari font, so Nepali can come later without a redesign.
- **Built-in roles only:** owner, admin and staff cover a small shop’s team; custom roles wait.
- **A longer timeline than you may want:** I’d rather show 29 honest weeks than 28 that slip to 40.

#### What I cut and why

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

## 1. Architecture proposal

One NestJS API owns every business rule and every database write; the web app, a future Expo app and third-party integrations are all clients of `/api/v1`. Everything runs in four containers per deployment: Caddy, web, api and PostgreSQL, plus a worker process that reuses the api image.

*Diagram: Every client goes through one API; only the API touches the database (system architecture · 4 clients, 1 API, 4 backing services)*

Caddy is the only public entry point; the web app renders pages but reads and writes data only through the API, and the worker shares the API’s code and database.

**Runtime pieces**

| Piece | Technology | Responsibility |
| --- | --- | --- |
| Reverse proxy | Caddy 2 | HTTPS (automatic certificates; on-demand TLS for store hosts and custom domains). One site block per host kind (dashboard, store, api): each forwards only its own `/api/v1/*` paths to api and the rest to web, and the api host strips cookies. Security headers, request size limits |
| Web | TanStack Start 1.x on Node 26 | Storefront (SSR for SEO) and dashboard (client-heavy routes). Calls the API; holds no business rules and no database connection |
| API | NestJS 12 on Node 26, Express adapter | REST `/api/v1`, OpenAPI document, auth, tenancy, validation, all business modules |
| Worker | Same api image, different entry point | Background jobs: emails, low-stock alerts, invoice PDFs, webhook retries, cleanup |
| Database | PostgreSQL 18 | All data, RLS policies, the job queue |
| Object storage | Any S3-compatible service (MinIO on a VPS, or Cloudflare R2 / Backblaze B2) | Product images, invoices, exports |

**Key decisions**

- **Modular monolith.** One deployable API, split into modules with explicit public services. A module never reads another module’s tables directly.
- **Jobs in PostgreSQL, not Redis.** Use a Postgres-backed queue (pg-boss, or a small `job` table with `FOR UPDATE SKIP LOCKED`). One less service to run on a customer VPS. Add Redis only when measured load needs it.
- **Transactional outbox.** Order placement writes the order and an `outbox` row in the same transaction; the worker turns outbox rows into emails, notifications and audit fan-out. No email is lost if the API crashes mid-request.
- **Money as integers.** Prices are stored in minor units (paisa for NPR) with a currency code. No floating point anywhere in pricing.
- **One codebase, two deployment modes.** `DEPLOYMENT_MODE=multi` allows business sign-up and resolves the tenant from the hostname. `DEPLOYMENT_MODE=single` seeds exactly one business, disables business sign-up and pins every request to that tenant. Same schema, same RLS, same code.
- **Frontend server functions only for rendering.** TanStack Start server functions may fetch from the API during SSR and forward the cookie. They never touch the database, so the API stays the single source of truth for mobile and integrations.

**Tenant resolution per request**

1. Caddy passes the original `Host` header. The api first classifies the host as a dashboard, store or api host and answers 404 for paths that host does not serve (Issue 3).
2. Store hosts: the api looks up `tenant_domain` by host (cached in memory with a short TTL) to get the tenant.
3. Dashboard host: the tenant is the session’s active organization, and the api confirms a `member` row exists before anything runs.
4. Api host: the token decides. An API key belongs to exactly one tenant, a staff bearer token uses its session’s active organization checked against `member`, and a shopper token must belong to the store named in `X-Store-Id`.
5. The tenant id is then fixed for the request and passed into the tenant-scoped database transaction (section 7). Client-sent tenant ids are ignored.

## 2. Monorepo folder structure

Your layout (Bun workspaces + Turborepo, `apps/`, `packages/`, `infrastructure/`, `docs/`) is kept, with three changes: `apps/mobile` is not created until after launch (Phase 4), `packages/shared` is split by purpose so the web bundle never pulls server code, and the Nest modules live inside `apps/api` rather than as separate packages.

```text
business-platform/
├── apps/
│   ├── api/                      NestJS 12 (ESM)
│   │   ├── src/
│   │   │   ├── main.ts           HTTP entry
│   │   │   ├── worker.ts         job worker entry (same image)
│   │   │   ├── platform/         cross-cutting: config, db, tenancy, auth, http, audit, jobs, storage, mail
│   │   │   └── modules/
│   │   │       ├── settings/     business settings, branding, module toggles, domains
│   │   │       ├── catalog/      products, variants, options, categories, collections, media links
│   │   │       ├── inventory/
│   │   │       ├── customers/    customer accounts + customer auth
│   │   │       ├── cart/
│   │   │       ├── checkout/
│   │   │       ├── orders/
│   │   │       ├── payments/     provider adapters: cod, bank-transfer, later gateways
│   │   │       ├── shipping/
│   │   │       ├── discounts/
│   │   │       ├── notifications/
│   │   │       └── analytics/    read-only reporting queries
│   │   └── test/                 Supertest integration + security suites
│   └── web/                      TanStack Start
│       └── src/
│           ├── routes/
│           │   ├── (store)/      storefront routes, SSR
│           │   └── admin/        dashboard routes, lazy-loaded
│           ├── features/         per-feature UI + queries
│           └── server/           SSR helpers that call the API only
├── packages/
│   ├── db/                       Drizzle schema, RLS policies, migrations, seed
│   ├── contracts/                Zod request/response schemas shared by api, web, mobile
│   ├── api-client/               typed fetch client generated from OpenAPI
│   ├── ui/                       design tokens + shadcn-based components
│   ├── config/                   tsconfig, eslint, prettier presets
│   └── testing/                  factories and fixtures for tests
├── infrastructure/
│   ├── docker/                   Dockerfile.api, Dockerfile.web
│   ├── compose/                  compose.yml, compose.dev.yml
│   ├── caddy/                    Caddyfile
│   └── scripts/                  backup.sh, restore.sh, create-admin, upgrade
├── tests/
│   ├── e2e/                      Playwright journeys
│   └── load/                     k6 scripts
├── docs/                         architecture, api, security, deployment, ADRs
├── .github/workflows/            ci.yml, release.yml
├── package.json  bun.lock  turbo.json  tsconfig.base.json
└── .env.example  README.md
```

Rules that keep it maintainable:

- `apps/api` is the only package that imports `packages/db`. The web app cannot reach the database even by accident.
- `packages/contracts` holds Zod schemas only, no runtime server code. Nest validates with them (via a Zod validation pipe) and the OpenAPI document is generated from them, so one definition drives validation, docs and the typed client.
- Each api module exposes one public `*.service.ts` facade; other modules import only that. An ESLint boundaries rule fails CI on deep imports.
- Bun installs and runs scripts in development; every Docker image runs on Node 26.

## 3. Database ERD and schema proposal

About 40 tables in eight groups; every business-owned table carries `tenant_id` and is covered by an RLS policy. The tenant is Better Auth’s `organization` row, so tenancy, membership and roles share one source of truth.

**Conventions for every table**

- Primary keys: UUIDv7 (time-ordered, index-friendly, safe to expose). Human-facing numbers (order #1042) are separate per-tenant sequences.
- `tenant_id uuid not null` on every tenant-owned table, first column in every composite index and unique constraint, for example `unique (tenant_id, sku)` and `unique (tenant_id, slug)`.
- Composite foreign keys `(tenant_id, x_id)` between tenant tables, so a row can never point at another tenant’s row even if application code is wrong.
- `created_at`, `updated_at` as `timestamptz`; soft delete (`archived_at`) only on catalog and customers, never on orders or payments.
- Money: `bigint` minor units + `char(3)` currency. Status columns: PostgreSQL enums or `text` with check constraints.
- Orders and order lines store snapshots (title, SKU, price, address) so later product edits never rewrite history.

**Tables by group**

| Group | Tables | Notes |
| --- | --- | --- |
| Staff auth (Better Auth) | `user`, `session`, `account`, `verification`, `two_factor`, `apikey` | Global, not tenant-scoped. `user` = staff and business owners only. |
| Tenancy and RBAC (Better Auth org plugin) | `organization` (= tenant), `member`, `invitation`, `organization_role` | Custom roles live in `organization_role` per tenant. |
| Business settings | `tenant_settings`, `tenant_domain`, `tenant_module`, `storefront_theme`, `storefront_page`, `navigation_menu` | Currency, timezone, locale, branding tokens, enabled modules, homepage sections as typed JSON |
| Catalog | `product`, `product_option`, `product_option_value`, `product_variant`, `variant_option_value`, `product_image`, `category`, `product_category`, `collection`, `collection_product`, `media_asset` | A simple product has exactly one default variant, so price, SKU and stock always live on the variant |
| Inventory | `inventory_level`, `inventory_movement`, `stock_location` | One default location in MVP; `inventory_movement` is append-only |
| Customers | `customer`, `customer_address`, `customer_session`, `customer_token` | Tenant-scoped shopper accounts, `unique (tenant_id, email)` |
| Commerce | `cart`, `cart_item`, `discount`, `discount_redemption`, `shipping_zone`, `shipping_rate`, `order`, `order_line`, `order_event`, `fulfillment`, `payment`, `payment_event`, `refund`, `order_counter` | `order_event` is the status history and notes log |
| Platform | `audit_log`, `notification`, `idempotency_key`, `outbox`, job queue tables | `payment_event` has `unique (provider, provider_event_id)` to make webhooks idempotent |

**Core relationships**

```mermaid
erDiagram
  ORGANIZATION ||--o{ MEMBER : has
  USER ||--o{ MEMBER : joins
  ORGANIZATION ||--|| TENANT_SETTINGS : configures
  ORGANIZATION ||--o{ TENANT_DOMAIN : serves
  ORGANIZATION ||--o{ PRODUCT : owns
  PRODUCT ||--o{ PRODUCT_VARIANT : has
  PRODUCT ||--o{ PRODUCT_OPTION : defines
  PRODUCT_OPTION ||--o{ PRODUCT_OPTION_VALUE : lists
  PRODUCT_VARIANT }o--o{ PRODUCT_OPTION_VALUE : combines
  PRODUCT ||--o{ PRODUCT_IMAGE : shows
  MEDIA_ASSET ||--o{ PRODUCT_IMAGE : used_by
  PRODUCT }o--o{ CATEGORY : in
  PRODUCT_VARIANT ||--|| INVENTORY_LEVEL : stocked_as
  PRODUCT_VARIANT ||--o{ INVENTORY_MOVEMENT : moves
  ORGANIZATION ||--o{ CUSTOMER : serves
  CUSTOMER ||--o{ CUSTOMER_ADDRESS : has
  CUSTOMER ||--o{ CART : owns
  CART ||--o{ CART_ITEM : contains
  PRODUCT_VARIANT ||--o{ CART_ITEM : references
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--o{ ORDER_LINE : contains
  ORDER ||--o{ ORDER_EVENT : logs
  ORDER ||--o{ PAYMENT : paid_by
  PAYMENT ||--o{ PAYMENT_EVENT : receives
  ORDER ||--o{ FULFILLMENT : shipped_by
  ORDER ||--o{ REFUND : refunded_by
  DISCOUNT ||--o{ DISCOUNT_REDEMPTION : used_in
  ORDER ||--o{ DISCOUNT_REDEMPTION : applies
  SHIPPING_ZONE ||--o{ SHIPPING_RATE : prices
```

**Critical write paths**

1. **Place order** (one transaction, `READ COMMITTED`): check the `Idempotency-Key`; re-price the cart on the server; for each line run `update inventory_level set available = available - $qty where tenant_id = $t and variant_id = $v and available >= $qty` and abort if zero rows change; take the next number from `order_counter` with `select ... for update`; insert order, lines, `order_event`, `payment` (status `pending`), `discount_redemption`, `inventory_movement` and an `outbox` row; commit. The conditional update is what prevents overselling without table locks.
2. **Cancel or refund**: one transaction that restores stock with a matching `inventory_movement`, writes `order_event`, and for paid orders creates a `refund` record.
3. **Payment confirmation**: only a verified webhook or a staff action with `payments:confirm` moves a payment to `paid`; the storefront’s redirect page only reads status.

Indexes to create from the start: `(tenant_id, status, created_at desc)` on orders, `(tenant_id, slug)` and a trigram or full-text index on product title for search, `(tenant_id, available)` partial index for low-stock alerts, `(tenant_id, created_at)` on `audit_log`.

## 4. Backend module dependency diagram

Dependencies point one way: business modules depend on the platform layer and on modules below them, never sideways or upward. Twenty-three suggested modules collapse into twelve business modules on a shared platform layer.

*Diagram: Dependencies point down; only checkout orchestrates (API module dependencies · 12 business modules on one platform layer)*

Checkout calls the modules below it; orders reaches payments, inventory and customers directly, and tells notifications and analytics about changes only through outbox events.

Rules that keep it acyclic:

- **Platform layer** (`config`, `db`, `tenancy`, `auth`, `access`, `audit`, `jobs`, `storage`, `mail`, `http`) knows nothing about commerce.
- **Checkout is the only orchestrator.** It calls cart, catalog pricing, discounts, shipping, inventory and payments, then hands a finished order to orders. Nothing calls checkout.
- **Side effects flow through events.** Orders emits `order.placed`, `order.cancelled`, `payment.confirmed` into the outbox; notifications, analytics counters and low-stock alerts subscribe. That keeps notifications from importing orders and orders from importing notifications.
- **Future modules plug in at the same level.** A restaurant module would add `menus`, `tables` and `restaurant-orders`, depend on catalog and payments, and register itself through a `ModuleDefinition` (key, permissions it declares, navigation entries, settings schema). The `tenant_module` table switches it on per business. No dynamic code loading.
- CI runs a dependency check (dependency-cruiser or ESLint boundaries) that fails on cycles or on imports into another module’s internals.

## 5. API design conventions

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

## 6. Authentication and authorization strategy

Two identity populations, two auth paths: staff use Better Auth with the organization plugin; shoppers use a small tenant-scoped customer auth module. Every permission is checked in the API, inside the request’s tenant transaction.

**Staff (business owners, admins, managers, staff)**

| Concern | Decision |
| --- | --- |
| Library | Better Auth 1.7.30 with @better-auth/api-key 1.7.30 (exact versions pinned), mounted at `/api/v1/auth` in NestJS through `@thallesp/nestjs-better-auth`, wrapped by our own `AuthGuard` and our membership, permission, API-key and Origin guards and invitation hooks. The community package (one maintainer, 2.8.1 pinned) then only mounts the handler and reads the session, so it can be replaced without touching modules. Tested in Issue 4 |
| Passwords | Argon2id via Better Auth’s custom `password.hash` / `verify` (memory 19 MiB, 2 iterations, 1 lane as the OWASP floor; tune on the target VPS). Minimum length 10, breached-password check optional. The Issue 4 test confirmed the stored hash starts $argon2id$v=19$m=19456,t=2,p=1 |
| Roles and permissions | Organization plugin roles owner, admin, manager and staff over our own statement: products read/write and orders read/refund. Routes use our RequirePermission guard, which calls hasPermission and is wrapped so a removed member gets 403, not 500. An inviter can only grant roles at or below their own (beforeCreateInvitation hook; role changes need the same through beforeUpdateMemberRole). Tested in Issue 4 except role changes |
| Browser sessions | Database sessions. Staff cookie named with the `__Host-` prefix (`Secure`, `Path=/`, no `Domain`), `httpOnly`, `SameSite=Lax`, set on the dashboard host only and never sent to store or api hosts; 7-day sliding expiry, revoke on password change. Better Auth names cookies `__Secure-…` by default, so the names are configured explicitly (Issue 3) |
| CSRF | Better Auth checks `Origin` and Fetch Metadata only on its own auth routes. In Issue 4 it refused a cookie POST from an untrusted origin and one with no `Origin`. Our own API routes are not covered: a cookie POST from another origin succeeded until we added middleware. So every state-changing request that carries the staff cookie must have `Origin` equal to the dashboard origin or `Sec-Fetch-Site: same-origin`. Otherwise it gets 403 (tested) |
| Email | Verification required before creating a business; reset tokens single-use, 1-hour expiry, sent through the outbox. Invitations expire after 48 hours, and only the invited address can accept one. A cancelled invitation can’t be accepted (tested) |
| MFA | Better Auth `twoFactor` plugin (TOTP + backup codes). Built in Phase 3, then enforceable per business for owners and admins. Not covered by the Issue 4 test |
| Mobile (staff app) | Bearer token from Better Auth’s `bearer` plugin, sent to the cookie-less API host and kept in SecureStore. Issue 4 tested the bearer token, and sign-out revokes it. The Expo plugin, which keeps the session cookie instead, is the alternative and was not tested |
| Integrations | `@better-auth/api-key` keys that belong to one business (`references: "organization"`, prefix `sk_org_`). Each key has a default permission set, is shown once and is stored hashed. Only roles with `apiKey:create` can mint one, and a key is never accepted as a user session. Tested in Issue 4 |

**Shoppers (storefront customers)**

- Separate `customer` table, `unique (tenant_id, lower(email))`. The same person at two stores is two customers, which is what merchants expect.
- Sign-up and sign-in are one flow: an emailed 6-digit code, stored as an HMAC, valid 10 minutes, single use, burned after 5 wrong tries, with per-email and per-IP limits. Success revokes any session the browser sent and issues a new one; sessions end after 7 days idle or 30 days in total. A password can come later, hashed with the same Argon2id helper.
- `customer_session` with an opaque random token, stored hashed; cookie `__Host-store_session` (`Secure`, `Path=/`, no `Domain`, `httpOnly`, `SameSite=Lax`) on the store host only, so one store cannot read or plant another store’s session. Native apps send the same token as a bearer header to the api host, with `X-Store-Id`.
- Guest checkout keys the cart on an opaque random token in a `__Host-store_cart` cookie, stored hashed, and sends a status link with its own token. A successful code check claims that store’s guest orders with the same email; nothing is claimed before verification.
- Not a second Better Auth instance: its user email is unique across the whole instance, with no per-store option. The test build and its 23 checks are under Issue 5 above.

**Authorization model**

1. Permissions are strings `resource:action`, declared by each module in code: `products:read`, `products:write`, `orders:read`, `orders:fulfil`, `orders:refund`, `payments:confirm`, `inventory:adjust`, `customers:read`, `customers:export`, `team:manage`, `settings:manage`, `billing:manage`.
2. Built-in roles map to permission sets: **Owner** (all, cannot be removed, ownership transfer only), **Admin** (all but billing and ownership), **Manager** (catalog, orders, inventory, customers, discounts), **Staff** (orders read and fulfil, inventory adjust).
3. Custom roles (Phase 3) use Better Auth dynamic access control; a user can never grant a permission they do not hold.
4. Each controller method carries `@RequirePermission('orders:refund')`. The guard resolves the member’s role in the current tenant and checks it before the handler runs.
5. Object-level checks (IDOR): every lookup is `where tenant_id = $current and id = $id`, enforced by RLS even if a query forgets the filter. A row from another tenant returns 404, never 403, so ids do not leak existence.
6. The frontend hides buttons a user cannot use, but only for convenience; the API decides.

## 7. Multi-tenant isolation strategy

Isolation is enforced in three layers, and the database layer alone is enough to stop a cross-tenant read: shared tables with `tenant_id`, a tenant-scoped data-access wrapper, and PostgreSQL RLS policies the application role cannot bypass.

**Layer 1: schema.** `tenant_id` on every tenant table, composite unique keys and composite foreign keys `(tenant_id, id)`. A product in tenant A cannot reference a category in tenant B; the database rejects it.

**Layer 2: data access.** Services never receive the raw Drizzle client. They receive `TenantDb`, created per request by the tenancy interceptor:

```ts
// sketch of the contract, not final code
await tenantDb.run(async (tx) => {
  // the wrapper already ran, inside this transaction:
  // select set_config('app.tenant_id', $1, true)
  // select set_config('app.user_id',   $2, true)
  return tx.select().from(products).where(eq(products.status, 'active'));
});
```

The `true` argument makes the setting transaction-local, so it disappears at commit and can never leak to the next request that borrows the same pooled connection. Values are passed as bound parameters, never string-built.

**Layer 3: RLS.** Every tenant table has row-level security enabled and forced, and one permissive policy. Drizzle writes the policy with `pgPolicy` (and `.enableRLS()` on the stable release, see Issue 1). If Drizzle Kit does not emit `FORCE ROW LEVEL SECURITY`, it goes in a hand-written SQL migration, and the CI audit fails the build when it is missing:

```sql
create function app.current_tenant_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;

alter table product enable row level security;
alter table product force row level security;

create policy tenant_isolation on product
  as permissive for all to app_user, app_worker
  using (tenant_id = app.current_tenant_id())
  with check (tenant_id = app.current_tenant_id());
```

- With no tenant set, the function returns NULL, the comparison is never true, reads return zero rows and writes are rejected. That also covers the empty string a pooled connection holds after an earlier request’s transaction. Forgetting the wrapper fails closed.
- A restrictive policy is only ever added beside the permissive one, to narrow it. On its own it hides every row from everyone.
- The API connects as `app_user`: no `BYPASSRLS`, no DDL, owns nothing. Migrations log in as `app_migrate`, which inherits nothing and uses `SET ROLE app_owner` for schema changes, from a one-off container.
- The worker connects as `app_worker`, also without `BYPASSRLS`. It sees every tenant’s jobs through policies on the job table only, and runs each job in a transaction with that job’s tenant set. The few tasks that span tenants call `SECURITY DEFINER` functions owned by `app_xtenant`, a `BYPASSRLS` role nobody can log in as. Backups use `app_backup`, which can read everything and write nothing. The full role table is in Issue 2 above.
- Views use `security_invoker = true`, so they apply the caller’s policies, not the owner’s.
- Better Auth’s own tables (`user`, `session`, `organization`, `member`) are global and stay outside RLS; access to them goes only through Better Auth and the membership check.

**Connection pooling.** Start with the in-process `pg` pool (about 10 to 20 connections per api instance, sized from load tests). Every tenant request is one transaction with `set_config(..., true)`, and the setting ends with the transaction, so the next request on that connection starts with no tenant. The same held behind PgBouncer in transaction mode, where two different clients shared one server connection. Session-level `set_config(..., false)` and `SET` leaked tenant A’s rows to the next request in both setups, so a lint rule bans them. The cost is one extra round trip per request.

**Single-customer deployments** use exactly the same code: one `organization` row, `DEPLOYMENT_MODE=single`, the tenant id read from configuration instead of the hostname. RLS stays on, so a single-tenant install is not a different security model to test.

**Tests that must pass before any module ships**

- For every tenant-owned table, an automated test creates data in tenants A and B, then as A tries list, get by id, update and delete on B’s ids. All must return 404 or zero rows.
- A test runs a query with no tenant set, and another on a pooled connection that just served a tenant, and expects zero rows from both.
- A test tries to insert a row with another tenant’s id and expects the `with check` policy to reject it.
- Role tests: `app_user` cannot `SET ROLE`, create objects, disable RLS, drop policies or call the maintenance functions; `app_worker` cannot touch business tables without a tenant set.
- A CI audit query fails the build if any role outside the allowed list has `BYPASSRLS`, if a table with a `tenant_id` column lacks ENABLE, FORCE or a permissive policy, if a view lacks `security_invoker`, or if a `SECURITY DEFINER` function lacks a pinned `search_path`.

## 8. Security threat model

The highest risks are a cross-tenant data leak, a payment marked paid without money arriving, and a stolen staff session; each has a database-level or server-side control, not a frontend one. This is a design-time threat model, not a compliance claim. OWASP ASVS level 2 is the checklist, and the OWASP API Security Top 10 (2023) numbers are mapped below.

**Assets:** shopper personal data (names, phones, addresses), order and payment records, staff accounts, API keys, product catalog, uploaded files, database backups, server secrets.

**Trust boundaries**

- **Internet to Caddy:** every browser, mobile app, integration and payment gateway. Nothing past here is trusted until authenticated.
- **Caddy to web and api:** the only public entry points. The database, worker and object storage are never published to the internet.
- **api to PostgreSQL:** the `app_user` role, bounded by RLS. Migrations (`app_migrate`), the worker (`app_worker`, also bounded by RLS) and backups (`app_backup`) each have their own role and credential.
- **api to object storage:** a private bucket; browsers get short-lived signed URLs or images through a public, read-only path for published product media only.
- **VPS host and backups:** whoever holds SSH or the backup key holds everything, so both are treated as the crown jewels.

**Threats and mitigations** (STRIDE)

| Category | Threat in this system | Mitigation | OWASP API |
| --- | --- | --- | --- |
| Spoofing | Credential stuffing on staff login | Argon2id, per-IP and per-account rate limits, generic error messages, MFA from Phase 3 | API2 |
| Spoofing | Forged payment webhook marks an order paid | Provider signature checked on the raw body, timestamp tolerance, `unique (provider, provider_event_id)`, payment status re-fetched from the provider before changing state | API2, API10 |
| Spoofing | Cross-site request from a malicious page using the staff cookie | Same-origin calls to each host’s own `/api`, `SameSite=Lax`, Better Auth origin and Fetch-Metadata checks, our own `Origin` allowlist on `/admin` writes | API8 |
| Tampering | Price or discount changed in the checkout request | Server re-prices every line from the database; client totals are ignored | API3, API6 |
| Tampering | Stored XSS through product descriptions, reviews or custom pages | Rich text sanitized on save with an allowlist (no scripts, styles or event attributes), React escaping, strict CSP with nonces, no inline script | API8 |
| Tampering | Malicious upload (script disguised as an image, oversized file, SVG with script) | Type checked by magic bytes, 10 MB limit, images re-encoded on upload, SVG refused, private bucket, random object keys | API4, API8 |
| Repudiation | Staff member marks a bank transfer paid with no money received | Only `payments:confirm` can do it, reference number required, `audit_log` row with user, time and IP, daily reconciliation report | API5 |
| Info disclosure | Tenant A reads tenant B’s orders by guessing ids | RLS fail-closed, composite foreign keys, 404 for foreign rows, cross-tenant test suite | API1 |
| Info disclosure | Error responses leak stack traces or SQL | Problem-details errors only, `requestId` for correlation, details in server logs | API8 |
| Info disclosure | Mass assignment returns or sets hidden fields | Explicit Zod response and request schemas; unknown fields rejected | API3 |
| Denial of service | Fake cash-on-delivery orders flood a store | Rate limit per IP and per phone, order cap per guest token, phone OTP for COD in a later phase, staff can block a phone or email | API4, API6 |
| Denial of service | Huge list queries or request bodies | `limit` capped at 100, 1 MB JSON body limit at Caddy and Nest, query timeouts (`statement_timeout`) | API4 |
| Elevation | Staff user gives themselves the Owner role | `team:manage` required, cannot grant permissions you lack, owner change only through ownership transfer, all role changes audited | API5 |
| Elevation | API key used beyond its scope | Keys hashed, scoped to one tenant and a permission list, revocable, last-used time shown | API2, API5 |
| Elevation | Compromised dependency or container | Dependabot and OSV scanning in CI, lockfile committed, non-root containers with read-only file systems, database not exposed, secrets only in environment variables | API8 |
| Info disclosure | Stolen backup | Backups encrypted before leaving the server, stored off-site, restore tested each release | API8 |

**Security tests** (automated, run in CI on every pull request)

| Test | Expected result |
| --- | --- |
| Call every `/admin` route with no session | 401 |
| Call every `/admin` route as a member without the permission | 403 |
| Tenant A reads, updates and deletes tenant B’s resources by id | 404 or zero rows |
| Query with no tenant context set | Zero rows |
| Staff user assigns themselves a higher role | 403, audit entry written |
| Invalid, oversized and extra-field payloads | 422 with problem details, nothing written |
| 20 wrong passwords for one account | Rate-limited, account not revealed |
| Webhook with a bad signature or a replayed event id | 401 or ignored, no state change |
| Upload of an SVG, a renamed executable and a 50 MB file | Rejected |
| Checkout with a changed price in the body | Order uses the server price |

## 9. Performance measurement strategy

Every target below is checked by an automated job, either on every pull request or before every release, against a seeded dataset on a VPS the size a customer would rent. The numbers are the spec’s targets; nothing has been measured yet.

| Metric | Target | Measured by | When |
| --- | --- | --- | --- |
| Lighthouse Performance | 90+ | Lighthouse CI, mobile preset with throttling | Every pull request |
| Lighthouse Accessibility | 95+ | Lighthouse CI + axe in Playwright | Every pull request |
| Lighthouse Best Practices | 95+ | Lighthouse CI | Every pull request |
| Lighthouse SEO | 95+ | Lighthouse CI on storefront pages only | Every pull request |
| LCP | under 2.5 s | Lighthouse CI in the lab; web-vitals beacon in production (75th percentile) | PR + live |
| INP | under 200 ms | web-vitals beacon in production; Playwright interaction timings in the lab | Live + release |
| CLS | under 0.1 | Lighthouse CI + web-vitals beacon | PR + live |
| Dashboard route initial JS | under 200 KB compressed | Bundle-size check on the build output | Every pull request |
| API p95 latency | under 300 ms | k6 load runs; OpenTelemetry histograms in production | Release + live |
| API p99 latency | under 800 ms | Same as p95 | Release + live |
| Error rate | under 0.1 % | k6 checks; HTTP 5xx ratio from OpenTelemetry metrics | Release + live |

**Pages Lighthouse CI runs against:** storefront home, category listing, product detail, cart and checkout (4 storefront flows), plus dashboard overview and order list (2 dashboard pages, signed in through a seeded test account). Budgets are set in `lighthouserc` so a regression fails the build instead of producing a report nobody reads.

**Nepal network conditions.** Many shoppers will be on mid-range Android phones over mobile data. Lighthouse runs with its mobile throttling preset, and the Playwright checkout journey also runs under a slow-4G network profile with 4x CPU slowdown. A checkout that only feels fast on office Wi-Fi does not pass.

**Load tests (k6)**

- Scenarios: browse catalog (list, filter, product page), add to cart, checkout with cash on delivery, and staff order list with filters. Weighted roughly 70 / 15 / 10 / 5 to mirror a shop’s real traffic.
- Load steps: 10, 50, 100 and 250 virtual users, each with a 2-minute ramp and 10 minutes at steady load.
- Dataset: 5 tenants, 10,000 products with variants, 100,000 historical orders, 20,000 customers, generated by a seed script in `packages/testing`.
- Environment recorded with every run: VPS size (baseline 2 vCPU, 4 GB RAM), PostgreSQL on the same host, Node and PostgreSQL versions, pool size, commit hash.
- Collected per step: p50/p95/p99 latency per endpoint, requests per second, error rate, CPU and memory of each container, active and waiting database connections, slowest queries.

**Production observability**

- The api, worker and web server emit OpenTelemetry traces and metrics. Each trace carries `requestId` and `tenant_id`, so one slow store can be told apart from a slow platform.
- `pg_stat_statements` is on, and a weekly job lists the 20 slowest queries by total time.
- A self-hosted stack (Grafana with Prometheus and Tempo, or SigNoz) ships as an opt-in Compose profile. A small single-store customer can leave it off and still get structured JSON logs.

**Recording results.** Each run is written to `docs/performance/YYYY-MM-DD.md` with these fields: commit, environment, dataset, scenario, VU step, duration, p50/p95/p99 per endpoint, throughput, error rate, CPU and memory peaks, database connections, top 5 queries, and the changes made since the last run. A target counts as met only when a dated file shows it.

**Levers, in the order to reach for them**

1. Indexes that match real filters, checked with `EXPLAIN ANALYZE` on the seeded data.
2. Keyset (cursor) pagination everywhere; no `OFFSET` on large tables.
3. Image pipeline: on upload, generate AVIF and WebP in 3 to 4 widths (sharp in the worker, or imgproxy if on-the-fly sizing is needed), served with `srcset`, explicit width and height to protect CLS, and lazy loading below the fold.
4. Route-level code splitting: the dashboard and its chart library load only under `/admin`, so storefront pages never pay for them.
5. TanStack Query `staleTime` set per resource (catalog minutes, orders seconds) to stop refetch storms.
6. HTTP caching for public storefront GETs: `ETag` plus a short `s-maxage` at Caddy, purged by tenant when a product changes.
7. Application-level caches only with a written invalidation rule. If nobody can say when the cached value becomes wrong, it does not get cached.

## 10. UI design system specification

One token set drives two products: a calm, dense dashboard with a single petrol-blue accent, and a storefront where the merchant’s brand color leads and the platform recedes. Both use Inter, OKLCH color tokens, a 4 px spacing scale and shadcn/ui components copied into `packages/ui` and restyled.

**Skills and references used.** I applied the installed `frontend-design` and `web-design-system` skills, and `unslop` for this text. UXKIN’s library of real-site design systems is not connected, so the references below are pages I opened directly. Impeccable, UI UX Pro Max and skills for Emil Kowalski’s or Vercel’s guidance are not installed; I read Emil Kowalski’s and Vercel’s published guidance instead. On 17 December 2026 I browsed five of the galleries you listed (Awwwards, Behance, Mobbin, Godly, Refero) without signing in; Dribbble was blocked by a rate limit. The notes, screenshots and three mockups are under Issue 6.

| Reference | What I take from it |
| --- | --- |
| [Linear: how we redesigned the UI](https://linear.app/now/how-we-redesigned-the-linear-ui) | Generate themes from three inputs (base, accent, contrast) in LCH instead of hand-picking 98 variables. Every view shares one skeleton: navigation, a filter header, the main view, an optional side panel. |
| [Stripe: accessible color systems](https://stripe.com/en-es/blog/accessible-color-systems) | Build contrast into the scale: in a perceptually uniform space, steps five levels apart pass 4.5:1 for text. Contrast and vibrancy are separate goals; passing WCAG can still look muddy. |
| [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines) | Tabular numbers in comparisons; `:focus-visible` rings never hidden by sticky bars; 24 px minimum hit area (44 px on mobile); 16 px inputs on mobile; skeletons that match final layout; spinners delayed 150 to 300 ms; never `transition: all`. |
| [Emil Kowalski: great animations](https://emilkowal.ski/ui/great-animations) | Keep UI motion under 300 ms with ease-out; no animation on keyboard actions repeated all day; animate only transform and opacity; respect reduced motion. |
| [Baymard: checkout UX](https://baymard.com/learn/checkout-flow-ux-optimization) | 40% abandon over surprise costs and 18% over forced accounts: show delivery charge in the cart, make guest checkout the main path, aim for about 12 fields instead of the 19.9 average. |
| [Baymard: product pages](https://baymard.com/blog/current-state-ecommerce-product-page-ux) | Show sizes as buttons, not drop-downs (57% of sites still hide them); show the total and the return policy near Add to cart. |

The gallery pages I viewed, with their status and lessons, are in the table under Issue 6.

**Visual direction**

- **Dashboard, “the calm ledger”.** Neutral surfaces with a faint warm cast, borders instead of shadows, one accent used only for the primary action, the selected nav item, links and focus rings. Color otherwise means status. Money is the most designed element: tabular figures, NPR with lakh grouping (Rs 1,25,000, via `Intl.NumberFormat('en-IN')`), right-aligned in tables.
- **Storefront, merchant-first.** The merchant’s logo, brand color and photos carry the identity; platform chrome stays quiet. Product imagery leads, prices and delivery cost are visible early, and the primary button is always the merchant’s accent.
- **Shared rules.** Left-aligned text, sentence case, no all-caps eyebrow labels, no gradient decoration, cards only where content is a real unit (a product, an order summary), not as default wrapping.
- **Nepal context.** Many shoppers are on mid-range Android phones and patchy 4G: storefront pages target under 150 KB of JS on first load, AVIF/WebP images with `srcset`, and fonts subset and preloaded. Checkout asks for phone number (delivery riders call for COD) and province, district and municipality instead of a postal code. Dates show AD by default, with a Bikram Sambat display option planned once Nepali is added.

**Typography.** Inter (variable) for both products: it has true tabular figures and stays legible at 12 to 13 px in dense tables on low-DPI Windows screens, where Geist is less tested. Noto Sans Devanagari is the fallback for Nepali text, loaded only when a Nepali locale or Devanagari content is present. Storefront themes may swap the heading face from a curated list of six; body text stays Inter.

| Token | Size / line height | Weight | Use |
| --- | --- | --- | --- |
| `text-xs` | 12 / 16 | 500 | Badges, table meta |
| `text-sm` | 13 / 20 | 400 | Table cells, helper text |
| `text-base` | 14 / 20 | 400, labels 500 | Dashboard body and forms |
| `text-md` | 16 / 24 | 400 | Storefront body, all inputs on mobile |
| `text-lg` | 18 / 28 | 600 | Section titles |
| `text-xl` | 24 / 32 | 600 | Dashboard page titles, KPI values |
| `text-2xl` | 32 / 40 | 600 | Storefront H1 on mobile |
| `text-3xl` | 44 / 48 | 600 | Storefront H1 on desktop |

Sizes of 24 and up use -0.01em letter spacing. Tables, prices, quantities, order numbers and KPIs use `font-variant-numeric: tabular-nums`.

**Color tokens (starting values, verified by a contrast script in Phase 1)**

| Token | Role | Light | Dark |
| --- | --- | --- | --- |
| `bg` | Page background | `oklch(0.985 0.003 80)` | `oklch(0.17 0.006 250)` |
| `surface` | Panels, tables, popovers | `oklch(1 0 0)` | `oklch(0.21 0.006 250)` |
| `surface-sunken` | Sidebar, input fill | `oklch(0.965 0.004 80)` | `oklch(0.15 0.006 250)` |
| `border` | Dividers, outlines | `oklch(0.90 0.005 80)` | `oklch(0.30 0.008 250)` |
| `border-strong` | Input outlines, hover | `oklch(0.82 0.006 80)` | `oklch(0.40 0.010 250)` |
| `text-primary` | Body and headings | `oklch(0.22 0.010 250)` | `oklch(0.96 0.004 250)` |
| `text-secondary` | Labels, meta | `oklch(0.45 0.010 250)` | `oklch(0.75 0.008 250)` |
| `text-muted` | Placeholders, hints | `oklch(0.54 0.010 250)` | `oklch(0.62 0.008 250)` |
| `accent` | Primary action, focus, links | `oklch(0.50 0.10 210)` | `oklch(0.72 0.11 210)` |
| `accent-subtle` | Selected row, active nav | `oklch(0.95 0.025 210)` | `oklch(0.28 0.040 210)` |
| `success` | Paid, delivered | `oklch(0.52 0.12 150)` | `oklch(0.74 0.14 150)` |
| `warning` | Low stock, pending | `oklch(0.55 0.13 70)` | `oklch(0.80 0.13 80)` |
| `danger` | Failed, cancelled, destructive | `oklch(0.53 0.17 27)` | `oklch(0.72 0.15 25)` |
| `info` | Neutral notices | `oklch(0.52 0.11 250)` | `oklch(0.74 0.11 250)` |

Each status color also gets a `-subtle` background at L 0.95 (light) or 0.28 (dark). Status is never shown by color alone: badges always carry a word.

**Merchant brand color to tokens.** The merchant picks one brand color. The theme engine converts it to OKLCH, keeps its hue, clamps chroma, then lowers lightness until white text on it reaches 4.5:1; that becomes `accent`, with hover at L minus 0.05 and `accent-subtle` at L 0.95. Dark mode raises lightness until near-black text passes. A color that cannot pass at any lightness (bright yellow, neon green) stays available as a decorative brand color for banners and borders, while buttons and links use the computed shade. The settings screen previews both themes and shows the contrast result before saving.

**Spacing, layout, shape and motion**

| Area | Decision |
| --- | --- |
| Spacing | 4 px base: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 96. Dashboard controls 32 px tall on desktop, 40 px on touch; table rows 40 px (32 px in compact mode). |
| Breakpoints | 640, 768, 1024, 1280, 1536 (Tailwind defaults). Dashboard sidebar is fixed from 1024 up (240 px, collapsible to 56 px) and a drawer below. |
| Grid | Storefront: 4 columns on mobile, 8 on tablet, 12 on desktop, 1240 px max width; product grid 2, 3 then 4 across. Dashboard forms max 720 px wide, tables full width. |
| Radius | 6 px badges and checkboxes, 8 px buttons and inputs, 12 px dialogs, popovers and product cards. Pills only for status badges. |
| Elevation | Dashboard panels use borders, no shadow. One soft shadow for menus and popovers, one for dialogs and sheets. In dark mode elevation is a lighter surface plus border. |
| Motion | 150 ms for hover and press, 200 ms for menus and popovers, 250 ms for sheets and drawers, all `cubic-bezier(0.23, 1, 0.32, 1)` ease-out; exits about 25% faster. Command menu and keyboard actions open instantly. Only transform and opacity animate. Under `prefers-reduced-motion`, movement becomes a 100 ms fade. |

**Component strategy.** shadcn/ui components are copied into `packages/ui`, restyled against the tokens above and wrapped where the product needs rules, so screens import our components, never raw primitives.

- **Buttons:** primary (accent fill, one per view), secondary (outline), quiet (text only), destructive (danger, always behind a confirm or undo). Loading keeps the label and adds a spinner.
- **Inputs:** label above, helper or error text below, error focused on submit, 16 px text on mobile, correct `inputmode` and `autocomplete`. Money inputs show Rs and store paisa.
- **Select and combobox:** native select on mobile storefront; searchable combobox in the dashboard for categories, customers and products.
- **Dialog and sheet:** dialogs for confirms and short forms; a right-side sheet for order and customer details so the list stays in view.
- **Data table:** TanStack Table with sticky header, sortable columns, saved filter chips, row selection with a bulk-action bar, row actions menu, and a stacked card layout below 768 px.
- **Feedback:** toasts for completed actions (“Order marked as shipped”, with Undo where possible), inline banners for problems that need action, skeletons shaped like the final content.
- **Navigation:** command menu (Ctrl/Cmd K) for pages, recent orders and actions; breadcrumbs on detail pages; searchable sidebar.
- **Empty, error and success states:** each names what happened and offers the next action (“No products yet. Add your first product or import a CSV”).
- **Charts:** line for revenue over time, bars for top products; one accent series, neutrals for comparison, values in tabular figures, no 3D or donut gauges.

**Dashboard layout concepts**

```text
Overview (1280 px)
+----------+-------------------------------------------------+
| Store v  |  Overview                       [Today v] [+ New]|
| Search   |  Revenue      Orders     Avg order   Visitors    |
|----------|  Rs 1,25,400  48         Rs 2,612    1,930       |
| Overview |  +------------------------------------------+    |
| Orders 3 |  | Revenue, last 30 days (line)             |    |
| Products |  +------------------------------------------+    |
| Inventory|  Needs attention        | Recent orders          |
| Customers|  3 unpaid bank transfers| #1042 Sita K. Rs 3,200 |
| Discounts|  5 low-stock variants   | #1041 Ram T.  Rs 1,150 |
| Settings |  2 orders to ship today | Top products           |
+----------+-------------------------------------------------+

Orders table
[Search orders]  [Status: Unfulfilled x] [Payment v] [Date v]
[ ] #   Customer     Date     Payment       Fulfilment  Total
[ ] 1042 Sita K.     17 Dec   Pending (COD) Unfulfilled Rs 3,200  ...
-> row click opens a right sheet: items, timeline, actions

Product editor (two columns)
| Title, description, media grid, variants table | Status   |
| (options: Size, Color; price, SKU, stock)      | Category |
|                                                | SEO      |
[ sticky save bar appears on unsaved changes: Discard | Save ]
```

The “Needs attention” block is the overview’s lead: it lists work with counts and links, because a shop owner opens the dashboard to find what to do next, not to admire charts.

**Storefront layout concepts**

```text
Home (mobile)            Product page (mobile)       Checkout (single page)
+------------------+     +------------------+        Contact: phone, email
| Logo    Search Bag|    | Image carousel   |        Delivery: province,
| Hero: brand image|     | 1/5  ...         |          district, municipality,
|  + one CTA       |     | Title            |          street, landmark
| Categories row   |     | Rs 2,400 Rs 3,000|        Delivery method + cost
| Product grid 2x  |     | Size [S][M][L]   |        Payment: (o) Cash on delivery
| Collections      |     | Color swatches   |                 ( ) Bank transfer
| Footer: returns, |     | Delivery to your |        Order summary (always visible,
|  contact, socials|     |  district: Rs 100|          collapsible on mobile)
+------------------+     | Returns policy   |        [Place order, Rs 2,500]
                         [Sticky: Add to bag]
```

Home sections come from a fixed, ordered list the merchant can reorder, hide and fill (hero, category row, product grid, collection, banner, text), not a free-form page builder. Guest checkout is the default path, with account creation offered after the order is placed.

**Review process.** Each screen is checked before it counts as done: Playwright screenshots at 375, 768, 1280 and 1440 px in light and dark, axe accessibility checks in CI, Lighthouse CI budgets on the storefront home, product and checkout pages, and a side-by-side comparison with the chosen references. Problems found go back into the screen, then it is captured again.

**Approval needed before major UI work**

- [ ] Inter for both products, with Noto Sans Devanagari as the Nepali fallback
- [ ] Petrol blue `oklch(0.50 0.10 210)` as the platform accent, with color otherwise reserved for status
- [ ] Borders instead of shadows in the dashboard; 8 px and 12 px radii
- [ ] “Needs attention” as the lead block of the dashboard overview
- [ ] Fixed, reorderable homepage sections instead of a free-form builder in the MVP
- [ ] Single-page guest checkout with Nepal address fields and phone required
- [ ] The gallery findings and the three mockups under Issue 6 (overview, orders, product page) as the direction for those screens

## 11. Docker deployment architecture

Each customer runs one Docker Compose file on one VPS they own: their domain, their database, their backups, with nothing routed through your hosting account. The hosted multi-tenant mode uses the same file with more api replicas.

**Services**

| Service | Image and command | Network | Notes |
| --- | --- | --- | --- |
| `caddy` | Caddy 2 | edge | The only service with published ports (80, 443). Automatic HTTPS, security headers, body size limit |
| `web` | Node 26, `node .output/server/index.mjs` | edge | Non-root user, read-only root filesystem, no database credentials |
| `api` | Node 26, `node dist/main.js` | edge, internal | Non-root, read-only root filesystem, connects as `app_user` |
| `worker` | Same image as api, `node dist/worker.js` | internal | Jobs, outbox, emails; no published port |
| `migrate` | Same image as api, `node dist/migrate.js` | internal | One-off: `docker compose run --rm migrate`, connects as `app_owner` |
| `postgres` | PostgreSQL 18 | internal | No published port; data on the `pgdata` volume |
| `backup` | Small image with `pg_dump` and restic | internal | Nightly schedule, see Backups |
| `minio` | MinIO, profile `storage` | internal | Optional; customers can point `S3_*` at Cloudflare R2, Backblaze B2 or AWS S3 instead |
| `otel`, `grafana` | Profile `observability` | internal | Optional; off by default so a small shop does not run it |

Two networks keep the database unreachable from outside: `edge` joins Caddy to web and api, and `internal` joins api and worker to PostgreSQL and MinIO. Volumes: `pgdata`, `caddy_data` (certificates), `minio_data`, `backups`.

**Health checks.** The api serves `/api/v1/health/live` (process up) and `/api/v1/health/ready` (database reachable, migrations current). The web container serves `/healthz`, and PostgreSQL uses `pg_isready`. Compose starts api only after `postgres` reports healthy (`depends_on: condition: service_healthy`), and Caddy only after api and web do.

**Configuration and secrets.** All settings come from one `.env` file next to `compose.yml`, readable only by its owner (`chmod 600 .env`). Nothing is baked into an image. Main variables: `ADMIN_HOST`, `STORE_HOST`, `API_HOST` (empty until a mobile app ships), `DEPLOYMENT_MODE` (`single` or `multi`), `DATABASE_URL` (as `app_user`), `MIGRATION_DATABASE_URL` (as `app_owner`), `BETTER_AUTH_SECRET`, `S3_ENDPOINT` / `S3_BUCKET` / `S3_ACCESS_KEY` / `S3_SECRET_KEY`, `SMTP_HOST` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM`, `BACKUP_REPOSITORY` and `BACKUP_PASSWORD`.

**Images.** GitHub Actions builds multi-stage images (Bun installs and builds, a slim Node 26 stage runs), pins base images by digest, generates an SBOM, scans with Trivy, and publishes to GitHub Container Registry with semver tags (`1.4.2`, `1.4`). A release also ships a tarball with `compose.yml`, `Caddyfile`, `.env.example` and the scripts.

**Caddyfile sketch**

```text
{
  on_demand_tls {
    ask http://api:3000/internal/tls/ask
  }
}

(common) {
  encode zstd gzip
  request_body {
    max_size 10MB
  }
  header {
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    X-Content-Type-Options nosniff
    Referrer-Policy strict-origin-when-cross-origin
    -Server
  }
}

# Dashboard: admin.example.com, or app.<platform>.com when hosted
{$ADMIN_HOST} {
  import common
  handle /api/v1/auth/* {
    reverse_proxy api:3000
  }
  handle /api/v1/admin/* {
    reverse_proxy api:3000
  }
  handle /api/v1/health/* {
    reverse_proxy api:3000
  }
  handle /api/* {
    respond 404
  }
  handle {
    reverse_proxy web:3000
  }
}

# Mobile apps, integrations, payment webhooks (only once API_HOST is set)
{$API_HOST} {
  import common
  request_header -Cookie
  handle /api/v1/* {
    reverse_proxy api:3000
  }
  handle {
    respond 404
  }
}

# Every storefront host: the shop host, hosted store subdomains, custom domains
https:// {
  import common
  tls {
    on_demand
  }
  handle /api/v1/store/* {
    reverse_proxy api:3000
  }
  handle /api/* {
    respond 404
  }
  handle {
    reverse_proxy web:3000
  }
}
```

The Content Security Policy is set by the web app, because it needs per-request nonces. Store hosts have no site block of their own: the shop host, hosted store subdomains and merchant custom domains all reach the `https://` block, where Caddy’s on-demand TLS calls `/internal/tls/ask?domain=` on the api before it requests a certificate. The api answers 2xx only for a verified `tenant_domain` row, using one indexed lookup and no outbound calls because Caddy waits on it during the handshake, so nobody can make the server request certificates for names we do not serve. In single mode the seed writes `STORE_HOST` into `tenant_domain`. The `/internal` path is never forwarded from outside, and the api host strips the `Cookie` header so it serves bearer tokens and API keys only (Issue 3).

**Backups and restore**

- Nightly `pg_dump -Fc` to the `backups` volume, then an encrypted restic copy to off-site S3-compatible storage. Retention: 14 daily and 8 weekly snapshots.
- The object storage bucket is synced to the same off-site repository, so product images come back with the data.
- `scripts/restore.sh <snapshot>` stops api and worker, restores into a fresh database, runs `migrate`, and starts the services again.
- A restore drill runs monthly on a scratch VPS, and its result goes into `docs/operations/restore-log.md`. A backup counts as working only after a restore from it has succeeded.

**Upgrades.** Change the image tag in `.env`, run `docker compose pull`, run `docker compose run --rm migrate`, then `docker compose up -d`. Migrations follow expand-then-contract: a release only adds columns and tables, and removal waits for the next release, so the old api keeps working while the new one starts. Rolling back means returning to the previous tag, which is safe only because migrations in a release are additive.

**Customer install, step by step**

1. Provision a VPS with Ubuntu LTS: 2 vCPU, 4 GB RAM and 40 GB SSD for a single store. For shoppers in Nepal, a Singapore or Mumbai region keeps latency low.
2. Install Docker: `curl -fsSL https://get.docker.com | sh`.
3. Download and unpack the release: `curl -fsSL -o platform.tar.gz <release URL>` then `tar xzf platform.tar.gz && cd platform`.
4. Configure: `cp .env.example .env`, fill in the values, then `chmod 600 .env`.
5. Point the domains: DNS A records for the shop host and the admin host (for example `shop.example.com` and `admin.example.com`) to the VPS address, matching `STORE_HOST` and `ADMIN_HOST` in `.env`.
6. Start: `docker compose up -d`.
7. Migrate: `docker compose run --rm migrate`.
8. Create the first administrator: `docker compose run --rm api node dist/cli.js create-admin`.
9. Verify: `curl https://<admin host>/api/v1/health/ready` returns 200, then sign in to the dashboard on the admin host.

**Hosted multi-tenant mode** runs the same Compose file with `DEPLOYMENT_MODE=multi`: the dashboard on `app.<platform>.com`, the API for apps and integrations on `api.<platform>.com`, and stores on `<platform>shops.com` subdomains or their own domains (Issue 3). When load requires it, api replicas are added behind Caddy and PostgreSQL can move to a managed service; neither change touches application code.

## 12. Phased implementation roadmap

A sellable single-store MVP takes about 29 weeks for one full-time developer: 118 estimated developer-days plus a 25 percent buffer. Payment gateways, deeper customization, hosted multi-store mode, the mobile app and new industries come after launch. The task-by-task estimates are under Issue 7 near the top; revise them at each gate.

*Diagram: A sellable single-store product in about 29 weeks, buffer included (implementation roadmap · 6 phases, 5 gates)*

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

## 13. Decisions needed before Phase 1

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

## Sources checked (17 December 2026)

- [TanStack Start 1.0 announcement](https://tanstack.com/blog/tanstack-start-1-0)
- [TanStack Start hosting guide](https://tanstack.com/start/latest/docs/framework/react/guide/hosting)
- [@nestjs/core 12.2.0 release](https://newreleases.io/project/npm/@nestjs/core/release/12.2.0)
- [NestJS 12 roadmap and ESM move (InfoQ)](https://infoq.com/news/2026/04/nestjs-12-roadmap-esm)
- [Node.js release schedule](https://nodejs.org/en/blog/announcements/evolving-the-nodejs-release-schedule)
- [Better Auth NestJS integration](https://better-auth.com/docs/integrations/nestjs.md)
- [Better Auth security reference](https://better-auth.com/docs/reference/security.md)
- [Better Auth organization plugin](https://better-auth.com/docs/plugins/organization.md)
- [Better Auth Expo integration](https://better-auth.com/docs/integrations/expo.md)
- [Drizzle latest releases](https://orm.drizzle.team/docs/latest-releases)
- [Drizzle row-level security](https://orm.drizzle.team/docs/rls)
- [Turborepo 2.6 release](https://turborepo.dev/blog/turbo-2-6)
- [PostgreSQL 19 release (Phoronix)](https://phoronix.com/news/PostgreSQL-19-Released)

Design references used in section 10 are cited there.
