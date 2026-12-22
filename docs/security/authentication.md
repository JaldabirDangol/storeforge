# Authentication and authorization

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 6. Authentication and authorization strategy

Two identity populations, two auth paths: staff use Better Auth with the organization plugin; shoppers use a small tenant-scoped customer auth module. Every permission is checked in the API, inside the request’s tenant transaction.

**Staff (business owners, admins, managers, staff)**

| Concern | Decision |
| --- | --- |
| Library | Better Auth 1.7.30 with @better-auth/api-key 1.7.30 (exact versions pinned), mounted at `/api/v1/auth` in NestJS through `@thallesp/nestjs-better-auth`, wrapped by our own `AuthGuard` and our membership, permission, API-key and Origin guards and invitation hooks. The community package (one maintainer, 2.8.1 pinned) then only mounts the handler and reads the session, so it can be replaced without touching modules. Tested in Issue 4 |
| Passwords | Argon2id via Better Auth’s custom `password.hash` / `verify` (memory 19 MiB, 2 iterations, 1 lane as the OWASP floor; tune on the target VPS). Minimum length 10, breached-password check optional. The Issue 4 test confirmed the stored hash starts $argon2id$v=19$m=19456,t=2,p=1 |
| Roles and permissions | Organization plugin roles owner, admin, manager and staff over our own statement: products read/write and orders read/refund. Routes use our RequirePermission guard, which calls hasPermission and is wrapped so a removed member gets 403, not 500. An inviter can only grant roles at or below their own (beforeCreateInvitation hook; role changes need the same through beforeUpdateMemberRole). Tested in Issue 4 except role changes |
| Browser sessions | Database sessions. Staff cookie named with the `__Host-` prefix (`Secure`, `Path=/`, no `Domain`), `httpOnly`, `SameSite=Lax`, set on the dashboard host only and never sent to store or api hosts; 7-day sliding expiry, revoke on password change. Better Auth names cookies `__Secure-…` by default, so the names are configured explicitly (Issue 3) |
| CSRF | Better Auth checks `Origin` and Fetch Metadata only on its own auth routes. In Issue 4 it refused a cookie POST from an untrusted origin and one with no `Origin`. Our own API routes are not covered: a cookie POST from another origin succeeded until we added middleware. So every state-changing request that carries the staff cookie must have `Origin` equal to the dashboard origin or `Sec-Fetch-Site: same-origin`. Otherwise it gets 403 (tested) |
| Email | Verification required before creating a business; reset tokens single-use, 1-hour expiry, sent through the outbox. Invitations expire after 48 hours, and only the invited address can accept one. A cancelled invitation can’t be accepted (tested) |
| MFA | Better Auth `twoFactor` plugin (TOTP + backup codes). Built in Phase 3, then enforceable per business for owners and admins. Not covered by the Issue 4 test |
| Mobile (staff app) | Bearer token from Better Auth’s `bearer` plugin, sent to the cookie-less API host and kept in SecureStore. Issue 4 tested the bearer token, and sign-out revokes it. The Expo plugin, which keeps the session cookie instead, is the alternative and was not tested |
| Integrations | `@better-auth/api-key` keys that belong to one business (`references: "organization"`, prefix `sk_org_`). Each key has a default permission set, is shown once and is stored hashed. Only roles with `apiKey:create` can mint one, and a key is never accepted as a user session. Tested in Issue 4 |

**Shoppers (storefront customers)**

- Separate `customer` table, `unique (tenant_id, lower(email))`. The same person at two stores is two customers, which is what merchants expect.
- Sign-up and sign-in are one flow: an emailed 6-digit code, stored as an HMAC, valid 10 minutes, single use, burned after 5 wrong tries, with per-email and per-IP limits. Success revokes any session the browser sent and issues a new one; sessions end after 7 days idle or 30 days in total. A password can come later, hashed with the same Argon2id helper.
- `customer_session` with an opaque random token, stored hashed; cookie `__Host-store_session` (`Secure`, `Path=/`, no `Domain`, `httpOnly`, `SameSite=Lax`) on the store host only, so one store cannot read or plant another store’s session. Native apps send the same token as a bearer header to the api host, with `X-Store-Id`.
- Guest checkout keys the cart on an opaque random token in a `__Host-store_cart` cookie, stored hashed, and sends a status link with its own token. A successful code check claims that store’s guest orders with the same email; nothing is claimed before verification.
- Not a second Better Auth instance: its user email is unique across the whole instance, with no per-store option. The test build and its 23 checks are under Issue 5 above.

**Authorization model**

