# @storeforge/api

NestJS 12 api for every client: the web app, the future Expo apps and integrations. It owns every business rule and every database write. Routes live under `/api/v1`.

## Entry points

| File | Built to | Runs as |
| --- | --- | --- |
| `src/main.ts` | `dist/main.js` | `api` container, `node dist/main.js` |
| `src/worker.ts` | `dist/worker.js` | `worker` container, same image. Placeholder for now: the outbox and job worker land later |
| `src/cli.ts` | `dist/cli.js` | Operator commands: `node dist/cli.js create-admin --email … --name … --business …` (first-owner setup, prints a one-time set-password link) |
| `src/openapi-emit.ts` | `dist/openapi-emit.js` | `bun run openapi:emit`, writes `openapi.json` without a database or a listening port |

## Layout

```text
src/
  main.ts, worker.ts, app.module.ts, create-app.ts
  platform/            cross-cutting, knows nothing about commerce
    config/            env parsed with Zod at startup, fails fast
    db/                the pg Pool (TenantDb from @storeforge/db goes here)
    http/              request id and context, problem+json filter, Zod pipe, Origin guard,
                       cursor pagination helpers, OpenAPI
    idempotency/       @Idempotent() routes: Idempotency-Key claims, replays, conflicts
    storage/           StorageService (disk and S3 drivers, validated keys) and the image pipeline (sharp)
    logging/           JSON logger with redaction, access log
    auth/              staff auth: Better Auth at /api/v1/auth, StaffAuthGuard, @Public,
                       @RequirePermission, role rules, GET /api/v1/admin/me, first-owner setup
  modules/
    health/            GET /api/v1/health/live, GET /api/v1/health/ready
test/                  vitest + supertest through the real Nest app
openapi.json           generated, committed; packages/api-client is generated from it
```

## Rules

- **One facade per module.** Each module under `src/modules/<name>/` exposes one public `<name>.service.ts`. Other modules import only that service, never another module's controllers, repositories or tables. Dependencies point down to the platform layer; only checkout orchestrates (architecture section 4).
- **Only apps/api imports `@storeforge/db`.** The web app never reaches the database. Inside the api, modules get the tenant-scoped `TenantDb`, not the raw pool.
- **Contracts come from `@storeforge/contracts`.** Validate with `@Body({ schema: X })`, `@Query({ schema: X })` or `@Param('id', { schema: X })`. The global `ZodValidationPipe` validates them and @nestjs/swagger documents them, so one Zod schema drives validation, docs and the typed client. Give a response contract `.meta({ id: 'Name' })` to make it a named OpenAPI component.
- **Every route needs a staff session unless it says otherwise.** The global `StaffAuthGuard` denies by default: mark public routes `@Public()`, and give every `/admin` route `@RequirePermission('resource:action')` (permissions are listed in `@storeforge/contracts`). Read the tenant with `@CurrentTenant()` and run lookups inside `TenantDb`, so another business's id is a 404. See `docs/security/authentication.md`.
- **Unknown fields are refused.** The pipe answers 422 `VALIDATION_FAILED` for invalid input and for any field the schema does not declare (`unrecognized_keys`), at any depth.
- **Lists use cursors.** `PageQuery.extend({ sort: sortParam([...], '-createdAt') })` for the query, `cursorCodec(scope, keySchema)` for the cursor, `buildPage(rows, limit, keyOf, codec)` for the response.
- **Retry-safe writes are `@Idempotent()`.** Checkout, payment and refund routes. The route needs a tenant set with `setRequestTenant`. Details in `docs/api/conventions.md`.
- **Logs are JSON and redacted.** Use Nest's `Logger`; pass an object for structured fields. Never log headers or bodies yourself.
- **Errors are problem details.** Throw `ProblemException({ status, code, detail })` for errors clients should see. Anything else becomes a generic 500; stack traces, SQL and error messages stay in the server log, tied to the response by `requestId`.
- **Cookies need the dashboard origin.** A POST, PUT, PATCH or DELETE that carries a cookie needs `Sec-Fetch-Site: same-origin`, or, from a browser that sends no `Sec-Fetch-Site`, `Origin` equal to `https://$ADMIN_HOST`. Otherwise it gets 403 `ORIGIN_NOT_ALLOWED`. Requests without cookies (bearer tokens, API keys) are not affected. On store routes the store's own origin counts instead, and a cookieless request that names another origin is refused too.
- No business modules yet. Add them one at a time when their phase starts, not as empty scaffolds.

## Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `test` or `production`. Swagger UI at `/api/v1/docs` is off in production |
| `PORT` | `3000` | |
| `DEPLOYMENT_MODE` | `single` | `single` or `multi` |
| `DATABASE_URL` | required | Runtime role `app_user` |
| `ADMIN_HOST` | required | Dashboard host, for example `admin.example.com`. The admin origin is `https://$ADMIN_HOST` |
| `PUBLIC_HTTPS_PORT` | unset | Development only (refused when `NODE_ENV=production`): the dev proxy's HTTPS port when 443 is taken, for example `8443`. The admin origin and emailed links then carry it |
| `STORE_HOST` | required | Shop host |
| `API_HOST` | empty | Set when a mobile app ships |
| `STORAGE_DRIVER` | `disk` | `disk`, or `s3` with `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` and `S3_REGION` or `S3_ENDPOINT` |
| `MEDIA_DIR` | `.media` | Directory for uploaded files (the `media` volume in production: `/var/lib/storeforge/media`). Resolved against the working directory |
| `BETTER_AUTH_SECRET` | required | 32+ characters (`openssl rand -base64 32`). Signs staff sessions; changing it signs everyone out |

Settings fixed in code: `x-powered-by` off, JSON bodies only, 1 MB limit, `trust proxy` for loopback and private addresses (Caddy on the internal network).

## Scripts

```sh
bun run build          # tsc -> dist/
bun run test           # needs PostgreSQL; TEST_DATABASE_ADMIN_URL, default postgres://postgres@127.0.0.1:5432/postgres
                       # (the auth suites apply the roles file and migrations to their own databases)
bun run openapi:emit   # rewrite openapi.json, then run `bun run generate` in packages/api-client
```

The tests create and drop their own `sf_api_test_*` databases. A test fails when `openapi.json` is out of date with the routes.
