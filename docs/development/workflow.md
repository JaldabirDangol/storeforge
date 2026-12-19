# Development workflow

This page explains how code moves from a developer's machine to the `main` branch and into a release: the local development setup (Bun, a Docker Compose dev environment, Turborepo tasks), the branching and pull request flow, the GitHub Actions CI pipeline, the code quality checklist every pull request must meet, the rule for explaining significant dependencies, and the report written at the end of every phase. It is written for one developer who reviews AI-drafted code, so every step is meant to be checkable by one person.

> Status: built in Phase 1b (roadmap tasks 6, 7 and 15, see [../roadmap/roadmap.md](../roadmap/roadmap.md)): the monorepo, `turbo.json`, the dev Compose stack, `.github/workflows/ci.yml`, the pull request template and the staging deploy workflow exist. `db:seed` was added afterwards with the storefront endpoint. Items still marked "planned" below (`test:integration`, `test:e2e`, the bundle budgets, the release workflow) do not exist yet. The staging deploy has not run: it needs a server and the GitHub settings in [../deployment/staging.md](../deployment/staging.md).

## Local development setup

### What you need installed

| Tool | Why | Version |
| --- | --- | --- |
| Bun | Installs packages, manages workspaces, runs scripts | Pinned at Phase 1 setup (`packageManager` field in the root `package.json`) |
| Node.js | Production runtime; run the API and tests on it so local behaviour matches production | 26 (current LTS) |
| Docker with Compose v2 | Runs PostgreSQL, the mail catcher, file storage and Caddy locally | Any current release |
| Git | Source control | Any current release |

Exact versions of everything else are in [dependencies.md](dependencies.md).

Bun installs and runs scripts in development; every Docker image runs on Node 26 (approved in the [folder structure](../architecture/folder-structure.md)). The Phase 0 proofs of concept ran on Node, not on the Bun runtime, so the API and its test suites should run on Node 26 locally and in CI. Whether Vite's dev server for the web app runs under Bun or Node is settled at Phase 1 setup and written here.

### First run

```sh
git clone https://github.com/JaldabirDangol/storeforge.git
cd storeforge
bun install                       # uses the committed bun.lock
# create .env with local-only values (see README.md); never commit .env
bun run dev:services              # starts the dev Compose stack (below)
MIGRATION_DATABASE_URL=postgres://app_migrate:app_migrate_dev@127.0.0.1:5432/storeforge \
  bun run db:migrate              # applies migrations as the migration role
bun run db:seed                   # sample store on shop.localhost and its owner (prints a set-password link)
bun run dev                       # turbo runs the dev tasks in watch mode
```

`db:seed` loads the sample business "Himal Sample Store": its `tenant_settings` (name and public contact details), `STORE_HOST` (`shop.localhost`) as its verified store host in `tenant_domain`, and one owner account, `owner@example.com`. The business and owner are made by the same first-owner setup as `create-admin`, so the owner is a real staff account; the command prints a one-time link (valid 1 hour) where you set its password. It is idempotent: a second run creates nothing new, re-applies the sample settings and prints a fresh link. It refuses to run with `NODE_ENV=production`, and refuses a single-store database that already has a different business. Sample data only: `example.com` addresses and a phone number of zeros. More staff accounts and products come with the modules that own them (Phase 2). The entry point is `apps/api/src/seed.ts` (the owner must go through Better Auth, which lives in the api); the sample data and the settings writer are in `packages/db/src/seed.ts`. `bun run dev` starts `apps/web` (Vite on port 3001) and `apps/api` (port 3000). The api's watch task (`apps/api/scripts/dev.mjs`) builds once, then runs `tsc --watch` and `node --watch`, which restarts the server on every rebuild; it reads the repository root `.env` if one exists. It runs on Node, so use Node 26 (`nvm use`). Packages under `packages/` are built once when `dev` starts; rebuild one (`bunx turbo run build --filter=@storeforge/ui`) to pick up its changes.

