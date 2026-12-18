# Development workflow

This page explains how code moves from a developer's machine to the `main` branch and into a release: the local development setup (Bun, a Docker Compose dev environment, Turborepo tasks), the branching and pull request flow, the GitHub Actions CI pipeline, the code quality checklist every pull request must meet, the rule for explaining significant dependencies, and the report written at the end of every phase. It is written for one developer who reviews AI-drafted code, so every step is meant to be checkable by one person.

> Status: planned, not built yet. The monorepo, the dev Compose file, `turbo.json` and `.github/workflows/ci.yml` are created in Phase 1b (roadmap tasks 6, 7 and 15, see [../roadmap/roadmap.md](../roadmap/roadmap.md)). Command and task names below are the planned names; update this page when the repo is set up.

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

### First run (planned)

```sh
git clone https://github.com/JaldabirDangol/storeforge.git
cd storeforge
bun install                       # uses the committed bun.lock
cp .env.example .env              # local-only values; never commit .env
bun run dev:services              # starts the dev Compose stack (below)
bun run db:migrate                # applies migrations as the migration role
bun run db:seed                   # sample business, staff accounts and products (sample data only)
bun run dev                       # turbo runs api, worker and web in watch mode
```

Then open `https://app.localhost` (dashboard) and `https://shop.localhost` (storefront). The first visit asks the browser to trust Caddy's local certificate authority.

### The dev Compose stack

The dev stack lives in `infrastructure/compose/compose.dev.yml`. It runs the backing services in containers, while the api, worker and web run on the host in watch mode for fast reloads.

| Service | Purpose in development |
| --- | --- |
| `postgres` | PostgreSQL 18 with the same six roles as production (`app_owner`, `app_migrate`, `app_user`, `app_worker`, `app_xtenant`, `app_backup`). The api connects as `app_user`, never as a superuser, so RLS behaves as it will in production. |
| mail catcher | A local SMTP server with a web inbox. Staff verification emails, invitations and shopper sign-in codes land here, never in a real inbox. Tool chosen at setup. |
| `minio` | Local S3-compatible storage for product images and invoices. |
| `caddy` | Runs the same Caddyfile as production with `app.localhost`, `shop.localhost` and `api.localhost`. Caddy issues certificates from its own local authority for `.localhost` names, so `__Host-` cookies, which need HTTPS, behave as in production. |

Why this matters: the staff session cookie (`__Host-staff_session`) and the shopper cookies (`__Host-store_session`, `__Host-store_cart`) only work over HTTPS on the right host. Running the dashboard on `http://localhost:3000` would hide cookie and Origin-check bugs until staging. See [../security/authentication.md](../security/authentication.md) and [../architecture/multi-tenancy.md](../architecture/multi-tenancy.md).

Local rules:

- `.env` holds local credentials only. Each role has its own database URL, as in production; do not give the api the migration or backup credential "to make it work".
- Never connect the app to the database as `postgres` or as a role with `BYPASSRLS`. If a query returns no rows in development, check the tenant context before anything else.
- The seed creates sample data only. Never load a copy of a real shop's database onto a laptop.

### Turborepo tasks (planned)

All tasks run from the repo root through `bun run <task>`, which calls `turbo run <task>`. Turborepo caches results, so unchanged packages are skipped.

| Task | What it does | Runs in CI |
| --- | --- | --- |
| `dev` | Watch mode for `apps/api` (HTTP entry), the worker entry and `apps/web` | No |
| `dev:services` | `docker compose -f infrastructure/compose/compose.dev.yml up -d` | No |
| `lint` | ESLint with the shared preset, the module-boundaries rule and the ban on session-level `set_config(..., false)` and `SET`; Prettier check | Yes |
| `format` | Prettier write | No |
| `typecheck` | `tsc --noEmit` in every package | Yes |
| `test` | Unit tests in every package | Yes |
| `test:integration` | API integration, auth, shopper-auth, RLS and security suites against a real PostgreSQL | Yes |
| `test:e2e` | Playwright journeys in `tests/e2e` | Yes, once journeys exist |
| `build` | Builds every package and app (`vite build` for web, Nest build for api) | Yes |
| `db:generate` | `drizzle-kit generate` from the schema in `packages/db` | No (CI checks that nothing is left ungenerated) |
| `db:migrate` | Applies migrations as the migration role | Yes, on an empty database |
| `db:seed` | Loads sample data | Yes, for integration and e2e tests |
| `openapi` | Generates the OpenAPI 3.1 file from the Zod contracts | Yes (CI diffs it against the committed file) |

## Branching and pull requests

The flow is trunk-based and kept small on purpose, because one developer does all the review.

- **`main` is always releasable.** It is protected: no direct pushes, no force pushes, a pull request with a green CI run is required to merge.
- **Short-lived branches.** One branch per change, named by type: `feat/…`, `fix/…`, `chore/…`, `docs/…`, `security/…`. Aim to merge within a few days; split anything larger.
- **Commit messages** follow Conventional Commits (`feat(catalog): add variant options`), which makes release notes easier to write. Recommended, not enforced by CI at first.
- **Every pull request** uses the template in `.github/pull_request_template.md` (created in Phase 1b), which contains the [code quality checklist](#code-quality-checklist) below, plus:
  - what changed and why, in a few sentences;
  - migrations included, and whether any is not additive (see the migration rules in [../deployment/upgrades.md](../deployment/upgrades.md));
  - new or changed `.env` variables;
  - a dependency explanation for each new significant dependency;
  - the tests run and their result.
- **Review of AI-drafted code.** Code drafted by an AI agent is read line by line before merging, like any other contributor's code. The roadmap budgets time for this (Issue 7 in the [Phase 0 proposal](../_source/phase0-architecture-proposal.md)). Security-sensitive areas (auth, tenancy, RLS policies, checkout, payments, uploads) get a second, slower pass against [../security/controls-checklist.md](../security/controls-checklist.md).
- **Merge** with squash, so `main` reads as one commit per change.
- **Releases** are tags on `main` (`v1.4.2`), which trigger `.github/workflows/release.yml`. Versioning, release notes and rollback are described in [../deployment/upgrades.md](../deployment/upgrades.md). Install and backup procedures are in [../deployment/self-hosting.md](../deployment/self-hosting.md) and [../deployment/backup-and-restore.md](../deployment/backup-and-restore.md).

## CI pipeline (GitHub Actions)

`.github/workflows/ci.yml` runs on every pull request and on every push to `main`. A pull request cannot merge unless every required job passes. The five core jobs are lint, typecheck, test, build and audit; the checks the Phase 0 design puts in CI are attached to the job where they belong.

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

Notes:

- **Recorded exceptions.** `drizzle-kit` 0.31.11 brings four moderate `esbuild` dev-server advisories. It runs only on developer machines and in CI, never in an image, so these go in the exception list with that reason. Every exception names the package, the advisory, why it is acceptable and a date to look at it again.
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
