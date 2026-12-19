# Security review, Phase 2 (merged `main`, 19 December 2026)

**Status (19 December 2026): all ten findings are fixed on `feat/security-fixes`**, each with a regression test that failed before the fix. All ten were real. The findings below describe the code as reviewed; each ends with what was done. The checklist items at the end are a separate list and are unchanged unless marked.

Scope: tenant isolation and RLS, staff authentication and permissions, image upload and media serving, inventory concurrency, public storefront endpoints, configuration and Caddy. Reviewed at commit `82aac8a` against the [threat model](./threat-model.md) and the [controls checklist](./controls-checklist.md). No application code was changed.

Method: source reading, then a temporary Vitest probe against the real Nest app on PostgreSQL 18 (fresh database, `app_user`). The probe was not committed; each finding gives the steps to turn into a regression test. Caddy and the web server were not run, so statements about them come from the configuration and source.

This review is not a compliance claim. It does not cover dependencies (CI runs OSV), the deploy and backup scripts, or code that is being written in parallel (cart, shopper accounts, discounts, storefront pages).

## Summary

| ID | Severity | Finding | Status |
| --- | --- | --- | --- |
| H1 | High | A removed staff member can come back through an invitation they sent earlier | Fixed |
| H2 | High (deploy blocker) | `/internal/tls/ask` does not exist, so production cannot get store certificates | Fixed |
| M1 | Medium | Knowing an invited address is enough to pre-register it and take the invited role | Fixed |
| M2 | Medium | Password reset tokens are written to the access log | Fixed |
| M3 | Medium | A manager can cancel or renew an admin invitation | Fixed |
| M4 | Medium | A category name over 60 characters takes the whole storefront down | Fixed |
| M5 | Medium | Audit log: no actor on member changes, several events missing | Fixed |
| L1 | Low | Anyone can lock a staff account out of sign-in | Fixed |
| L2 | Low | NUL bytes and large cursor numbers give 500 | Fixed |
| L3 | Low | No `statement_timeout` on the database | Fixed |

No cross-tenant read or write was found.

## High

### H1. A removed member's invitations stay valid

- Where: `apps/api/src/platform/auth/better-auth.ts:340` (`afterRemoveMember` only audits); `/organization/accept-invitation` does not check the inviter.
- Evidence: an admin invited `alt@evil.test` as admin. The owner removed that admin. `alt@evil.test` then signed up, verified and accepted: `200`, and `GET /admin/me` returned role `admin`.
- Impact: a dismissed or compromised admin keeps a way back in for 48 hours, with no new action by anyone in the business. There is no team screen yet that would show the pending invitation.
- Fix: on removal and on role change, cancel the member's pending invitations. Also add a `beforeAcceptInvitation` hook that re-runs `checkInvitation` with the inviter's current membership and refuses when they are gone or outranked. Test both removal and demotion.

**Status:** Fixed. Removal, leaving and a role change cancel the member's pending invitations (audited), and acceptance re-checks the inviter's current membership and role (403 `INVITATION_NO_LONGER_VALID`). Tests: `test/security/review-staff.test.ts`.

### H2. On-demand TLS asks an endpoint that does not exist

- Where: `infrastructure/caddy/Caddyfile:19` (`ask http://api:3000/internal/tls/ask`) and `:37-42`; `apps/api/src/platform/http/configure-app.ts:28` (no such route, and the global prefix is `api/v1`).
- Evidence: `GET /internal/tls/ask?domain=<verified store host>` returns `404`. Caddy issues a certificate only on a 2xx answer.
- Impact: in production every storefront host, including `STORE_HOST` (it has no site block of its own), fails the TLS handshake. It fails closed: nobody can abuse certificate issuance. Caddy was not run for this check.
- Fix: add the endpoint outside the global prefix, `200` only for a verified `tenant_domain` host (reuse `StoreTenantResolver`), `404` otherwise, and only for internal callers. Alternatively give `STORE_HOST` an explicit site block for single mode. Add `SEC-HDR-04`.

**Status:** Fixed. `GET /internal/tls/ask?domain=` sits outside the `api/v1` prefix and answers 200 only for a verified store host (single mode: `STORE_HOST`), and only to a caller on an internal address that sent no `X-Forwarded-*` or `Forwarded` header; everything else is 404. No compose change. Both Caddyfiles pass `caddy validate` (2.11.9), and a throwaway Caddy confirmed its ask request carries no forwarding header. Not tested: a real certificate issuance in production. Tests: `test/security/tls-ask.test.ts`.

## Medium

### M1. Pre-registration of an invited address