Then open `https://app.localhost` (dashboard) and `https://shop.localhost` (storefront), or with the port `bun run local` printed if 80 or 443 is taken (`https://app.localhost:8443`, see [HTTPS on another port](#https-on-another-port)). Trust Caddy's local certificate authority once: copy its root certificate out of the container (the command is next to the `caddy` service in `compose.dev.yml`) and import it into the browser or the OS trust store.

### The dev Compose stack

The dev stack lives in `infrastructure/compose/compose.dev.yml`. It runs the backing services in containers, while the api, worker and web run on the host in watch mode for fast reloads.

| Service | Purpose in development |
| --- | --- |
| `postgres` | PostgreSQL 18 with the same six roles as production (`app_owner`, `app_migrate`, `app_user`, `app_worker`, `app_xtenant`, `app_backup`). The api connects as `app_user`, never as a superuser, so RLS behaves as it will in production. Host port `POSTGRES_PORT`, default 5432. |
| `mailpit` | Mail catcher: [Mailpit](https://mailpit.axllent.org) (settled at Phase 1b), SMTP on 127.0.0.1:1025, inbox at http://127.0.0.1:8025. Staff verification emails, invitations and shopper sign-in codes land here, never in a real inbox. |
| `storage` (and `storage-init`) | Local S3-compatible storage for product images and invoices: RustFS (settled at Phase 1b, because MinIO no longer publishes container images), S3 API on http://127.0.0.1:9000 (path-style, access key `storeforge`), console on http://127.0.0.1:9001/rustfs/console/. `storage-init` creates the `storeforge-media` bucket and exits. |
| `caddy` | Serves `app.localhost`, `shop.localhost` and `api.localhost` with `infrastructure/caddy/Caddyfile.dev`, which imports the same route snippets as the production Caddyfile (`infrastructure/caddy/snippets/routes.caddy`) and forwards to the api (localhost:3000) and web (localhost:3001) on the host (Vite may listen on `::1` only, so the upstreams are `localhost`, not `127.0.0.1`). Caddy issues certificates from its own local authority for `.localhost` names, so `__Host-` cookies, which need HTTPS, behave as in production. It uses host networking and binds 127.0.0.1 and ::1 on port 443, or on `CADDY_HTTPS_PORT` when set (on Docker Desktop, turn on host networking). |

Every published port binds to 127.0.0.1 and can be moved when it is taken (`POSTGRES_PORT`, `MAILPIT_SMTP_PORT`, `MAILPIT_UI_PORT`, `STORAGE_PORT`, `STORAGE_CONSOLE_PORT`, set in the shell; see the top of `compose.dev.yml`). The api's Origin check compares against `https://$ADMIN_HOST`, so Caddy's HTTPS port and the api's `PUBLIC_HTTPS_PORT` must agree (next section). `bun run db:up` starts PostgreSQL alone.

#### HTTPS on another port

On a machine where ports 80 and 443 belong to other software, `bun run local` picks a free HTTPS port (8443 if free, else the next free one from 18443), starts Caddy on it and adds `PUBLIC_HTTPS_PORT=8443` to `.env` if the key is missing (an existing value is never changed, and it is reused on every re-run). It prints `https://app.localhost:8443/admin` and `https://shop.localhost:8443`. Then:

- sign-in works: the `__Host-` cookie needs `Secure`, `Path=/` and no `Domain`, not port 443, and cookies ignore ports anyway;
- the api trusts exactly `https://app.localhost:8443` (Better Auth `baseURL` and `trustedOrigins`, the Origin guard); `https://app.localhost`, another port or `http` are refused;
- every link the api emails or prints carries the port: the invitation, password-reset and verification links in Mailpit, and the seed's set-password link;
- host checks (dashboard host, store host) still compare the host name without the port.

By hand: set `PUBLIC_HTTPS_PORT=8443` in `.env` and start Caddy with `CADDY_HTTPS_PORT=8443 CADDY_AUTO_HTTPS=disable_redirects bun run dev:services` (the last variable stops Caddy opening port 80 for redirects). Both numbers must match. `PUBLIC_HTTPS_PORT` is development-only: the api refuses to start with it when `NODE_ENV=production`, and refuses 443, an out-of-range value, or a port also written in `ADMIN_HOST` or `STORE_HOST`. Unset (the default), nothing changes.

Why this matters: the staff session cookie (`__Host-staff_session`) and the shopper cookies (`__Host-store_session`, `__Host-store_cart`) only work over HTTPS on the right host. Running the dashboard on `http://localhost:3000` would hide cookie and Origin-check bugs until staging. See [../security/authentication.md](../security/authentication.md) and [../architecture/multi-tenancy.md](../architecture/multi-tenancy.md).

Local rules:

- `.env` holds local credentials only. Each role has its own database URL, as in production; do not give the api the migration or backup credential "to make it work".
- Never connect the app to the database as `postgres` or as a role with `BYPASSRLS`. If a query returns no rows in development, check the tenant context before anything else.
- The seed creates sample data only. Never load a copy of a real shop's database onto a laptop.

### Turborepo tasks

Tasks run from the repo root through `bun run <task>`. Most call `turbo run <task>`, which caches results so unchanged packages are skipped; `dev:services`, `db:*` and `openapi` are plain root scripts.

| Task | What it does | Runs in CI |
| --- | --- | --- |
| `dev` | Watch mode: `apps/web` (Vite), the api and the worker (`apps/api/scripts/dev.mjs`, on Node). The worker starts only when `WORKER_DATABASE_URL` (the `app_worker` login) is in the root `.env`; it sends mail to Mailpit | No |
| `dev:services` | `docker compose -f infrastructure/compose/compose.dev.yml up -d` | No |
| `lint` | ESLint with the shared preset, the module-boundaries rule and the ban on session-level `set_config(..., false)` and `SET`. Prettier runs separately as `format:check` | Yes |
| `format` / `format:check` | Prettier write / check | `format:check`: yes |
| `typecheck` | `tsc --noEmit` in every package | Yes |
| `test` | Unit tests in every package, and for now also the integration suites (API, RLS, roles and audit) against a real PostgreSQL at `TEST_DATABASE_ADMIN_URL` | Yes |
| `test:integration` | Planned: split the API integration, auth, shopper-auth, RLS and security suites out of `test` once they are slow enough to matter | Not yet |
| `test:e2e` | Planned: Playwright journeys in `tests/e2e` | Yes, once journeys exist |
| `build` | Builds every package and app (`vite build` for web, Nest build for api) | Yes |
| `db:up` / `db:down` | Start the dev PostgreSQL only / stop the dev stack (data kept) | No |
| `db:generate` | `drizzle-kit generate` from the schema in `packages/db` | No (CI runs it and fails if it writes a migration) |
| `db:migrate` | Builds `packages/db`, then applies migrations as the migration role (`MIGRATION_DATABASE_URL`) | Yes, on an empty database, twice |
| `db:seed` | Builds the api, then loads the sample store and its owner (`apps/api` `db:seed`, reads the root `.env`). Development only | Not yet; the api tests call the same `runSeed` (`apps/api/test/store/seed.test.ts`) |
| `openapi` | Writes `apps/api/openapi.json` from the Zod contracts and regenerates `packages/api-client` from it | Yes (the api test fails when `openapi.json` is stale; CI fails when the client is) |

## Branching and pull requests

The flow is trunk-based and kept small on purpose, because one developer does all the review.

- **`main` is always releasable.** It is protected: no direct pushes, no force pushes, a pull request with a green CI run is required to merge.
- **Short-lived branches.** One branch per change, named by type: `feat/…`, `fix/…`, `chore/…`, `docs/…`, `security/…`. Aim to merge within a few days; split anything larger.
- **Commit messages** follow Conventional Commits (`feat(catalog): add variant options`), which makes release notes easier to write. Recommended, not enforced by CI at first.
- **Every pull request** uses the template in `.github/pull_request_template.md`, which contains the [code quality checklist](#code-quality-checklist) below, plus:
  - what changed and why, in a few sentences;
  - migrations included, and whether any is not additive (see the migration rules in [../deployment/upgrades.md](../deployment/upgrades.md));
  - new or changed `.env` variables;
  - a dependency explanation for each new significant dependency;
  - the tests run and their result.
- **Review of AI-drafted code.** Code drafted by an AI agent is read line by line before merging, like any other contributor's code. The roadmap budgets time for this (Issue 7 in the [Phase 0 proposal](../_source/phase0-architecture-proposal.md)). Security-sensitive areas (auth, tenancy, RLS policies, checkout, payments, uploads) get a second, slower pass against [../security/controls-checklist.md](../security/controls-checklist.md).
- **Merge** with squash, so `main` reads as one commit per change.
- **Releases** are tags on `main` (`v1.4.2`), which trigger `.github/workflows/release.yml`. Versioning, release notes and rollback are described in [../deployment/upgrades.md](../deployment/upgrades.md). Install and backup procedures are in [../deployment/self-hosting.md](../deployment/self-hosting.md) and [../deployment/backup-and-restore.md](../deployment/backup-and-restore.md).

## CI pipeline (GitHub Actions)

`.github/workflows/ci.yml` runs on every pull request and on every push to `main`. A pull request cannot merge unless every required job passes. The table is the design; "Built as" says where each part lives in `ci.yml` today, which runs three jobs: **checks** (install, format, build, typecheck, lint, test, migrations, generated-file and compose checks), **audit** and **docker** (both images built, not pushed).

| Job | Steps | Required from |
| --- | --- | --- |
| install | `bun install --frozen-lockfile`; restore the Turborepo cache | Phase 1b |
| lint | `turbo run lint`: ESLint, Prettier check, module boundaries (no cycles, no imports into another module's internals, only `apps/api` imports `packages/db`), ban on session-level `set_config` and `SET` | Phase 1b |
| typecheck | `turbo run typecheck` across all packages | Phase 1b |
| test | Unit tests. Then, with a PostgreSQL 18 service container and on Node 26: apply every migration to an empty database; check that `drizzle-kit generate` leaves no pending changes; run the RLS audit query (fails on a role with `BYPASSRLS` outside the allowed list, a tenant table without ENABLE, FORCE, `app_owner` ownership or a permissive policy, a view without `security_invoker`, an unsafe `SECURITY DEFINER` function, or a runtime role that owns or can create objects); run the cross-tenant RLS suite, the staff auth suite (the 24 Phase 0 cases), the shopper auth suite (the 23 Phase 0 checks, once ported) and the API security tests | Phase 1b (shopper suite from Phase 2) |
| build | `turbo run build`; generate the OpenAPI file and fail on an unannounced breaking diff against the committed one; bundle-size check (dashboard route initial JS under 200 KB compressed, storefront first-load JS under 150 KB) | Phase 1b (bundle budgets once the shells exist) |
| audit | OSV-Scanner on `bun.lock` (fails on known high or critical vulnerabilities without a recorded exception); secret scanning with gitleaks or GitHub secret scanning; a check that reads `docker compose config` and fails if the worker or backup database credential appears in the api service; Dependabot opens update pull requests separately | Phase 1b |
| e2e and quality budgets | Playwright journeys, axe accessibility checks, Lighthouse CI budgets from `lighthouserc` (Performance 90+, Accessibility 95+, Best Practices 95+, SEO 95+ on storefront pages) | Once storefront and dashboard pages exist (Phase 2); full journeys in Phase 3 |
| staging deploy | Deploy `main` to the staging VPS | Phase 1b gate (roadmap task 15) |

Built as (Phase 1b):

- **install, lint, typecheck, test, build** run in the `checks` job: `bun install --frozen-lockfile`, `format:check`, then `turbo run build typecheck lint test` on Node 26 with a PostgreSQL 18 service container. The test task includes the RLS, roles, audit and API suites. The Turborepo cache is not restored between runs yet.
- **Migrations**: the `checks` job creates an empty database, applies the roles and every migration with the real CLI (`db:migrate`) twice (the second run must be a no-op), then runs the RLS audit (`db:audit`, the six queries in `packages/db/sql/audit.sql`). Then `drizzle-kit generate` must write nothing.
- **OpenAPI**: the api's test suite fails when `apps/api/openapi.json` differs from the routes (any diff, not only breaking ones; there is no breaking-change classifier yet), and the `checks` job fails when `packages/api-client/src/schema.d.ts` is stale. Bundle budgets are not built yet.
- **Compose and Caddy**: both Compose files render with `docker compose config`, `check-compose-credentials.sh` checks the credential separation and that only Caddy publishes ports, both Caddyfiles pass `caddy validate`, and shellcheck checks the scripts.
- **audit** job: OSV-Scanner 2.8.0 on `bun.lock` fails on any advisory rated high or critical (CVSS 7.0 or more) or unrated (for example a malicious-package entry) that has no exception in `osv-scanner.toml`; lower ones are printed. gitleaks 8.30.1 scans the full git history (`.gitleaks.toml` skips only the lockfile and generated API files). Both run as containers pinned by digest. Dependabot is not configured yet.
- **staging deploy**: `.github/workflows/deploy-staging.yml` runs after a green CI run on `main` (or by hand on `main`); see [../deployment/staging.md](../deployment/staging.md). It has not run yet.

Notes:

- **Recorded exceptions** live in `osv-scanner.toml`. `drizzle-kit` 0.31.11 brings `esbuild` 0.18.20 (through `@esbuild-kit/core-utils`), which has the moderate dev-server advisory GHSA-67mh-4wv8-2f99; `npm audit` counts it four times, once per dependency path. It runs only on developer machines and in CI and never starts esbuild's server, never in an image, so it is recorded with that reason and a review date (2027-03-31). Every exception names the package, the advisory, why it is acceptable and a date to look at it again; after that date it counts again.
- **The release workflow** (`release.yml`) is separate: it builds multi-stage images (Bun builds, a slim Node 26 stage runs), pins base images by digest, generates an SBOM, scans with Trivy and publishes to GitHub Container Registry. See [../deployment/upgrades.md](../deployment/upgrades.md).
- **Performance runs** (k6 load tests) run before releases, not on every pull request. Results are written to `docs/performance/YYYY-MM-DD.md`; see [../performance/strategy.md](../performance/strategy.md).

## Code quality checklist

Every pull request is checked against this list before it merges. It collects the code quality rules from §17 of [the master specification](../specs/01-master-specification.md) and the approved Phase 0 design.

Every rule in §17 has at least one item below; the [§17 cross-check](#master-specification-17-cross-check) after the list maps each rule, word for word, to the item that covers it.

**Correctness and types**

- [ ] TypeScript strict mode passes; no `any` without a comment explaining why; no `@ts-ignore` without a linked reason.
- [ ] Lint and typecheck pass locally and in CI, with no rules switched off inline without a reason.
- [ ] Inputs and outputs are validated with the Zod schemas in `packages/contracts`; unknown fields are rejected.
- [ ] Money is stored and computed as integers in minor units (paisa for NPR) with a currency code; no floating point in pricing.
- [ ] Errors use the problem-details shape with a `requestId`; no stack traces or SQL leave the server.
- [ ] API responses are consistent: success bodies follow the shared response shapes in `packages/contracts` (single resource, list with cursor pagination), and every error uses the problem-details shape. No endpoint invents its own envelope.
- [ ] No error is swallowed silently: every `catch` either handles the error, rethrows it, or logs it with the `requestId` and returns a problem-details error. No empty `catch` blocks, no `.catch(() => {})`, no ignored promise results.
- [ ] Writes that change more than one row or table as one unit (order creation, stock reservation, payment status changes, invitation acceptance) run in one database transaction; nothing that must succeed together is split across transactions.

**Structure and boundaries**

- [ ] Business rules live in the API only. The web app holds none and never touches the database; TanStack Start server functions only fetch from the API.
- [ ] A module is used only through its public `*.service.ts` facade; no imports into another module's internals; no new dependency cycle.
- [ ] Side effects between modules go through outbox events, not direct calls (checkout is the only orchestrator).
- [ ] Functions stay focused on one job, and files stay small enough to review. No giant components (split a React component once it mixes data fetching, layout and several sub-features) and no giant service classes (split a NestJS service once it handles more than one area of a module).
- [ ] No duplicated business logic: a rule (price, tax, stock, permission) exists in one place in the API and is called from there, never copied.
- [ ] No unnecessary abstractions: no interface, base class, factory or wrapper added "for later" without a second real use today.
- [ ] Each module stays independently understandable: its README or top-of-file comment says what it owns, its public facade is the only entry point, and it can be read without reading other modules' internals.
- [ ] Names follow the conventions: plural kebab-case routes, camelCase JSON, snake_case database columns.

**Security and tenancy**

- [ ] Every tenant query runs inside the tenant-scoped transaction; no session-level `set_config(..., false)` or `SET`.
- [ ] New tenant tables have `tenant_id`, ENABLE and FORCE row-level security, `app_owner` as owner and a permissive tenant policy; new views use `security_invoker = true`.
- [ ] All SQL is parameterised; no SQL is built from input.
- [ ] Every new `/admin` route has a `@RequirePermission(...)` guard; a foreign id returns 404, not 403.
- [ ] Cookie-bearing writes pass the Origin check; no secret, token, code or personal data is logged.
- [ ] No hardcoded secrets: keys, passwords, tokens and connection strings come from environment variables or the secrets store, never from source code, committed test fixtures or Docker files. The CI secret scan passes.
- [ ] Items on the "never expose" list in [../security/controls-checklist.md](../security/controls-checklist.md#never-expose) stay out of responses, logs, URLs and client bundles.

**Tests**

- [ ] New behaviour has unit tests; new endpoints have integration tests; anything touching tenant data has a cross-tenant test.
- [ ] Tests for a bug fix fail without the fix.
- [ ] No test was skipped or weakened to make CI pass.
- [ ] No fake production data: seeds and fixtures are clearly sample data and load only in development and tests; no placeholder products, customers, numbers or "demo" content ships in a production image or migration.

**Database and dependencies**

- [ ] Migrations are generated, committed and replay on an empty database; data backfills follow the migration rules in [../deployment/upgrades.md](../deployment/upgrades.md) and compare row counts.
- [ ] Repositories use the Drizzle core query builder only, no relational queries (approved decision 1).
- [ ] Each new significant dependency is explained (see below) and recorded in [dependencies.md](dependencies.md).
- [ ] No package was added just because it is popular: it solves a need the code has now, it is maintained (recent releases, active issue handling), and its compatibility with the pinned stack (Node 26, Bun, React, NestJS, Drizzle 0.45.4) was checked, not assumed.

**Docs and UI**

- [ ] Docs are updated when behaviour, configuration or an API contract changes; the committed OpenAPI file is regenerated.
- [ ] No undocumented critical workflow: any change to sign-in, tenant setup, checkout, order status, payment confirmation, stock, backups, deployment or upgrades updates the doc that describes it in the same pull request.
- [ ] UI uses components from `packages/ui` and the design tokens, works at 375 px and in dark mode, and passes axe checks (see [../design/design-system.md](../design/design-system.md)).
- [ ] Nothing is described as built or tested in docs or reports unless it is.

### Master specification §17 cross-check

| §17 rule (word for word) | Covered by |
| --- | --- |
| Strict TypeScript. | Correctness and types: strict mode passes |
| Avoid `any`. | Correctness and types: no `any` without a comment |
| No unnecessary abstractions. | Structure: no abstraction "for later" |
| No duplicated business logic. | Structure: one place for each rule |
| No giant components. | Structure: functions and files stay focused |
| No giant service classes. | Structure: functions and files stay focused |
| No circular module dependencies. | Structure: no new dependency cycle (enforced by the lint job) |
| No hardcoded secrets. | Security: no hardcoded secrets; CI secret scan |
| No fake production data. | Tests: no fake production data |
| No unvalidated API input. | Correctness and types: Zod validation, unknown fields rejected |
| No unchecked tenant access. | Security: tenant-scoped transaction, RLS, permission guard, cross-tenant test |
| No silent error swallowing. | Correctness and types: no error swallowed silently |
| No undocumented critical workflows. | Docs: no undocumented critical workflow |
| Use clear naming conventions. | Structure: naming conventions |
| Use consistent API responses. | Correctness and types: consistent API responses |
| Use database transactions where necessary. | Correctness and types: multi-row writes in one transaction |
| Keep functions focused. | Structure: functions stay focused |
| Keep modules independently understandable. | Structure: modules independently understandable |
| Do not install packages just because they are popular. | Database and dependencies: no package added because it is popular |
| Explain significant dependencies and their purpose. | Database and dependencies; [Explaining significant dependencies](#explaining-significant-dependencies) |
| Prefer maintained libraries with verified compatibility. | Database and dependencies: maintained, compatibility checked |

## Explaining significant dependencies

Before a significant dependency is added or replaced, it must be explained in writing. A dependency is significant when any of these is true:

- it handles authentication, sessions, tenant data, money, uploads, secrets or cryptography;
- it ships to the browser and adds noticeably to bundle size;
- it runs in a production image (api, worker, web) rather than only in development or CI;
- it would take more than a day to replace;
- it has a single maintainer, a young release history or known advisories.

The explanation goes in the pull request description, using the record in [dependencies.md](dependencies.md#explanation-record-for-a-new-significant-dependency): purpose, why this one over the alternatives, version and pin, where it runs, risk, security impact, exit plan and the tests that cover it. After merging, the dependency gets a row in [dependencies.md](dependencies.md). Small utilities that meet none of the conditions above need only a sentence in the pull request.

## Phase report template

At the end of every phase, before the gate review, a report is written to `docs/reports/phase-<n>.md` using the structure from §18 of [the master specification](../specs/01-master-specification.md). Copy the template below. Fill each section from what was actually done and run; anything planned but not done goes under remaining work.

```markdown
# Phase <n> report: <phase name>

Date: <YYYY-MM-DD> · Commit: <hash> · Gate: <the gate from docs/roadmap/roadmap.md>

## 1. Implemented
What this phase built, as a short list. Link each item to its pull request.

## 2. Files
Main files and folders added or changed, grouped by package (apps/api, apps/web, packages/db, ...).
Generated files (migrations, OpenAPI) listed separately.

## 3. Decisions
Decisions made during the phase, each with the reason and the alternatives considered.
Link to docs/decisions/decisions.md for anything that changes an approved decision.

## 4. Tests executed
Each suite run, with the exact command, environment (Node, Bun, PostgreSQL versions, OS) and date.
Unit, integration, RLS, auth, shopper auth, security, e2e, accessibility, performance: say which were run.

## 5. Results
Pass/fail counts per suite (for example "RLS suite 33/33"), CI run link, coverage if measured.
Performance numbers only with a dated file in docs/performance/.

## 6. Known issues
Bugs, flaky tests, recorded audit exceptions and workarounds still in place, each with an owner and next step.

## 7. Security
Controls added or changed, with their status in docs/security/controls-checklist.md
(planned, built, tested). New threats found. Dependency or image vulnerabilities and how they were handled.

## 8. Performance
What was measured, against which target, on which environment. "Not measured" is a valid answer.

## 9. Remaining work
What the phase did not finish, what moves to the next phase, and what blocks the gate.
```

Rules for the report:

- Report only what was run. If a suite was not run, say so; do not report planned tests as results.
- Quote counts exactly as the test runner printed them, and keep the raw output next to the report or in the CI run.
- The gate is checked against the roadmap's gate wording, not against this report's own summary.

## Related documents

- [Significant dependencies](dependencies.md)
- [Monorepo folder structure](../architecture/folder-structure.md)
- [Roadmap](../roadmap/roadmap.md)
- [Approved decisions](../decisions/decisions.md)
- [Security controls checklist](../security/controls-checklist.md)
- [Performance strategy](../performance/strategy.md)
- [Deployment architecture](../deployment/architecture.md), [self-hosting](../deployment/self-hosting.md), [backup and restore](../deployment/backup-and-restore.md), [upgrades](../deployment/upgrades.md)
