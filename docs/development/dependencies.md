# Significant dependencies

This page lists the libraries, tools and runtimes the platform depends on in a way that matters: the ones that hold security, tenant isolation, data or the build together, or that would be expensive to replace. For each one it gives the purpose, the version, and why it was chosen. A version appears here only when the approved [Phase 0 architecture proposal](../_source/phase0-architecture-proposal.md) states it; every other entry says "pin at Phase 1 setup", and the exact version is filled in here when the repo is set up. The rule for adding a new significant dependency is in [workflow.md](workflow.md#explaining-significant-dependencies).

> Status: written before Phase 1. Rows marked "installed" were updated when the package went in; for the others, `package.json` and `bun.lock` are the record of what is installed. Versions marked "tested" were run in the Phase 0 proofs of concept on 17 December 2026 (`phase0-review/better-auth-poc`, `phase0-review/rls`, `phase0-review/shopper-auth-poc`); those builds were throwaway code, not Phase 1 code.

## Pinning policy

- `bun.lock` is committed. CI installs with the frozen lockfile, so a build never picks up a version nobody reviewed.
- Security-critical packages are pinned to an exact version with no caret (`^`) or tilde (`~`): `drizzle-orm`, `drizzle-kit`, `better-auth`, `@better-auth/api-key`, `@thallesp/nestjs-better-auth`. Upgrading any of them is a planned task, not a side effect of another change.
- TanStack Start is young (1.0 since 13 October 2026), so it is also pinned exactly.
- Everything else may use a caret range inside the lockfile, but the lockfile decides what is installed.
- Upgrades of auth packages must pass the auth test suite; upgrades of Drizzle or PostgreSQL must replay every migration on an empty database and pass the RLS suite. See [../security/controls-checklist.md](../security/controls-checklist.md) (dependency and image scanning).

## Runtimes and infrastructure

| Dependency | Purpose | Version | Notes |
| --- | --- | --- | --- |
| Node.js | Runs every production container (web, api, worker, migrate) | 26 (current LTS since October 2026) | The Better Auth proof of concept ran on Node 22.23 because Node 26 was not available on the test machine. Phase 1 CI must run the auth and RLS suites on Node 26. |
| Bun | Package manager, workspace manager and script runner in development and in the build stage of images | Pin at Phase 1 setup | Production does not run on Bun. Turborepo supports Bun as package manager from 2.6, including `bun.lock` v1. |
| Turborepo | Runs tasks (build, lint, typecheck, test) across the monorepo with caching | 2.6 or later; exact version pinned at Phase 1 setup | 2.6 is the first release with stable Bun support. |
| TypeScript | Language for every package | 6.x; 6.0.3 tested | The NestJS Better Auth module's TypeScript peer range stops at 6 while npm `latest` is 7, so stay on 6.x until that module supports 7. |
| PostgreSQL | All data, RLS policies, job queue | 18 at launch | 19 was released 19 November 2026; move after its first minor releases. The proofs of concept ran on PostgreSQL 16.15 with `uuidv7()` stubbed (it is built in from 18). |
| Caddy | Reverse proxy, automatic HTTPS, local certificates for `.localhost` hosts in development | `caddy:2.11.9-alpine` | One site block per host kind (dashboard, store, api). Production (`Caddyfile`) and development (`Caddyfile.dev`) share the routes in `infrastructure/caddy/snippets/routes.caddy`. |
| PgBouncer | Optional connection pooler in transaction mode | Not part of the default install | The RLS spike passed through PgBouncer 1.22.0. The default plan uses the in-process `pg` pool. |
| RustFS | Local S3-compatible file storage in development (`storage` service in `compose.dev.yml`) | `rustfs/rustfs:1.0.7` | Development only, never in a production image or the production Compose file. Production stores files on the server's disk (decision of 19 Dec 2026); RustFS keeps the S3 code path exercised for the later `STORAGE_DRIVER=s3` option. Chosen at Phase 1b because MinIO images are no longer published; the app speaks plain S3 (path-style), so any S3-compatible server can replace it. Apache-2.0. |
| Mailpit | Mail catcher in development: local SMTP plus a web inbox | `axllent/mailpit:v1.35.1` | Development only. |
| restic | Encrypted off-site backups in the `backup` container | Pin at Phase 3 setup | See [../deployment/backup-and-restore.md](../deployment/backup-and-restore.md). |

## Backend (apps/api, packages/db, packages/contracts)

| Dependency | Purpose | Version | Notes |
| --- | --- | --- | --- |
| `@nestjs/core` and related `@nestjs/*` packages | API framework: modules, controllers, guards, pipes | 12, native ESM; 12.7.2 tested | Express adapter, not Fastify (the Better Auth integration's Fastify support is beta). |
| Express (via `@nestjs/platform-express`) | HTTP adapter | 5.3 tested | Started with `bodyParser: false` so Better Auth can read raw bodies on its routes. |
| `drizzle-orm` | Schema, query builder, RLS policies in the schema | **0.45.4, exact** | Approved decision 1. Use only the core query builder (select, insert, update, delete, transactions); no relational queries (`relations()` with `db.query`), because 1.0 removes that API. RLS with `.enableRLS()`, `pgPolicy`, `pgRole('app_user').existing()`. Move to 1.0 as one planned task (about 1 to 2 days) after 1.0 is final and has a first patch release. |
| `drizzle-kit` | Generates and runs migrations | **0.31.11, exact** | Runs only on developer machines and in CI, never in the API image. `npm audit` reports four moderate warnings, all from an old `esbuild` dev-server advisory; record them as an accepted exception in CI. |
| `pg` (node-postgres) | PostgreSQL driver and in-process connection pool | 8.x; 8.23.1 used in the RLS spike | Pool of about 10 to 20 connections per api instance, sized from load tests. |
| `drizzle-zod` | Derive Zod schemas from Drizzle tables where useful | Pin at Phase 1 setup (a release compatible with drizzle-orm 0.45) | Phase 0 confirmed it still works on 0.45. |
| `better-auth` | Staff authentication: sessions, email verification, organizations (tenants), roles, invitations, bearer tokens | **1.7.30, exact** (installed in `apps/api`, Phase 1b) | 1.7.31 was out by then; 1.7.30 is the version the Phase 0 suite passed on, so the upgrade waits for its own task. Its Drizzle adapter (`@better-auth/drizzle-adapter` 1.7.30, pulled in by better-auth) maps it onto `packages/db`'s schema. Staff only, behind our own auth layer (membership, permission and API-key guards, Origin middleware, invitation and role-change hooks). Passed 24 of 24 tests after three fixes in our own code (`phase0-review/better-auth-poc`). Cookies configured as `__Host-` names explicitly. 1.8 is in beta; every upgrade must pass the auth suite. |
| `@better-auth/api-key` | Hashed, per-business API keys (`sk_org_…`) for integrations | **1.7.30, exact**, not installed yet | Business API keys are Phase 4 ([features](../product/features.md)), so Phase 1b did not install it. Keys need `permissions.defaultPermissions` set. |
| `@thallesp/nestjs-better-auth` | Mounts the Better Auth handler in NestJS | **2.8.1, exact** (installed, Phase 1b) | Used only to mount the handler: its global guard, CORS setup and body parsers are switched off, and our `StaffAuthGuard` reads the session. Community package with one maintainer (MIT, 31 releases). Do not move to 3.0 (rc.4 on 13 December 2026) until it is final and tested. Kept thin so it can be replaced without touching modules. |
| `@node-rs/argon2` | Argon2id password hashing for staff (and later shopper passwords) | **2.2.2, exact** (installed, Phase 1b) | Parameters start at the OWASP floor (19 MiB, 2 iterations, 1 lane) and are tuned on the target VPS. |
| Zod | Request and response schemas in `packages/contracts`; validation pipe in Nest; source for the OpenAPI document | Pin at Phase 1 setup | One definition drives validation, docs and the typed client. |
| OpenAPI generator from Zod | Produces the committed OpenAPI 3.1 file and the typed `packages/api-client` | Library chosen and pinned at Phase 1 setup | Phase 0 fixes the approach, not the library. |
| Job queue: pg-boss, or our own `job` table with `FOR UPDATE SKIP LOCKED` | Background jobs and the transactional outbox, without Redis | Outbox: our own table (Phase 1b); other jobs: open | The outbox is our own `app.outbox` with `FOR UPDATE SKIP LOCKED` and a lease, because its access rules (platform rows with no tenant, insert-only for the api, column-level updates for the worker) need policies and grants we write ourselves. It works with `app_worker` and no `BYPASSRLS` ([database.md](../architecture/database.md#outbox-built-in-phase-1b)). Other background jobs can reuse the pattern; pg-boss stays an option for them. |
| `nodemailer` | SMTP client for the worker's mail | **10.6.7, exact** (installed in `apps/api`, Phase 1b) | Purpose: sends the outbox's mail to the configured SMTP server (Mailpit in development). Why: the de facto Node SMTP client, maintained since 2010 by one author with frequent releases (10.6.x through December 2026), no runtime dependencies, ships its own types, MIT-0. The alternatives were writing SMTP ourselves (STARTTLS, AUTH, dot-stuffing, header encoding: more code to get wrong) or a provider's HTTP API, which would tie installs to one provider; SMTP works with any. 10.6.8 came out on the day it was installed, so the previous release was pinned. Runs in the worker only (api image). Risk: single maintainer. Security: handles the SMTP password and mail with one-time links; file and URL attachments are disabled, its logger is off, certificates are verified and STARTTLS is required in production. Exit: any SMTP client behind the `MailTransport` interface in `platform/mail`, about a day. Tests: `apps/api/test/mail/smtp.test.ts` and `outbox-delivery.test.ts` against a local fake SMTP server. |
| `sharp` | Image decoding, resizing and re-encoding to WebP and AVIF in 4 widths | **0.35.6, exact** (installed in `apps/api`, task 17) | Purpose: the upload pipeline (`platform/storage/image-pipeline.ts`). Why: libvips is the fastest Node image library and has prebuilt binaries for glibc and musl (no build step), pixel limits, and no metadata is written unless asked. Runs in the api process (two uploads at a time), not the worker. imgproxy was not needed: all sizes are made once at upload. |
| `@aws-sdk/client-s3` | The `s3` storage driver (`platform/storage/s3-storage.ts`) | **3.1194.0, exact** | The official S3 client; handles request signing for AWS, Cloudflare R2, RustFS and other S3-compatible services. |
| `multer` | Multipart parsing for uploads | **2.5.0, exact** (installed in `apps/api`, task 17) | Purpose: the file field of the image upload, in memory with a hard size and field limit. Why: it is the parser `@nestjs/platform-express` expects. |
| HTML sanitizer for rich text | Allowlist sanitizing of product descriptions on save | Library chosen at Phase 2 setup | Threat model requirement (stored XSS). |
| OpenTelemetry SDK | Traces and metrics with `requestId` and `tenant_id` | Pin at setup of observability work | The observability stack itself is an opt-in Compose profile. |

The shopper sign-in module (email codes, sessions, guest cart, claiming) is our own code, not a dependency. It passed 23 of 23 checks in `phase0-review/shopper-auth-poc` and is ported to NestJS and Drizzle in Phase 1/2.

## Frontend (apps/web, packages/ui)

| Dependency | Purpose | Version | Notes |
| --- | --- | --- | --- |
| TanStack Start (`@tanstack/react-start`) and TanStack Router | Web app: storefront (SSR) and dashboard routes | 1.x; **exact version pinned at Phase 1 setup** | Built on Vite and Nitro; self-hosted as `node .output/server/index.mjs`. Server functions only fetch from the API during SSR; they never touch the database. |
| React | UI library | Pin at Phase 1 setup (the version TanStack Start 1.x requires) | |
| Tailwind CSS | Styling against the design tokens | Pin at Phase 1 setup | Default breakpoints (640, 768, 1024, 1280, 1536). |
| shadcn/ui | Component source copied into `packages/ui` and restyled | Not a runtime dependency; record the copy date and source version in `packages/ui` | Its underlying primitives (for example Radix) become dependencies of `packages/ui` and are pinned at Phase 1 setup. |
| TanStack Query | Data fetching and caching with per-resource `staleTime` | Pin at Phase 1 setup | |
| `@radix-ui/react-dropdown-menu` | Menu button pattern (account menu, row actions, "More"): arrow keys, typeahead, focus return | **2.3.1, exact** | Phase 1b (task 12). Chosen over hand-writing the WAI-ARIA menu pattern; it is the primitive shadcn/ui's dropdown menu wraps. Dashboard bundle only. MIT, WorkOS-maintained. Exit: copy the menu pattern into `packages/ui` (about 2 days). Covered by `packages/ui` overlay tests. |
| `@radix-ui/react-tooltip` | Tooltips on dashboard icon buttons (hover and focus) | **1.5.1, exact** | Phase 1b. Shares Radix's positioning code with the menu and popover, so the three cost about one library. Dashboard only; the storefront has no tooltips. |
| `@radix-ui/react-popover` | Non-modal anchored panels (filters, pickers in Phase 2) | **1.4.1, exact** | Phase 1b. Same reasons and exit plan as the menu. |
| `@testing-library/user-event` (apps/web, dev only) | Realistic typing and clicking in web component tests | **14.6.15, exact** | Already used by `packages/ui`; added to `apps/web` for the sign-in and navigation tests. |
| TanStack Table | Dashboard data tables | Pin at Phase 1 setup | |
| web-vitals | LCP, INP and CLS beacon in production | Pin when the beacon is added | |
| Inter (font) | UI typeface; a Devanagari font is in the tokens for later Nepali support | Self-hosted, subset and preloaded | See [../design/design-system.md](../design/design-system.md). |

## Mobile app (apps/mobile)

Installed with the shopper app, at the versions Expo SDK 58 expects (`expo/bundledNativeModules.json`), pinned exactly. `package.json` and `bun.lock` are the record.

| Dependency | Purpose | Version | Notes |
| --- | --- | --- | --- |
| Expo SDK and expo-router | Native app runtime, build tooling and file-based navigation | expo 58.1.4, expo-router 58.1.1, react-native 0.88.2, react 19.3.0 | Development builds (expo-dev-client) are needed for push and biometrics; Expo Go is not enough. |
| expo-secure-store | Keeps the shopper bearer token and cart token in the Keychain or Keystore | 58.0.4 | Tokens never go to AsyncStorage. |
| expo-notifications, expo-device | Push permission, Expo push token, notification taps | 58.1.12, 58.0.5 | The api sends through Expo's push service when `PUSH_DRIVER=expo`. |
| expo-local-authentication | Optional Face ID or fingerprint unlock | 58.0.3 | A convenience lock, not encryption. |
| react-native-webview | Khalti and eSewa payment pages | 14.0.1 | Only https loads; the app closes it on the store's order return address. |
| react-native-reanimated, react-native-gesture-handler, react-native-worklets | Animations, bottom sheets, pinch-zoom | 4.7.1, 3.3.0, 0.13.3 | No bottom-sheet or UI kit library. |
| @tanstack/react-query | Request cache, retries, offline pause | 5.108.9 | The API's response always replaces local state. |
| @react-native-async-storage/async-storage, @react-native-community/netinfo | Offline copies of the bag and wishlist, online state | 2.2.0, 12.0.1 | |
| expo-image | Product images with caching | 58.0.19 | |
| jest-expo, @testing-library/react-native | Mobile unit and screen tests | 58.0.17, 14.1.1 | Mobile tests run on Jest; the rest of the repo uses Vitest. |

## Quality, testing and supply chain

| Dependency | Purpose | Version | Notes |
| --- | --- | --- | --- |
| ESLint, with a module-boundaries rule (ESLint boundaries or dependency-cruiser) | Lint; fail CI on cycles and on imports into another module's internals; ban session-level `set_config(..., false)` and `SET` | Pin at Phase 1 setup | Shared presets live in `packages/config`. |
| Prettier | Formatting | Pin at Phase 1 setup | Preset in `packages/config`. |
| Unit and integration test runner | Unit tests in every package; API integration tests | Chosen and pinned at Phase 1 setup | Phase 0 does not name the runner. Integration tests must run on Node 26, the production runtime. |
| Supertest | HTTP integration and security suites in `apps/api/test` | Pin at Phase 1 setup | |
| Playwright | End-to-end journeys, screenshots, axe accessibility checks | Pin at Phase 1 setup | The Chromium download was blocked in the Phase 0 environment; CI installs browsers itself. |
| Lighthouse CI | Performance, accessibility, best-practice and SEO budgets in `lighthouserc` | Pin when storefront pages exist | See [../performance/strategy.md](../performance/strategy.md). |
| k6 | Load tests in `tests/load` | Pin at Phase 3 setup | |
| Dependabot | Dependency update pull requests | GitHub service | |
| OSV-Scanner | Known-vulnerability scan of `bun.lock` in CI | `ghcr.io/google/osv-scanner:v2.8.0`, pinned by digest in `ci.yml` | Recorded exceptions in `osv-scanner.toml`. |
| gitleaks | Secret scanning of the full git history on every push and pull request | `ghcr.io/gitleaks/gitleaks:v8.30.1`, pinned by digest in `ci.yml` | Run as a container, not through `gitleaks-action` (which needs a licence key for organisation accounts). Configuration in `.gitleaks.toml`. GitHub secret scanning can be turned on as well. |
| Trivy | Image vulnerability scan; SBOM generation in the release workflow | Pin the CI action version at release-workflow setup | Base images pinned by digest. |

## Explanation record for a new significant dependency

Copy this block into the pull request description when adding or replacing a significant dependency, then add a row to the right table above.

```markdown
### Dependency: <name>
- Purpose: what it does for us, in one sentence.
- Why this one: what we compared it with, and why it won.
- Version and pin: exact version, and whether it is pinned with no caret.
- Where it runs: dev only / CI only / api image / web bundle / worker.
- Risk: maintainers, release pace, licence, known advisories, bundle size if it ships to the browser.
- Security impact: does it handle auth, tenant data, money, uploads or secrets?
- Exit plan: how we would replace it, and roughly how long that takes.
- Tests that cover it: which suite must pass on every upgrade.
```

## Related documents

- [Development workflow](workflow.md)
- [Approved decisions](../decisions/decisions.md)
- [Monorepo folder structure](../architecture/folder-structure.md)
- [Authentication and authorization](../security/authentication.md)
- [Security controls checklist](../security/controls-checklist.md)
- [Upgrades, migrations and rollback](../deployment/upgrades.md)
