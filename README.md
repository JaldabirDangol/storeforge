# storeforge

A modular business platform, e-commerce first. One codebase serves two ways of running it:

- **Single store** (`DEPLOYMENT_MODE=single`): one business installs it on its own server, with its own domain, database and backups.
- **Hosted, many stores** (`DEPLOYMENT_MODE=multi`, later): the same code and schema, with the store resolved from the host name and isolated by PostgreSQL row-level security.

One NestJS API (`/api/v1`) owns every business rule and every database write. The web app (storefront and dashboard), the future mobile app and integrations are all clients of that API.

## Repository layout

```text
storeforge/
├── apps/
│   ├── api/                  NestJS 12 API: REST /api/v1, OpenAPI, auth, tenancy; also the job worker (dist/worker.js)
│   └── web/                  TanStack Start: storefront (SSR) and dashboard; talks to the API only
├── packages/
│   ├── db/                   Drizzle schema, migrations, database roles SQL, RLS policies and audit
│   ├── contracts/            Zod request and response schemas shared by api, web and mobile
│   ├── api-client/           Typed fetch client generated from the API's OpenAPI document
│   ├── ui/                   Design tokens and shared React components
│   └── config/               Shared tsconfig and ESLint presets
├── infrastructure/
│   ├── docker/               Dockerfile.api (api, worker, migrate) and Dockerfile.web
│   ├── compose/              compose.yml (production, one business per server), compose.dev.yml (local PostgreSQL, Mailpit, S3 storage, Caddy)
│   ├── caddy/                Caddyfile (production) and Caddyfile.dev (local), sharing snippets/routes.caddy
│   └── scripts/              backup.sh, restore.sh, create-admin.sh, check-compose-credentials.sh
├── docs/                     Every plan: architecture, features, security, design, operations, decisions
└── .github/workflows/        CI (format, build, typecheck, lint, test, migrations, audit, Docker builds), staging deploy
```

`apps/mobile` (Expo) arrives in Phase 4, after launch.

## Prerequisites

- [Bun](https://bun.sh) 1.4.4 (installs packages and runs scripts)
- Node.js 26 (every Docker image runs on Node 26; `.nvmrc` says 26)
- Docker with Compose v2 (the local services and the production stack)

## Quick start (local development)

```sh
bun install                 # install every workspace
bun run dev:services        # PostgreSQL 18, Mailpit, S3 storage and Caddy (infrastructure/compose/compose.dev.yml)
```

On its first start the dev database runs `packages/db/sql/000_roles.sql`, which creates the six database roles with dev passwords (listed at the top of `compose.dev.yml`). Then apply the migrations as `app_migrate`:

```sh
bunx turbo run build --filter=@storeforge/db
MIGRATION_DATABASE_URL=postgres://app_migrate:app_migrate_dev@127.0.0.1:5432/storeforge \
  bun run --filter @storeforge/db db:migrate
```

Create a `.env` at the repository root for development (the api, the seed and Bun read it; git ignores it):

```sh
NODE_ENV=development
DEPLOYMENT_MODE=single
DATABASE_URL=postgres://app_user:app_user_dev@127.0.0.1:5432/storeforge
# The worker's own login; `bun run dev` starts the worker only when it is set. Mail goes to Mailpit.
WORKER_DATABASE_URL=postgres://app_worker:app_worker_dev@127.0.0.1:5432/storeforge
ADMIN_HOST=app.localhost
STORE_HOST=shop.localhost
# Signs staff sessions. Paste the output of: openssl rand -base64 32
BETTER_AUTH_SECRET=
TEST_DATABASE_ADMIN_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres
```

The api refuses to start while `BETTER_AUTH_SECRET` is empty or shorter than 32 characters. Then load the sample store (development only; it refuses `NODE_ENV=production`):

```sh
bun run db:seed
```

It creates the sample business "Himal Sample Store" with its settings, `shop.localhost` as its store host, and the owner account `owner@example.com`, and prints a one-time link (valid 1 hour) where you set that owner's password. Running it again creates nothing new and prints a fresh link. Then start everything:

```sh
bun run dev
```

Then open https://app.localhost (dashboard) and https://shop.localhost (storefront). Caddy serves them with certificates from its local CA; trust its root once (the command is at the `caddy` service in `compose.dev.yml`). Email in development goes to Mailpit at http://127.0.0.1:8025; files go to the local S3 storage (RustFS) at http://127.0.0.1:9000, bucket `storeforge-media`. If port 5432 (or another one) is taken, set `POSTGRES_PORT` and friends; see the top of `compose.dev.yml`.

## Common commands

| Command                                                             | What it does                                             |
| ------------------------------------------------------------------- | -------------------------------------------------------- |
| `bun run build`                                                     | Build every workspace (Turborepo)                        |
| `bun run typecheck`                                                 | TypeScript checks                                        |
| `bun run lint`                                                      | ESLint                                                   |
| `bun run test`                                                      | Vitest in every workspace (database tests need Postgres) |
| `bun run format` / `bun run format:check`                           | Prettier write / check                                   |
| `bunx turbo run build typecheck lint test --filter=@storeforge/api` | Everything for one workspace                             |
| `bun run dev:services`                                              | Start every dev service (database, mail, storage, Caddy) |
| `bun run db:up` / `bun run db:down`                                 | Start the dev database only / stop everything (data kept) |
| `bun run db:seed`                                                   | Load the sample store and its owner (development only)   |
| `docker compose -f infrastructure/compose/compose.dev.yml down -v`  | Wipe the dev database (the role setup runs again)        |
| `infrastructure/scripts/check-compose-credentials.sh`               | Check each secret reaches only its own container         |

## Running in production

One business per server: Caddy, web, api, worker and PostgreSQL 18 in Docker Compose.

```sh
cp .env.example infrastructure/compose/.env    # fill in every value, then:
chmod 600 infrastructure/compose/.env
cd infrastructure/compose
docker compose up -d
docker compose run --rm migrate
```

Point DNS for `ADMIN_HOST` and `STORE_HOST` at the server first; Caddy gets the certificates. Backups run nightly from cron with `infrastructure/scripts/backup.sh`; `restore.sh` restores from a snapshot. The full install, upgrade and restore steps are in `docs/`.

## Where the plans live

Everything that was planned (architecture, features, security, design system, roadmap, operations and decisions) is in [`docs/`](docs/). Read it before changing how a module, the database or the deployment works.

## Security rules in short

- **The API is the only database client.** The web app and the mobile app never connect to PostgreSQL; only `apps/api` imports `packages/db`.
- **Row-level security with FORCE** on every tenant table, owned by `app_owner`, which nobody logs in as. The api (`app_user`) and the worker (`app_worker`) have no `BYPASSRLS`; each container gets only its own database credential.
- **Tenant settings are transaction-local only:** `set_config('app.tenant_id', $1, true)` inside the request's transaction. Session-level `SET` or `set_config(..., false)` is banned.
- **`__Host-` cookies** for every session (forces `Secure`, `Path=/`, no `Domain`). Each audience has its own host (dashboard, store, api), every browser call is same-origin, there is no CORS, and the api host strips cookies.
- Nothing secret goes into an image or into git. Settings come from `.env` (`chmod 600`).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