1. Permissions are strings `resource:action`, declared by each module in code: `products:read`, `products:write`, `orders:read`, `orders:fulfil`, `orders:refund`, `payments:confirm`, `inventory:adjust`, `customers:read`, `customers:export`, `loyalty:adjust` (owner and admin only), `team:manage`, `settings:manage`, `billing:manage`.
2. Built-in roles map to permission sets: **Owner** (all, cannot be removed, ownership transfer only), **Admin** (all but billing and ownership), **Manager** (catalog, orders, inventory, customers, discounts), **Staff** (orders read and fulfil, inventory adjust, support).
3. Custom roles (Phase 3) use Better Auth dynamic access control; a user can never grant a permission they do not hold.
4. Each controller method carries `@RequirePermission('orders:refund')`. The guard resolves the member’s role in the current tenant and checks it before the handler runs.
5. Object-level checks (IDOR): every lookup is `where tenant_id = $current and id = $id`, enforced by RLS even if a query forgets the filter. A row from another tenant returns 404, never 403, so ids do not leak existence.
6. The frontend hides buttons a user cannot use, but only for convenience; the API decides.

#### Issue 4: Better Auth proof of concept

Better Auth passed all 24 tests, but only after we added three small pieces of our own code. My recommendation is to adopt it, with those pieces kept in our own auth module and pinned versions.

**Problem.** Phase 1 was going to depend on two things nobody had run together: Better Auth’s organization plugin and the community NestJS module `@thallesp/nestjs-better-auth`. Nobody had checked membership, roles, invitations or API access against real HTTP calls. If any of them failed, the gap would appear after the staff dashboard was built on top.

**What I built.** A throwaway NestJS app with 24 automated tests. Each test sends real HTTP requests to the app on a random port, backed by a real PostgreSQL 16.15 database. It is not Phase 1 code. Versions tested on 17 Dec 2026, all npm `latest`:

- NestJS 12.7.2 on the Express 5.3 adapter, with `bodyParser: false`
- better-auth 1.7.30, with the organization, bearer and `@better-auth/api-key` 1.7.30 plugins
- @thallesp/nestjs-better-auth 2.8.1, @node-rs/argon2 2.2.2 and TypeScript 6.0.3
- Node 22.23. The production target, Node 26, was not available on the test machine.

The access-control setup:

- Roles: owner, admin, manager and staff.
- Better Auth’s own resources: organization, member, invitation and apiKey.
- Our resources: `products` read/write and `orders` read/refund.

Code, README and the full test output are in `/mnt/project-files/phase0-review/better-auth-poc/`.

| Area | What the tests showed | Result |
| --- | --- | --- |
| Email verification | Sign-in is refused with 403 `EMAIL_NOT_VERIFIED` until the emailed link is opened | Pass |
| Session cookie | Sent as `__Host-staff_session; Path=/; HttpOnly; Secure; SameSite=Lax`, with no `Domain`. Session reads and sign-out work with that name | Pass |
| Passwords | Stored as `$argon2id$v=19$m=19456,t=2,p=1` through the custom hash | Pass |
| Sign-out | The old cookie and the old bearer token both get 401 on the next request | Pass |
| Membership | Own business 200. Another business’s URL 404, so a stranger can’t probe ids. Switching to a business you don’t belong to is refused with 403 | Pass |
| Permissions | `@RequirePermission({orders:["refund"]})`: staff 403, manager and owner allowed. A refund always lands in the caller’s active business | Pass |
| Removed member | Next request 403 | Pass after fix (was 500) |
| Invitations | Invite as manager, accept, role stored. Cancelled, expired (48 h) and wrong-account acceptances refused. Staff can’t invite | Pass |
| Invite escalation | A manager invites someone as admin | Pass after fix (was 200) |
| Bearer token | The token from sign-in works with no cookie | Pass |
| Business API key | Owner mints `sk_org_…` and it is stored hashed. The key reads products, can’t write and isn’t accepted as a user session. It dies on delete. A manager or a non-member can’t mint one | Pass |
| CSRF, auth routes | Cookie POST from an untrusted Origin, or with no Origin, refused with 403 | Pass |
| CSRF, our routes | Cookie POST from another origin got 201 on a route without our middleware, and 403 with it | Pass after fix |

**Findings and risks**

1. **Invitations allow privilege escalation by default.** Better Auth only stops non-owners from inviting an owner. A manager with `invitation:create` could invite an admin. Our `beforeCreateInvitation` hook refuses any role above the inviter’s own. Role changes need the same rule through `beforeUpdateMemberRole`, which this proof of concept did not test.
2. **Better Auth’s CSRF check covers only its own `/api/auth` routes.** Our API routes need the Origin middleware for every cookie-bearing write. The tests show this middleware is required.
3. **`hasPermission` throws instead of returning false** when the caller has been removed from the business. Without a try/catch in our guard, the request ended in an HTTP 500.
4. **A refused business switch also clears the current one** (by design in `crud-org.mjs`). The dashboard has to handle “no active business” and send the user back to the business picker.
5. **`__Host-` works, but only through configuration.** The config is `useSecureCookies: false`, an explicit cookie name and `secure: true`. Only `session_token` was renamed, because the session cookie cache is off. If the cache is turned on later, its cookies need the same treatment.
6. **API keys need explicit permissions.** A key needs `permissions.defaultPermissions`, or every permission check on it fails. A key that lacks a permission is reported as `KEY_NOT_FOUND`, which our logs should translate.
7. **One session lookup per request.** The community module’s global guard calls `getSession` on every request, anonymous routes included. That is one database read per request. The session cookie cache would cut those reads, at the cost of revocation waiting up to the cache’s lifetime.
8. **The community module has one maintainer.** It is MIT-licensed, first published in June 2025 and has 31 releases. 2.8.1 and 3.0.0-rc.4 both came out on 13 Dec 2026. Its TypeScript peer range stops at 6 while npm `latest` is 7. Download counts couldn’t be checked from this machine.
9. ESM caused no trouble. Nest 12, Better Auth and the module all ran as native ESM with `emitDecoratorMetadata`.

