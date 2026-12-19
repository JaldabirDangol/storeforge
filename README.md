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
│   └── scripts/              backup.sh, restore.sh, restore-drill.sh, create-admin.sh, check-compose-credentials.sh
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
nvm use                 # Node 26
bun install
bun run local
```

`bun run local` does everything, and is safe to run every time:

1. creates the root `.env` if it is missing (database URLs for the dev PostgreSQL container, a random `BETTER_AUTH_SECRET`), or adds only the keys it lacks; it never changes an existing value;
2. starts PostgreSQL 18, Mailpit and S3 storage (RustFS) from `infrastructure/compose/compose.dev.yml`, and Caddy for HTTPS (on 443; when other software holds port 80 or 443 it uses a free port, 8443 if possible, and adds `PUBLIC_HTTPS_PORT` to `.env`); another taken port (5432 for example) moves to a free one;
3. applies pending migrations, then seeds the sample store "Himal Sample Store" with the owner `owner@example.com` (it prints a one-time link to set that password); both do nothing when already up to date;
4. starts the api (port 3000), the worker and the web app (port 3001).

Then open:

| | With Caddy on 443 | With Caddy on port 8443 (80 or 443 taken) | Without Caddy |
| --- | --- | --- | --- |
| Storefront | https://shop.localhost | https://shop.localhost:8443 | http://shop.localhost:3001 |
| Dashboard | https://app.localhost/admin | https://app.localhost:8443/admin | http://app.localhost:3001/admin/sign-in (pages only: signing in needs HTTPS) |
| Mail | Mailpit, URL printed at start | same | same |

The script prints the exact URLs. Sign-in, the invitation and password-reset links in Mailpit, and the set-password link from the seed all carry the port. The port is `PUBLIC_HTTPS_PORT` in `.env` (see [workflow.md](docs/development/workflow.md#https-on-another-port)).

The first time with Caddy, trust its local CA once (the command is at the `caddy` service in `compose.dev.yml`). `bun run local:reset` deletes the dev database, mail and files (it asks first) and sets everything up again.

To run the steps by hand instead: `bun run dev:services`, `bun run db:migrate`, `bun run db:seed`, `bun run dev`, with the `.env` keys listed in `scripts/local.mjs`.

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
# from a release package (storeforge-<version>/scripts) or a checkout (add --build):
cd infrastructure/scripts
./install.sh
```

`install.sh` writes `compose/.env` with generated passwords, checks DNS for `ADMIN_HOST` and `STORE_HOST`, starts the stack, runs the migrations and creates the first owner, who gets a one-time link to set a password. Caddy gets the HTTPS certificates. Backups run nightly from cron with `infrastructure/scripts/backup.sh`; `restore.sh` restores the database and uploaded files from a snapshot, and `restore-drill.sh` proves the whole path on one machine. The full guide is [docs/deployment/self-hosting.md](docs/deployment/self-hosting.md).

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
