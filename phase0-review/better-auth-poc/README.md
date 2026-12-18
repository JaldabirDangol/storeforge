# Better Auth + NestJS proof of concept (Phase 0, throwaway)

This is a spike that checks assumptions before we depend on them. It is not Phase 1 code, and none of it carries forward as-is.

Run on 17 Dec 2026 with Node 22.23 (production target is Node 26), PostgreSQL 16.15, NestJS 12.7.2 (Express 5.3 adapter),
better-auth 1.7.30, @better-auth/api-key 1.7.30, @thallesp/nestjs-better-auth 2.8.1, @node-rs/argon2 2.2.2, TypeScript 6.0.3.

## What it does

- `src/auth.ts`: Better Auth with email and password (verification required), a custom Argon2id hash (19 MiB, t=2, p=1),
  and the organization plugin with our own access-control statement (products read/write, orders read/refund) and four roles
  (owner, admin, manager, staff). It also uses the bearer plugin and org-scoped API keys (`sk_org_` prefix, products:read).
  The session cookie is renamed `__Host-staff_session`, and the verification and invitation emails go to an in-memory outbox.
- `src/app.ts`: a NestJS app (`bodyParser: false`) using the community module's global AuthGuard, plus four pieces of our own:
  - `PermissionGuard` with `@RequirePermission(...)`, which calls `auth.api.hasPermission`;
  - `OrgMemberGuard`, which returns 404 when the org in the URL isn't yours;
  - `ApiKeyGuard` for integrations;
  - `OriginCheckMiddleware`, which handles CSRF on our own `/api/v1` routes.
- `test/auth.test.ts`: 24 node:test cases, each making real HTTP calls against the app on a random port and a real database.

## Run

```sh
# Postgres 16 on port 5443 with a database called "poc" (trust auth), then:
npm install
npx tsc -p .
npm test            # DATABASE_URL defaults to postgres://postgres@127.0.0.1:5443/poc
```

The test drops and recreates the `public` schema on start, so point it at a scratch database only.

## Result

24 of 24 tests pass: see `test-output.txt`.

The suite went green only after we added three things of our own. Each fixes a real gap:

1. Better Auth lets any member with `invitation:create` invite at any role except owner. Before we added a `beforeCreateInvitation`
   rank hook, a manager could invite an admin (HTTP 200). With the hook the request is refused (403 ROLE_ABOVE_INVITER).
2. `auth.api.hasPermission` throws when the user has been removed from the active org, and does not return `success:false`.
   Without a try/catch in our guard, the request ends in an HTTP 500. With it, the user gets a 403.
3. Better Auth's Origin/CSRF check covers only `/api/auth/*`. A cookie POST to our own route from `https://evil.test` succeeded
   (`/api/v1/unprotected-demo` returned 201). Our middleware refuses it on every other `/api/v1` route.

## Other observations

- If `set-active` is refused for an org you're not in, Better Auth also clears your current active org (by design, see
  `crud-org.mjs`). The dashboard has to handle `activeOrganizationId = null`.
- When an API key lacks a permission, `verifyApiKey` reports it as `KEY_NOT_FOUND`, not as a permission error. Our logs should
  translate that.
- API keys need a `permissions.defaultPermissions` setting. Without one, a check that asks for any permission fails.
- `__Host-` is not a built-in option. Better Auth only adds `__Secure-`. We got `__Host-` by setting `useSecureCookies: false`, a
  custom cookie name and `secure: true`. The observed cookie is
  `__Host-staff_session=…; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Lax`.
- The global AuthGuard calls `getSession` on every request, `@AllowAnonymous` routes included. It then skips enforcement.
- Better Auth refused an auth POST that had a cookie and no Origin header (403).
- ESM: Nest 12, better-auth and the community module are all ESM. With `"type":"module"`, `module: NodeNext` and
  `emitDecoratorMetadata` under TypeScript 6 they ran without workarounds. TypeScript 7 (the Go port) is npm `latest`, but the
  module's peer range stops at TypeScript 6, so this spike pinned 6.
- @thallesp/nestjs-better-auth: one maintainer, MIT licence, first published June 2025, 31 versions, 2.8.1 and 3.0.0-rc.4 both
  published 13 Dec 2026. The npm downloads API was blocked from this machine, so weekly downloads are unknown.