- Where: `apps/api/src/platform/auth/better-auth.ts:140-148`. Sign-up is allowed for any address with a pending invitation, and does not ask for the invitation itself.
- Evidence: the owner invited `newadmin@pa.test`. An outsider signed up with that address and their own password (`200`). The invitee opened the "Confirm your email" link (`302`). The outsider then signed in, listed their invitations, accepted: role `admin`.
- Conditions: the attacker knows or guesses the address, and the invitee clicks a genuine confirmation mail they did not ask for, at a time when they expect to join. Staff cannot list invitations (`403`), so the attacker does not get the address from the API.
- Also: in single mode the sign-up answer (`403 SIGN_UP_REQUIRES_INVITATION` against `200`) tells anyone whether an address has a pending invitation.
- Fix: require the invitation id (only the mail holds it) in the sign-up request, check it matches the address, and answer the same way for every refusal. The accept-invitation page already has the id.

**Status:** Fixed. A single-store sign-up needs the invitation id from the mail, matching the address; every refusal is the same 403. Hosted installs keep open sign-up, so `/organization/list-user-invitations` is now refused: without the mail there is no way to learn the id that acceptance needs. Tests: `test/security/review-signup.test.ts`.

### M2. Reset tokens in logs

- Where: `apps/api/src/platform/logging/access-log.ts:15,23` logs the path; Better Auth's link is `GET /api/v1/auth/reset-password/<token>`. `redact.ts:22-42` has no rule for a token in a path segment.
- Evidence: the captured line was `"path":"/api/v1/auth/reset-password/<24-character token>"`, level `info`.
- Impact: whoever can read the api logs can set the password of an account, including the owner's, between the click on the link and the password being submitted (at most 1 hour). Breaks "Never expose: tokens in log lines".
- Fix: replace the segment after `/reset-password/` in the access log and in the 5xx line of `problem.filter.ts`, and add a redaction rule. Add the case to `SEC-LOG-02`.

**Status:** Fixed. The token segment of `/reset-password/<token>` is redacted by the log redactor, the access log and the 5xx line. Tests: `test/security/review-platform.test.ts`.

### M3. A manager can act on an admin invitation

- Where: `apps/api/src/platform/auth/better-auth.ts:293,304`. Better Auth's `resend` path never calls `beforeCreateInvitation`, and `cancelPendingInvitationsOnReInvite` cancels the old invitation without a cancel permission check.
- Evidence, with an admin invitation sent by the owner: `POST /organization/cancel-invitation` as manager gives `403`. But `invite-member {resend: true}` as manager gives `200` and moves the expiry from 1 minute to 48 hours. `invite-member {role: "staff"}` as manager gives `200`; the admin invitation becomes `canceled` and a staff one is pending. No `staff.invitation_canceled` row is written.
- Impact: a lower role can keep a higher-role invitation alive, or silently replace it with a lower one.
- Fix: in the before hook for `/organization/invite-member`, look up a pending invitation for the address and apply `checkInvitation` to its role; refuse if the caller could not have created it. Audit the implicit cancel.

**Status:** Fixed. A resend or re-invite is checked against the pending invitation's role before Better Auth touches it; the implicit cancel and the resend are audited. Tests: `review-staff.test.ts`.

### M4. Long category names break the storefront

- Where: `packages/contracts/src/catalog.ts:56` allows 120 characters; `packages/contracts/src/storefront.ts:10` allows 60 in a `StoreLink` label; `apps/api/src/modules/storefront/storefront.service.ts:55` parses the response with it; `catalog.service.ts:67` passes the name through.
- Evidence: `GET /store/storefront` returned `200`; after creating a published top-level category with a 61-character name it returned `500`.
- Impact: any member with `products:write` (manager and above), by accident or on purpose, takes the whole shop offline. A request that the api accepts must not do that.
- Fix: cut the label to 60 characters in `headerCategories`, or align the two limits. Add a test with a 120-character name.

**Status:** Fixed. The header label is cut to 60 characters with an ellipsis, never through a surrogate pair. Tests: `review-platform.test.ts`.

### M5. Audit log gaps

- Where: `apps/api/src/platform/auth/better-auth.ts:340-355` writes no `actorUserId`; no hook for `/organization/leave` or `/organization/update`; `packages/db/src/schema/audit-log.ts` has no IP column.
- Evidence: `staff.member_removed` and `staff.member_role_changed` rows had `actor_user_id` null. An admin changing the business name, slug and metadata (`200`), a member leaving (`200`) and a failed sign-in wrote no row. The columns are `tenant_id, id, actor_user_id, action, entity_type, entity_id, data, created_at`.
- Impact: the log cannot say who removed or promoted a member. The threat model and checklist ask for user, time and IP, and for sign-in failures and lockouts.
- Fix: take the actor from the session in the before hook (as `refuse` already does), add the two hooks, record failures and lockouts, and add an `ip` column in a later migration.

