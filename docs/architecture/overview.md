# Architecture overview

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### Summary and pushbacks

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

### 1. Architecture proposal

One NestJS API owns every business rule and every database write; the web app, a future Expo app and third-party integrations are all clients of `/api/v1`. Everything runs in four containers per deployment: Caddy, web, api and PostgreSQL, plus a worker process that reuses the api image.

*Diagram: Every client goes through one API; only the API touches the database (system architecture · 4 clients, 1 API, 4 backing services)*

```mermaid
flowchart TB
  subgraph clients["4 clients"]
    storefront["Storefront<br/>shoppers in a browser"]
    dashboard["Dashboard<br/>staff in a browser"]
    mobile["Expo mobile app<br/>after launch"]
    integrations["Third-party integrations"]
  end
  caddy["Caddy 2<br/>only public entry point, HTTPS"]
  web["Web: TanStack Start on Node 26<br/>renders pages, no business rules, no database"]
  api["API: NestJS 12, REST /api/v1<br/>every business rule and every database write"]
  subgraph backing["4 backing services"]
    worker["Worker<br/>same api image, background jobs"]
    db[("PostgreSQL 18<br/>all data, RLS policies, job queue")]
    storage["File storage: server disk (media volume)<br/>product images, invoices, exports"]
    smtp["SMTP mail"]
  end
  storefront -->|"store host"| caddy
  dashboard -->|"dashboard host"| caddy
  mobile -->|"api host, tokens only"| caddy
  integrations -->|"api host, API keys"| caddy
  caddy -->|"pages"| web
  caddy -->|"/api/v1/*"| api
  web -->|"SSR fetches, cookie forwarded"| api
  api --> db
  api --> storage
  worker --> db
  worker --> storage
  worker -->|"emails"| smtp
```

Caddy is the only public entry point; the web app renders pages but reads and writes data only through the API, and the worker shares the API’s code and database.

**Runtime pieces**

| Piece | Technology | Responsibility |
| --- | --- | --- |
| Reverse proxy | Caddy 2 | HTTPS (automatic certificates; on-demand TLS for store hosts and custom domains). One site block per host kind (dashboard, store, api): each forwards only its own `/api/v1/*` paths to api and the rest to web, and the api host strips cookies. Security headers, request size limits |
| Web | TanStack Start 1.x on Node 26 | Storefront (SSR for SEO) and dashboard (client-heavy routes). Calls the API; holds no business rules and no database connection |
| API | NestJS 12 on Node 26, Express adapter | REST `/api/v1`, OpenAPI document, auth, tenancy, validation, all business modules |
| Worker | Same api image, different entry point | Background jobs: emails, low-stock alerts, invoice PDFs, webhook retries, cleanup |
| Database | PostgreSQL 18 | All data, RLS policies, the job queue |
| File storage | The server's disk (`media` volume, `STORAGE_DRIVER=disk`); an external S3-compatible service is a later option | Product images, invoices, exports |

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

