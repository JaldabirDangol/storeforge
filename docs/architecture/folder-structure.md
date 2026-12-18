# Monorepo folder structure

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 2. Monorepo folder structure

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