**Status:** Fixed. Role changes and removals carry the actor; leaving, business updates, invitation resends, failed sign-ins and lockouts are recorded; `audit_log.ip` (migration `0017_audit_log_ip`) is filled for every row written during a request. Sign-in events are filed under each business the account belongs to; attempts on unknown addresses belong to none and appear only in the access log. Tests: `review-staff.test.ts`.

## Low

### L1. Targeted sign-in lockout

`apps/api/src/platform/auth/better-auth.ts:150-163` counts every attempt per address, from any IP. After 10 wrong passwords from 10 different addresses, the owner's correct password from a new IP got `429`. Ten requests each 15 minutes keep any known staff address locked out. Options: exempt devices that have signed in before, count per address and IP first with a much higher global limit, or accept the risk and record it.

**Status:** Fixed with device cookies. A device that has signed in, or completed a password reset, holds a signed `__Host-staff_device` cookie (180 days) and has its own limit of 10 tries per 15 minutes. Other devices get 10 per account and address, and 50 per account in total. Remaining risk: someone using five or more addresses can stop sign-ins from new devices for 15 minutes; a password reset gets the owner back in. Tests: `review-staff.test.ts`.

### L2. Database errors surface as 500

`GET /admin/products?q=%00`, `POST /admin/categories` with `"a\u0000b"` as name, and a category cursor with position `9007199254740` each returned `500`. No internals leaked. Fix: refuse NUL in the shared string schemas (or in the validation pipe) and bound cursor integers to int4 (`categories.service.ts:34`, `inventory.service.ts` stock cursor).

**Status:** Fixed. NUL bytes are refused by the validation pipe (422) and the auth hook (400); cursors with a NUL or an integer past int4 are `INVALID_CURSOR`. Tests: `review-platform.test.ts`.

### L3. No query timeout

`show statement_timeout` as `app_user` returns `0`; `apps/api/src/platform/db/db.module.ts:11` sets none. The threat model lists `statement_timeout` as the control for expensive queries. Fix: set it on the runtime roles in `000_roles.sql` or on the pool, with a separate value for migrations.

**Status:** Fixed. The api pool sets `statement_timeout` to 10 s and the worker pool to 30 s. Migrations and backups connect separately and have no limit. Tests: `review-platform.test.ts`.

## Checklist items not met

Items that belong to later tasks (shopper sessions and codes, carts, pricing, webhooks, API keys, MFA) are left out.

| Control | State in `main` |
| --- | --- |
| Rate limiting on all API traffic | Only `/api/v1/auth/*` is limited. `/admin` and `/store` have no limit, including image upload and public media. |
| Content Security Policy and `frame-ancestors` | Neither `apps/web` nor Caddy sets them. The dashboard can be framed by a same-site host such as the shop. |
| Host and audience separation in the api (`HostAudienceGuard`) | Not built. Only Caddy and `dashboardHostOnly` (auth routes) separate hosts; admin routes answer on any host that reaches the api. The Caddyfile comment says the guard exists. |
| On-demand TLS restricted (`/internal/tls/ask`) | Fixed, see H2. |
| Request size limits | Nest limits JSON to 1 MB; Caddy allows 11 MB on every path, not only uploads. `statement_timeout` is set (L3). |
| Audit logs | Fixed for the events in M5. API keys, payments, refunds, cancellations and exports do not exist yet. |
| Sign-up gives no account information | Fixed, see M1. |
| Logs hold no tokens | Fixed for the reset link, see M2. |
| OpenAPI docs staff-only in production | Docs are off in production, which is stricter; the staff-only route is not built. |
| Rich text sanitization | Descriptions are stored as sent. Safe while they are rendered as text; needed before any HTML rendering. |

## Checked, no finding

- RLS: every tenant table has `ENABLE`, `FORCE` and a `tenant_isolation` policy; the tenant is set transaction-locally; the host lookup policy exposes only the one verified row.
- Cross-tenant calls to the Better Auth organization endpoints (read, set-active, role change, removal, cancel, get invitation, update, create, delete) as another business's owner were all refused.
- Path variants of the auth routes (trailing or double slash, upper case, percent-encoding) gave `404` on the dashboard and store hosts.
- Uploads: type by magic bytes, size and pixel limits, re-encoding, server-made storage keys, published-only public media. Covered by `test/security/uploads.test.ts`.
- Inventory: conditional decrement and locked recount; concurrency cases are in `test/inventory/inventory.test.ts`.
- Cookie writes need a same-origin request; responses for unexpected errors carry no SQL or stack.

## Also seen (not a security finding)

`bunx turbo run typecheck` fails in `@storeforge/web` at this commit: `src/features/catalog/test-utils.tsx(113,3)`, TS2322, because `Product.images` is optional in the generated client type and required in the web type. The other 23 tasks of `build typecheck lint test` pass.