Not covered: two-factor, the Expo plugin, password reset, email change, rate limiting (switched off for the tests), Fastify and Node 26.

**Recommendation: adopt, with a thin layer of our own.** Pin exact versions of better-auth, @better-auth/api-key and the community module. Keep four pieces in our own auth module:

- the membership guard;
- the permission guard;
- the API-key guard;
- the Origin middleware, plus the invitation and role-change hooks.

The community module then only mounts the handler and reads the session, which is a small part to replace if it stalls. The 24 tests become the Phase 1 auth suite and gate every upgrade.

**Trade-offs.** Better Auth already provides sessions, verification, invitations, business roles, bearer tokens and hashed API keys. That saves weeks of security-sensitive code. In return, we own three patches and must keep them working. Better Auth moves fast: 1.7.0 shipped in Aug 2026, 1.7.30 on 7 Dec 2026, and 1.8 is in beta, so every upgrade needs the test suite. The NestJS adapter depends on one person, which is why the layer we own stays thick and the borrowed part stays thin.

#### Issue 5: shopper sign-in, checked

The separate shopper sign-in holds up: a test build on real PostgreSQL passed all 23 checks on 17 December 2026, after four design fixes listed below.

**Problem.** Shoppers belong to one store, not to the platform. The same email at two stores has to be two customers who can’t see each other’s orders or carry a session from one store to the other. Section 6 described this, but nothing had been tested, and four details were open: how codes are stored, how guessing is stopped, how guest orders join an account later, and whether Better Auth could do the job instead.

**What I tested.** A throwaway Node 22 service (plain `node:http`, `pg` 8, 237 lines) on PostgreSQL 16.15. Five customer tables have row-level security: one permissive tenant policy each, `FORCE ROW LEVEL SECURITY`, and an app role without `BYPASSRLS`. Every request runs in one transaction with `set_config('app.tenant_id', $1, true)`. The code, README and test output are in the project files under `phase0-review/shopper-auth-poc`; none of it is Phase 1 code.

**Design, as tested**

1. **Ask for a code.** The shopper types an email. The API always answers 202 with the same body. Within limits it emails a new 6-digit code, valid for 10 minutes, and replaces any code still live for that email. Limits: 3 codes per email per store per 15 minutes (extra requests are dropped silently), and 10 requests per IP per 10 minutes (answered 429).
2. **Enter the code.** A code works once. Five wrong tries burn it, and an email gets at most 10 tries an hour across all its codes. Success creates the customer if new, so signing up and signing in are one flow. It marks the email verified, claims guest orders, revokes any session cookie the browser sent and issues a new session.
3. **Session.** The token is 32 random bytes; the database keeps only its SHA-256. It expires after 7 days idle or 30 days in total. The browser gets `__Host-store_session` (host-only, `Secure`, `HttpOnly`, `SameSite=Lax`); a native app gets the token in the response body and sends it as a bearer header. Every lookup runs under the store’s RLS context and also compares `tenant_id`.
4. **Guest checkout.** The cart is an opaque random token in a `__Host-store_cart` cookie, stored hashed. The order keeps the email with `customer_id` empty. The confirmation email carries a status link: order id plus a random token, stored hashed, valid 30 days. Where the store takes returns, the link also works while the return window is open and for 30 days after a return of that order last changed.
5. **Claiming.** Only a successful code check claims orders, and only those with no customer, in the same store, with the same email in any letter case. A signed-in checkout uses the account’s email and ignores any email typed into the form.
6. **Email change** (designed, not tested): the shopper verifies the new address by code, then every session for that customer is revoked.

**Results.** All 23 checks passed.

| What was checked | Result |
| --- | --- |
| Same email at store A and store B | Two customers with different ids |
| `Case@Example.com` then `case@example.COM` at one store | One customer |
| Code sign-in | Session works; cookie has `Path=/`, `Secure`, `HttpOnly`, `SameSite=Lax`, no `Domain` |
| Stored values | No plain code or token in the database |
| Five wrong codes, then the right one | All six refused |
| Code used after 10 minutes, used twice, or replaced by a newer code | Refused |
| Store A’s code entered on store B | Refused |
| Known vs unknown email | Same status, body and headers; median response times within 3 ms |
| Fifth code request for one email in 15 minutes | Same 202 answer, no email sent |
| Eleventh code request from one IP | 429 |
| Store A’s session on store B, as cookie or bearer | 401 |
| Sign-in with a planted session cookie | Old session revoked, new token issued |
| Session idle 7 days, or 31 days old with regular use | 401 |
| Logout | Token refused afterwards, not only the cookie cleared |
| Guest checkout | Order has no customer; status link needs its token, fails on store B and after 30 days |
| Store A’s cart cookie on store B | Not found |
| Claiming | Takes both same-email orders at store A; leaves other emails and store B alone; nothing claimed after a wrong code |
| RLS | Cross-store reads return no rows; no tenant set returns no rows and refuses writes; the tenant id is gone after the transaction |

