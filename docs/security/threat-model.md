# Security threat model

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 8. Security threat model

The highest risks are a cross-tenant data leak, a payment marked paid without money arriving, and a stolen staff session; each has a database-level or server-side control, not a frontend one. This is a design-time threat model, not a compliance claim. OWASP ASVS level 2 is the checklist, and the OWASP API Security Top 10 (2023) numbers are mapped below.

**Assets:** shopper personal data (names, phones, addresses), order and payment records, staff accounts, API keys, product catalog, uploaded files, database backups, server secrets.

**Trust boundaries**

- **Internet to Caddy:** every browser, mobile app, integration and payment gateway. Nothing past here is trusted until authenticated.
- **Caddy to web and api:** the only public entry points. The database, worker and object storage are never published to the internet.
- **api to PostgreSQL:** the `app_user` role, bounded by RLS. Migrations (`app_migrate`), the worker (`app_worker`, also bounded by RLS) and backups (`app_backup`) each have their own role and credential.
- **api to object storage:** a private bucket; browsers get short-lived signed URLs or images through a public, read-only path for published product media only.
- **VPS host and backups:** whoever holds SSH or the backup key holds everything, so both are treated as the crown jewels.

**Threats and mitigations** (STRIDE)

| Category | Threat in this system | Mitigation | OWASP API |
| --- | --- | --- | --- |
| Spoofing | Credential stuffing on staff login | Argon2id, per-IP and per-account rate limits, generic error messages, MFA from Phase 3 | API2 |
| Spoofing | Forged payment webhook marks an order paid | Provider signature checked on the raw body, timestamp tolerance, `unique (provider, provider_event_id)`, payment status re-fetched from the provider before changing state | API2, API10 |
| Spoofing | Cross-site request from a malicious page using the staff cookie | Same-origin calls to each host’s own `/api`, `SameSite=Lax`, Better Auth origin and Fetch-Metadata checks, our own `Origin` allowlist on `/admin` writes | API8 |
| Tampering | Price or discount changed in the checkout request | Server re-prices every line from the database; client totals are ignored | API3, API6 |
| Tampering | Stored XSS through product descriptions, reviews or custom pages | Rich text sanitized on save with an allowlist (no scripts, styles or event attributes), React escaping, strict CSP with nonces, no inline script | API8 |
| Tampering | Malicious upload (script disguised as an image, oversized file, SVG with script) | Type checked by magic bytes, 10 MB limit, images re-encoded on upload, SVG refused, private bucket, random object keys | API4, API8 |
| Repudiation | Staff member marks a bank transfer paid with no money received | Only `payments:confirm` can do it, reference number required, `audit_log` row with user, time and IP, daily reconciliation report | API5 |
| Info disclosure | Tenant A reads tenant B’s orders by guessing ids | RLS fail-closed, composite foreign keys, 404 for foreign rows, cross-tenant test suite | API1 |
| Info disclosure | Error responses leak stack traces or SQL | Problem-details errors only, `requestId` for correlation, details in server logs | API8 |
| Info disclosure | Mass assignment returns or sets hidden fields | Explicit Zod response and request schemas; unknown fields rejected | API3 |
| Denial of service | Fake cash-on-delivery orders flood a store | Rate limit per IP and per phone, order cap per guest token, phone OTP for COD in a later phase, staff can block a phone or email | API4, API6 |
| Denial of service | Huge list queries or request bodies | `limit` capped at 100, 1 MB JSON body limit at Caddy and Nest, query timeouts (`statement_timeout`) | API4 |
| Elevation | Staff user gives themselves the Owner role | `team:manage` required, cannot grant permissions you lack, owner change only through ownership transfer, all role changes audited | API5 |
| Elevation | API key used beyond its scope | Keys hashed, scoped to one tenant and a permission list, revocable, last-used time shown | API2, API5 |
| Elevation | Compromised dependency or container | Dependabot and OSV scanning in CI, lockfile committed, non-root containers with read-only file systems, database not exposed, secrets only in environment variables | API8 |
| Info disclosure | Stolen backup | Backups encrypted before leaving the server, stored off-site, restore tested each release | API8 |

**Security tests** (automated, run in CI on every pull request)

| Test | Expected result |
| --- | --- |
| Call every `/admin` route with no session | 401 |
| Call every `/admin` route as a member without the permission | 403 |
| Tenant A reads, updates and deletes tenant B’s resources by id | 404 or zero rows |
| Query with no tenant context set | Zero rows |
| Staff user assigns themselves a higher role | 403, audit entry written |
| Invalid, oversized and extra-field payloads | 422 with problem details, nothing written |
| 20 wrong passwords for one account | Rate-limited, account not revealed |
| Webhook with a bad signature or a replayed event id | 401 or ignored, no state change |
| Upload of an SVG, a renamed executable and a 50 MB file | Rejected |
| Checkout with a changed price in the body | Order uses the server price |

