# Shopper sign-in spike (Phase 0 review, issue 5)

Throwaway proof of concept, not Phase 1 code. It checks the design for
tenant-scoped storefront customers: email one-time codes, sessions, guest
checkout, claiming guest orders, and PostgreSQL row-level security.

Run on 17 December 2026 with Node 22.23.5, PostgreSQL 16.15 and `pg` 8.
Result: 23 tests, 23 passed (see `test-output.txt`).

## What is here

- `src/schema.sql`: tables, a PERMISSIVE tenant policy on every customer table,
  `FORCE ROW LEVEL SECURITY`, and an `app_user` role without BYPASSRLS.
- `src/db.js`: `withTenant()`, one transaction per request with
  `set_config('app.tenant_id', $1, true)`.
- `src/server.js`: plain `node:http` service with the storefront routes.
- `test/shopper-auth.test.js`: the checks, run with `node:test`.

## Run it

    initdb a cluster, start it on port 5444 with the socket in /tmp
    psql -h /tmp -p 5444 -U postgres -f src/schema.sql
    npm install && NODE_ENV=test npm test

## Choices the spike settled

- The code is stored as HMAC-SHA256(server pepper, challenge id + code). A plain
  SHA-256 of a 6-digit code can be reversed by trying all million values.
- One live code per store and email. Asking again replaces the old one.
- Five wrong tries burn the code. A second cap of 10 tries an hour per store
  and email stops someone from asking for new codes to get more guesses.
- Asking for a code always answers 202 with the same body, including when the
  per-email limit quietly held the mail back. The per-IP limit answers 429,
  which reveals nothing about the email.
- Sign-in by code also creates the account, so "known" and "unknown" emails
  run the same path.
- A successful sign-in revokes any session cookie the browser sent and issues
  a new token (session fixation).
- Sessions: 32 random bytes, SHA-256 stored, 7-day idle and 30-day absolute
  expiry, revoked on logout. The lookup runs under the store's RLS context and
  also compares `tenant_id`, so a token from store A fails on store B.
- Native apps get the token in the body instead of a cookie and send it as a
  bearer token.
- Guest cart: an opaque random token in a `__Host-` cookie, stored hashed. No
  signature is needed, because the token is only a lookup key.
- Guest orders keep the email with `customer_id` NULL and get a status-link
  token (hashed, 30-day expiry). Claiming attaches only NULL-customer orders in
  the same store with the same email, and only inside a successful code check.

## Not covered

Email change (planned: verify the new address by code, then revoke all
sessions), the optional password with Argon2id, shared rate-limit storage
across instances, real mail delivery, and CSRF/Origin checks (the real API
applies them to every state-changing route).