**What the test build changed in the design**

- **Code storage.** A plain SHA-256 of a 6-digit code can be reversed by trying all one million values, so the code is stored as an HMAC keyed with a server secret.
- **Guessing.** Five tries per code limit nothing if anyone can ask for new codes, so code issuing and total tries per email are capped too.
- **Cart token.** An opaque random token replaces the planned signed token. It is only a lookup key, so there is nothing to sign.
- **Enumeration.** Merging sign-up into sign-in means the code request runs the same path for every email and can’t reveal whether an account exists.

**Better Auth for shoppers.** Its [database page](https://www.better-auth.com/docs/concepts/database) marks the user email as unique and documents no per-tenant uniqueness. Tables can be renamed (`modelName`, `fields`) and given extra columns (`additionalFields`), but a shared email column would still need one Better Auth instance per store or an email rewritten to include the store id. Its [email OTP plugin](https://www.better-auth.com/docs/plugins/email-otp) defaults to 5-minute codes and 3 tries, and stores codes in plain text unless `storeOTP` is changed.

**Recommendation.** Keep shoppers in our own small module with the design above, and Better Auth for staff only. In Phase 1, port it to a NestJS module on Drizzle, keep rate-limit counters in PostgreSQL so every API instance shares them, and apply the same Origin check as the staff routes to every state-changing call.

**Trade-offs**

- **Email delivery.** Sign-in only works when the code arrives. Guest checkout needs no code, so buying never depends on it. Use a transactional email service with SPF, DKIM and DMARC set on the sending domain, and watch the bounce rate.
- **Owning auth code.** About 260 lines and three tables are ours to maintain and fix; the 23 tests move into CI with them.
- **Lockout.** Anyone who knows a shopper’s email can use up its tries and block that shopper’s sign-in for up to an hour. That is acceptable for the MVP; a later fix counts tries per email and IP.
- **Wrong email at checkout.** A guest who types someone else’s email puts that order, address included, into the other person’s account once they sign in. That person already received the order emails, so it reveals little more.
- **Phone sign-in.** SMS codes can come later as a second channel on the same tables and limits. Each SMS costs money and needs an SMS provider that delivers in Nepal, so it waits until a merchant asks for it.


## Phase 1b: what was built (roadmap task 10)

Staff auth is built in `apps/api/src/platform/auth/` on the versions pinned above: better-auth 1.7.30, @thallesp/nestjs-better-auth 2.8.1 and @node-rs/argon2 2.2.2, on Node 26 and PostgreSQL 18. The 24 Phase 0 cases run in CI as `apps/api/test/auth/staff-auth.test.ts`, against the real schema and the real `app_user` role. `privilege.test.ts`, `abuse.test.ts`, `single-store.test.ts` and `rules.test.ts` sit next to it.

**How it fits together**

- The community module only mounts Better Auth's handler at `/api/v1/auth`. Its global guard, its CORS setup and its body parsers are switched off. The handler answers only on `ADMIN_HOST`; any other host gets 404, so the staff cookie is never set on a store host.
- Our `StaffAuthGuard` is global and denies by default. A route needs `@Public()` to skip it, so health checks and test routes carry that marker. Every other route needs a session, from the `__Host-staff_session` cookie or a signed bearer token. `@RequirePermission('orders:refund', ...)` also needs an active business and a current membership in it (403 `NO_ACTIVE_BUSINESS` or `NOT_A_MEMBER`), plus a role that holds every listed permission (403 `PERMISSION_DENIED`). It puts `{ tenantId, userId, role }` on the request for `TenantDb`.
- Lookups by id run inside `TenantDb`, so another business's id returns the same 404 as a random id (case 2c).
- Roles are **owner, admin, manager and staff**, as in the authorization model above. The role-to-permission map and the permission list live in `packages/contracts` (`ROLE_PERMISSIONS`, `PERMISSIONS`), so the dashboard can hide what a role cannot use. Better Auth's organization roles are built from the same map: `team:manage` becomes its member and invitation rights, and a manager may invite.
- `GET /api/v1/admin/me` returns the user, the active business (with the store's currency), the role and its permissions. It is the only Nest route this task adds. Better Auth's own routes (`/api/v1/auth/*`) are not in `openapi.json`; their request bodies are in `packages/contracts` (`StaffSignInRequest`, `StaffSignUpRequest`, `InviteStaffRequest`).

**Rules our code adds to Better Auth**

| Rule | Where |
| --- | --- |
| An inviter grants at most their own role. Nobody is invited as owner. Refusals are audited (`staff.privilege_refused`) | `beforeCreateInvitation` hook, `role-rules.ts` |
| To change a member's role you must outrank them. The new role must be at or below yours. Nobody changes their own role. The owner role is never granted by a role change | before hook on `/organization/update-member-role` (Better Auth's `beforeUpdateMemberRole` does not receive the actor) |
| To remove a member you must outrank them | before hook on `/organization/remove-member` |
| Only one built-in role per member. Role lists such as `staff,admin` are refused | `role-rules.ts`, database check constraints |
| Ids in auth request bodies and queries must be UUIDs. Anything else is a 400 `INVALID_ID`, not a database error | before hook |
| A password change always revokes the other sessions, whatever the client sends | before hook on `/change-password` |
| A business is created only by the first-owner setup. `organization/create` is refused over HTTP in both modes, and organization deletion is off | `allowUserToCreateOrganization: false`, `disableOrganizationDeletion: true` |
| In a single-store install, sign-up needs the id of a pending, unexpired invitation to that address, which only the mail holds. Every refusal is the same 403 `SIGN_UP_REQUIRES_INVITATION` | before hook on `/sign-up/email` |
| Invitations to the signed-in address are never listed (`/organization/list-user-invitations` is 403), so registering an invited address gives no way to accept | before hook |
| Removing a member, a member leaving and a role change cancel that member's pending invitations. Acceptance checks the inviter's current membership and role again (403 `INVITATION_NO_LONGER_VALID`) | organization hooks, after hook on `/organization/leave`, `beforeAcceptInvitation` |
| Resending or replacing a pending invitation needs the right to have created it | before hook on `/organization/invite-member` |
| Audit rows, with actor and client address, for invitation created, resent, canceled and accepted, member removed or left, role changed, business updated, privilege refused, business created, sign-in failed and sign-in locked | organization and auth hooks, `staff-store.ts` |

**Settings as built**

- Sessions are database sessions with a 7-day expiry, refreshed daily. The cookie cache is off, so sign-out and removal take effect on the next request.
- Every cookie Better Auth can set has a `__Host-` name: `__Host-staff_session`, `__Host-staff_session_data` and `__Host-staff_dont_remember`. Each is `Secure`, `HttpOnly`, `SameSite=Lax` and `Path=/`, with no `Domain`. The suite checks that every `Set-Cookie` starts with `__Host-`.
- Verification links last 24 hours and reset links 1 hour. Both are single use. A reset revokes every session. Invitations last 48 hours, a new invitation cancels the address's pending one, and acceptance needs a verified email.
- Rate limits are counted in the `rate_limit` table, so every api instance shares them. Better Auth limits each client IP (from `X-Forwarded-For`, which Caddy sets). Defaults: 100 per minute on any auth route; sign-in 30, password reset 10, change-password 10 and resend-verification 5 per 15 minutes; sign-up 10 and reset requests 5 per hour. Our own limits, per 15 minutes (`sign-in-throttle.ts`): a device that has signed in to the account, or reset its password, carries the signed `__Host-staff_device` cookie (180 days, `HttpOnly`, no name or address in it) and gets 10 attempts of its own. Other devices get 10 attempts per account and client address, and 50 per account in total, so a stranger cannot lock a known device out, and guessing is capped however many addresses are used. Someone with five or more addresses can still delay sign-in from a new device by one window; a password reset gets around that. Counters are keyed by SHA-256 hashes and answer 429 with `Retry-After`.
- Sign-in gives the same 401 for a wrong password and an unknown account. Sign-up for an existing address gives the same answer as a new one (Better Auth's enumeration protection, which is on when verification is required).
- Bearer tokens must be signed (`bearer({ requireSignature: true })`).

**First owner.** `node dist/cli.js create-admin --email … --name … --business …` creates the business in one transaction: the verified owner, the organization, the owner membership, `tenant_settings` and an audit row. It then prints a one-time link, valid 1 hour, where the owner sets a password. In single mode it refuses a second run (`ALREADY_SET_UP`). `infrastructure/scripts/create-admin.sh` wraps it: it runs the CLI in the api image with `docker compose run --rm`.

**Local development on another HTTPS port.** When ports 80 and 443 are taken on a developer's machine, `PUBLIC_HTTPS_PORT` (for example 8443) adds the port to the trusted dashboard origin: `adminOrigin` is `https://$ADMIN_HOST:$PUBLIC_HTTPS_PORT`, used for Better Auth's `baseURL` and `trustedOrigins`, the Origin guard and every emailed or printed link (invitation, reset, verification, the seed's set-password link). Other ports, `http` and the bare host are still refused (`dev-https-port.test.ts`). Host checks use `req.hostname`, which has no port, so they do not change. `__Host-` cookies do not depend on the port. The api refuses `PUBLIC_HTTPS_PORT` when `NODE_ENV=production`, so no production origin can carry a port through this setting. Unset, behaviour is unchanged.

**Host check behind the web server.** The auth handler answers only for `ADMIN_HOST`, read through Express's `trust proxy` (loopback and private addresses only). The web server's SSR calls reach the api on its internal address and name the dashboard host in `X-Forwarded-Host`; Caddy overwrites any `X-Forwarded-Host` a client sends. Test 5h covers both cases.

**Deviations from the plan above, and why**

1. **API keys are not built.** `@better-auth/api-key` is not installed. `docs/product/features.md` schedules business API keys for Phase 4 with integrations. The spike's API-key cases 5b and 5c are ported as checks that nothing can mint or accept a key, and that a manager or a non-member cannot act on the business.
2. **The permission guard does not call `hasPermission`.** It reads the membership once and checks it against our own role map, which is also what Better Auth's roles are built from. That costs one query, cannot throw for a removed member (Phase 0 finding 3), and keeps one source of truth.
3. **Better Auth switches its own Origin and CSRF checks off when it detects a test runner** (`isTest()` in 1.7.30). The suite caught this: cases 5d and 5f passed only after `disableOriginCheck: false` and `disableCSRFCheck: false` were set explicitly. Keep both lines.
4. **Errors from `/api/v1/auth/*` keep Better Auth's shape** (`{ code, message }`), not problem details, and its per-IP 429 sends `X-Retry-After` rather than `Retry-After`. Our routes, our guard and our per-account limit use problem details or `Retry-After`.
5. **Auth mail goes through the outbox, but not in Better Auth's own transaction.** Verification, reset and invitation emails go through the `AuthMailer` port, whose default (`OutboxAuthMailer`) writes a row to `app.outbox`; the worker delivers it over SMTP (Mailpit in development). Verification and reset mail belong to no business, because staff are global users, so they are platform rows with no `tenant_id`; invitations are tenant rows of the inviting business ([database.md](../architecture/database.md#outbox-built-in-phase-1b)). Better Auth calls the mail hooks after its own write and exposes no transaction to them, so each mail is its own short transaction right after it. If that insert fails, the request fails and the staff member asks again (resend, re-invite); a mail is never reported as queued when it was not. Links and addresses are never logged: the api logs the outbox id and kind, the worker the id, kind, tenant and attempt. The `create-admin` command still prints the owner's set-password link and sends no mail. The tests use an in-memory mailer, except `test/auth/outbox-mail.test.ts`, which runs the whole invitation through the outbox, the worker and a fake SMTP server.
6. **Sign-in events are filed per business.** A failed sign-in or lockout writes a row in each business the account belongs to, after the response is sent so that timing reveals nothing. Attempts on addresses with no account have no business to go under and appear only in the access log; a platform-level security log is not built.
7. **The api host is not wired for auth yet.** The handler answers on `ADMIN_HOST` only. Bearer sign-in on `API_HOST` comes with the mobile app.

## Staff two-factor sign-in (as built)

Optional, per staff account, with Better Auth's `twoFactor` plugin (TOTP: 6 digits, 30 s). Turned on under **Sign-in security** in the dashboard's account menu. A business can require it of all its staff (below).

- **Setup:** password, scan the QR code (or type the key), confirm one code. Only then is it on. Ten single-use recovery codes are shown once. Turning it on ends the account's other sessions. Turning it off, or replacing the recovery codes, asks for the password.
- **Sign-in:** after a correct password no session exists; the `__Host-staff_two_factor` cookie names a pending sign-in for 10 minutes. A code or a recovery code finishes it. There is no "trust this device". A password reset does not turn two-factor off.
- **Limits:** five wrong codes end a pending sign-in; ten in a row lock the second step for 15 minutes (only someone with the password can get that far). Per client address and 15 minutes: 20 code tries, 10 recovery-code tries, 10 password-confirmed changes.
- **Storage:** `app.two_factor` (global, like `app.session`), secret and recovery codes encrypted with `BETTER_AUTH_SECRET`. Changing that secret makes them unreadable: reset each enrolled account afterwards.
- **Audit:** `staff.two_factor_enabled`, `_disabled`, `_failed`, `_locked`, `_recovery_code_used`, `_recovery_codes_regenerated`, `_reset`, in each business the account belongs to.
- **Locked out** (phone and recovery codes lost, the owner included): someone with access to the server runs, in the `compose/` folder, `docker compose run --rm --no-deps api node dist/cli.js reset-two-factor --email owner@example.com`. It turns two-factor off and signs the account out everywhere; the password is unchanged. Verify who is asking before running it.
- **Required for the whole business:** the owner can switch on "Require two-factor for the whole team" on the same page (`PUT /api/v1/admin/settings/security`, `tenant_settings.require_two_factor`, audit action `settings.require_two_factor`). Rules: only an owner can change it (403 `OWNER_ONLY`), and only an owner who has two-factor on themselves (409 `OWNER_NEEDS_TWO_FACTOR`), so the person who can switch it off can always sign in. While it is on, `StaffAuthGuard` refuses every permission-checked call of a member without two-factor, including sessions that already exist, with 403 `TWO_FACTOR_REQUIRED`. The calls that stay open are the Better Auth ones (enrolment, sign-out) and `GET /admin/me`, whose `twoFactor: { enabled, required }` the dashboard reads to send the member to the setup page. Nobody is locked out: setting it up is always possible, and an owner who lost their phone is reset with the operator command below, after which they can enrol again and switch the requirement off. Only the check of the guard runs per request, and only for members without two-factor.
- **Known limits:** a code can be reused within its 90-second window for another sign-in by someone who also knows the password (the plugin does not remember used codes).
- **Mobile app (not built):** a client on `API_HOST` cannot sign in at all yet, with or without two-factor. Better Auth's handler is mounted only for `ADMIN_HOST` (`dashboardHostOnly`), and Caddy strips `Cookie` on the api host, while the two-factor step of Better Auth names the pending sign-in with the signed `two_factor` cookie. A bearer challenge needs, in one piece: (1) the auth handler answering on `API_HOST` for `/sign-in/email`, `/two-factor/verify-totp`, `/two-factor/verify-backup-code` and `/get-session` only, with its own Origin and rate-limit rules, since there is no cookie jar to protect; (2) the password step returning the challenge as a short-lived signed token in the body (the same identifier the cookie holds, 10 minutes, single use) instead of relying on `Set-Cookie`; (3) the two verify calls accepting that token in an `Authorization`-style header in place of the cookie, in the `beforeHook` of `better-auth.ts` that already reads it; (4) `set-auth-token` returned by the bearer plugin after a good code. That touches the Better Auth cookie contract and needs its own security review and tests, so it is left for the mobile app task. Until then, staff who need two-factor use the dashboard.

## Phase 2: shopper accounts as built (roadmap task 22, API half)

Code: `apps/api/src/modules/customers/`, order history and claiming in `apps/api/src/modules/checkout/` (`shopper-orders.controller.ts`, `order-claims.ts`), `packages/contracts/src/shopper.ts`, migrations `0015_shopper_accounts` and `0020_order_claim`. Tests: `apps/api/test/security/auth-shopper.test.ts` (the Issue 5 checks that need no cart or order, ported, plus more) and `apps/api/test/store/shopper-orders.test.ts` (claiming and order history). The storefront pages are in `apps/web/src/features/account`.

| Method and path (store hosts) | Answer |
| --- | --- |
| `POST /api/v1/store/auth/code` `{ email }` | 202 `{ "status": "if_valid_code_sent" }` for every address; 429 with `Retry-After` for the eleventh request from one IP in 10 minutes |
| `POST /api/v1/store/auth/verify` `{ email, code }` | 200 `{ customer }` and the `__Host-store_session` cookie; with `X-Client: native`, `{ customer, token }` and no cookie. 400 `INVALID_OR_EXPIRED_CODE`; 429 after ten tries in an hour |
| `POST /api/v1/store/auth/logout` | 204, revokes the session and clears the cookie |
| `GET`, `PATCH /api/v1/store/me` | the profile (`name` and `phone` can change); 401 without a session of this store |
| `GET /api/v1/store/me/orders` | the shopper's orders at this store, newest first, cursor pagination (`limit` up to 50); 401 without a session |
| `GET /api/v1/store/me/orders/{id}` | one of the shopper's orders; 404 for another customer's order, as for an id that does not exist |

- **Tables.** `customer` (unique address per store, stored lower-case), `customer_session` (SHA-256 of the token) and `customer_token` (one sign-in code per address and store, replaced by each new one). All have forced RLS; only `app_user` has grants; DELETE on `customer` and `customer_token` is for account deletion.
- **Code storage.** HMAC-SHA256 of store id, row id and code. The key is derived from `BETTER_AUTH_SECRET` with its own label, so there is no new setting; rotating the secret voids live codes.
- **Mail.** The code goes through the outbox (kind `shopper-code`) in the transaction that stores its HMAC. Until the worker sends or gives up on the mail, the code is in the outbox payload, like a staff reset link: the api can insert but never read it.
- **Limits** are counted in `app.rate_limit`, keyed by keyed digests of the address or IP. The per-IP limit is across stores. Verifying has no per-IP limit of its own, as in the design.
- **Origin check.** On `/api/v1/store/*` a cookie write must be same-origin with the store host of the request (before, the guard compared every route with the dashboard origin).
- **For other modules** (`modules/customers/index.ts`): `ShopperSessions.identify(tenantId, req)` for routes guests may call (cart, checkout); `@ShopperRoute()` and `@CurrentShopper()` for account routes; `ShopperSignInHooks.register()` to claim guest orders or merge a cart inside the sign-in transaction.
- **Claiming** (as built). The checkout module registers a sign-in hook (`OrderClaims`). Inside the sign-in transaction, after the code was checked, it sets `customer_id` on this store's orders that have no customer and the same email in any letter case. It filters by `tenant_id` as well as relying on row-level security, and never moves an order that already has a customer. Migration `0020_order_claim` grants `app_user` UPDATE on `order.customer_id`; besides that it can change only `status` and `updated_at` (0019), never what was bought or the address. A wrong code claims nothing.
- **Order history** shows only orders whose `customer_id` is the shopper's, so guest orders appear after the sign-in that claims them. Both routes answer `Cache-Control: no-store`. The 30-day limit applies only to the emailed token link.
- **Calling it from the web app.** The browser must call these routes on the store host itself. A server-side call has to pass the shopper's `Cookie`, `X-Forwarded-Host` and `X-Forwarded-For` on, and `Set-Cookie` back, or every shopper shares one IP limit.

**Account self-service** (migration `0035_shopper_self_service`, `shopper-account.controller.ts`):

| Method and path (store hosts, shopper session) | Answer |
| --- | --- |
| `GET`, `POST /api/v1/store/me/addresses`; `PATCH`, `DELETE .../{id}` | saved addresses, at most 10 (409 `ADDRESS_LIMIT`), one default; another shopper's id is 404 |
| `GET`, `POST /api/v1/store/me/wishlist`; `DELETE .../{slug}` | at most 50 published products; `POST { slugs }` adds, and is how the browser list merges at sign-in |
| `GET /api/v1/store/me/sessions`; `DELETE .../{id}`; `POST .../sign-out-others` | live sessions with the User-Agent sent at sign-in |
| `POST /api/v1/store/me/orders/{id}/cancel` | only while `pending` (409 `ORDER_NOT_CANCELLABLE`) |
| `POST /api/v1/store/me/orders/{id}/reorder` | adds to the cart what can be bought now, and lists what could not |
| `POST /api/v1/store/me/deletion/code`, `POST .../deletion { code }` | 202, then 204; 409 `ACCOUNT_HAS_OPEN_ORDERS` while an order is undelivered or unpaid, or a refund is owed |

- **Deletion codes** are stored like sign-in codes under their own `purpose`, so neither works for the other. At most 3 codes in 15 minutes and 10 tries an hour per account.
- **Erasure.** The account row is deleted; sessions, addresses, wishlist, reviews, product questions and the activity profile cascade, and support tickets with their messages are deleted (by account, and guest tickets by its address, or linked by staff to one of its orders). Orders of the account, and guest orders with its address, keep numbers, dates, lines, amounts, payments, province and district; name, email, phone, municipality, street and landmark are blanked and the emailed status link stops working. Kept unchanged: staff order notes, the audit log, and the store's blocked phone and email list. No order mail is queued for an erased address. A module holding other personal data registers with `ShopperErasureHooks`.

**Native apps** (as built): the same routes answer on `API_HOST`, where Caddy strips cookies. The app names the store in `X-Store-Id` (a store with a verified host; single mode, the store of `STORE_HOST`; anything else is 404), signs in with `X-Client: native`, sends the token as `Authorization: Bearer`, and its guest cart as `X-Cart-Token`. Every session lookup is under that store's tenant, so another store's token is 401; logout revokes the bearer session. Requests without a cookie or `Origin` pass the Origin check; a page naming an origin there is refused. Details in [conventions.md](../api/conventions.md#shopper-app-on-the-api-host-as-built), with the app's push tokens.

**Not built:** email change, shopper passwords, an audit of failed tries, and purging of old codes, sessions and counters.

## Phone numbers and text messages (as built)

Optional: everything here is off unless `SMS_DRIVER` is set. Only Nepali mobile numbers (`+9779[6-8]` and 8 more digits) are accepted or texted; other spellings (`98…`, `977 98…`, `00977-98…`) are normalised first.

**Sign-in.** `POST /store/auth/phone/code` and `/phone/verify` work like the email pair: a 6-digit code, 10 minutes, 5 tries per code, 10 tries per number per hour, and the same answer whether or not an account exists. An account is found only by the identifier just proven: `customer.login_phone` or `customer.email`. The contact number on a profile, address or order is never used to sign in, and orders are never claimed by it.

**One account with both** (a signed-in shopper):

- The request must come from a session made in the last 10 minutes (`403 SIGN_IN_AGAIN`).
- The new number or address proves itself with a code that only the asking account can use.
- An identifier another account holds is never moved and accounts are never merged (`409 IDENTIFIER_IN_USE`, told only to someone who proved they hold it). That shopper signs in to the other account and deletes it first.
- Every other session ends, and the earlier address or number is told.
- A number can be removed only while an email address is left.

**SMS pumping (cost abuse).** Per number: 1 text a minute, 3 in 15 minutes, 6 a day, dropped silently. Per client address: 5 in 10 minutes and 20 a day (429). Per account, for adding a number: 5 a day. Per store: `SMS_HOURLY_LIMIT` (100) and `SMS_DAILY_LIMIT` (500) across all texts; when used up, phone requests get 429 and email still works. Someone who uses up the budget can stop phone sign-in until the window passes: that is the price of the cost ceiling.

**Order texts** are off until the store turns them on, and go only for staff actions (confirmed, shipped, delivered, cancelled), never for placing an order, which anyone can do with any number. A shopper with an account can turn them off.

**Delivery.** The api writes the text to the outbox; the worker sends it through Sparrow SMS (at most 4 tries, and never after a code has expired). The number and code are cleared from the outbox row when it is sent or given up.

**Deletion.** An account without an email confirms by text. Deleting removes the numbers with the account, its codes and addresses, and blanks the phone on its past orders. A guest order typed with the same number but not the account's email is not the account's and stays. A text still queued at that moment is sent or dropped within minutes and then cleared.

**Known limit.** Mobile numbers are reassigned by operators: whoever holds a number can sign in to the account it is the sign-in number of. A shopper who gives up a number should remove it first.
