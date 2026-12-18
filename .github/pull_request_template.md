<!-- Pull request template. The checklist is copied from docs/development/workflow.md
(Code quality checklist); update both together. Tick an item, or strike it through with
a reason when it does not apply. -->

## What changed and why

<!-- A few sentences. Link the plan in docs/ this follows, or say which plan it changes. -->

## Migrations

<!-- None, or list them. Say whether any is not additive (expand then contract, see
docs/deployment/upgrades.md) and how a data backfill compares row counts. -->

## Environment variables

<!-- New or changed .env variables (and .env.example updated), or "None". -->

## Dependencies

<!-- For each new significant dependency, the explanation record from
docs/development/dependencies.md (purpose, why this one, version and pin, where it runs,
risk, security impact, exit plan, tests). A sentence for small utilities. Or "None". -->

## Tests run

<!-- Commands and their result, as printed (for example "RLS suite 33/33"). -->

## Code quality checklist

### Correctness and types

- [ ] TypeScript strict mode passes; no `any` without a comment explaining why; no `@ts-ignore` without a linked reason.
- [ ] Lint and typecheck pass locally and in CI, with no rules switched off inline without a reason.
- [ ] Inputs and outputs are validated with the Zod schemas in `packages/contracts`; unknown fields are rejected.
- [ ] Money is stored and computed as integers in minor units (paisa for NPR) with a currency code; no floating point in pricing.
- [ ] Errors use the problem-details shape with a `requestId`; no stack traces or SQL leave the server.
- [ ] API responses are consistent: success bodies follow the shared response shapes in `packages/contracts` (single resource, list with cursor pagination), and every error uses the problem-details shape. No endpoint invents its own envelope.
- [ ] No error is swallowed silently: every `catch` either handles the error, rethrows it, or logs it with the `requestId` and returns a problem-details error. No empty `catch` blocks, no `.catch(() => {})`, no ignored promise results.
- [ ] Writes that change more than one row or table as one unit (order creation, stock reservation, payment status changes, invitation acceptance) run in one database transaction; nothing that must succeed together is split across transactions.

### Structure and boundaries

- [ ] Business rules live in the API only. The web app holds none and never touches the database; TanStack Start server functions only fetch from the API.
- [ ] A module is used only through its public `*.service.ts` facade; no imports into another module's internals; no new dependency cycle.
- [ ] Side effects between modules go through outbox events, not direct calls (checkout is the only orchestrator).
- [ ] Functions stay focused on one job, and files stay small enough to review. No giant components (split a React component once it mixes data fetching, layout and several sub-features) and no giant service classes (split a NestJS service once it handles more than one area of a module).
- [ ] No duplicated business logic: a rule (price, tax, stock, permission) exists in one place in the API and is called from there, never copied.
- [ ] No unnecessary abstractions: no interface, base class, factory or wrapper added "for later" without a second real use today.
- [ ] Each module stays independently understandable: its README or top-of-file comment says what it owns, its public facade is the only entry point, and it can be read without reading other modules' internals.
- [ ] Names follow the conventions: plural kebab-case routes, camelCase JSON, snake_case database columns.

### Security and tenancy

- [ ] Every tenant query runs inside the tenant-scoped transaction; no session-level `set_config(..., false)` or `SET`.
- [ ] New tenant tables have `tenant_id`, ENABLE and FORCE row-level security, `app_owner` as owner and a permissive tenant policy; new views use `security_invoker = true`.
- [ ] All SQL is parameterised; no SQL is built from input.
- [ ] Every new `/admin` route has a `@RequirePermission(...)` guard; a foreign id returns 404, not 403.
- [ ] Cookie-bearing writes pass the Origin check; no secret, token, code or personal data is logged.
- [ ] No hardcoded secrets: keys, passwords, tokens and connection strings come from environment variables or the secrets store, never from source code, committed test fixtures or Docker files. The CI secret scan passes.
- [ ] Items on the "never expose" list in [../security/controls-checklist.md](docs/security/controls-checklist.md#never-expose) stay out of responses, logs, URLs and client bundles.

### Tests

- [ ] New behaviour has unit tests; new endpoints have integration tests; anything touching tenant data has a cross-tenant test.
- [ ] Tests for a bug fix fail without the fix.
- [ ] No test was skipped or weakened to make CI pass.
- [ ] No fake production data: seeds and fixtures are clearly sample data and load only in development and tests; no placeholder products, customers, numbers or "demo" content ships in a production image or migration.

### Database and dependencies

- [ ] Migrations are generated, committed and replay on an empty database; data backfills follow the migration rules in [../deployment/upgrades.md](docs/deployment/upgrades.md) and compare row counts.
- [ ] Repositories use the Drizzle core query builder only, no relational queries (approved decision 1).
- [ ] Each new significant dependency is explained (see below) and recorded in [dependencies.md](docs/development/dependencies.md).
- [ ] No package was added just because it is popular: it solves a need the code has now, it is maintained (recent releases, active issue handling), and its compatibility with the pinned stack (Node 26, Bun, React, NestJS, Drizzle 0.45.4) was checked, not assumed.

### Docs and UI

- [ ] Docs are updated when behaviour, configuration or an API contract changes; the committed OpenAPI file is regenerated.
- [ ] No undocumented critical workflow: any change to sign-in, tenant setup, checkout, order status, payment confirmation, stock, backups, deployment or upgrades updates the doc that describes it in the same pull request.
- [ ] UI uses components from `packages/ui` and the design tokens, works at 375 px and in dark mode, and passes axe checks (see [../design/design-system.md](docs/design/design-system.md)).
- [ ] Nothing is described as built or tested in docs or reports unless it is.
