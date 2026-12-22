# Deployment architecture, hosting and cookies

> Part of the Phase 0 architecture approved by the owner on 17 December 2026. Source: the Phase 0 architecture proposal (full copy in `docs/_source/phase0-architecture-proposal.md`).

### 11. Docker deployment architecture

Each customer runs one Docker Compose file on one VPS they own: their domain, their database, their backups, with nothing routed through your hosting account. The hosted multi-tenant mode uses the same file with more api replicas.

**Services**

| Service | Image and command | Network | Notes |
| --- | --- | --- | --- |
| `caddy` | Caddy 2 | edge | The only service with published ports (80, 443). Automatic HTTPS, security headers, body size limit |
| `web` | Node 26, `node .output/server/index.mjs` | edge | Non-root user, read-only root filesystem, no database credentials |
| `api` | Node 26, `node dist/main.js` | edge, internal | Non-root, read-only root filesystem, connects as `app_user` |
| `worker` | Same image as api, `node dist/worker.js` | internal | Jobs, outbox, emails; no published port |
| `migrate` | Same image as api, `node dist/migrate.js` | internal | Runs on every `docker compose up` before api and worker start, then exits; also `docker compose run --rm migrate` (`--status` shows the plan without applying). Connects as `app_migrate`, works as `app_owner` |
| `postgres` | PostgreSQL 18 | internal | No published port; data on the `pgdata` volume |
| `backup`, `restic` | One-off containers: `pg_dump` (PostgreSQL 18 image) and restic | internal | Run nightly by `backup.sh` from cron, see Backups |
| `media-files` | One-off container that puts uploaded files back during a restore | none | Run by `restore.sh` only |
| `otel`, `grafana` | Profile `observability` | internal | Optional; off by default so a small shop does not run it |

Two networks keep the database unreachable from outside: `edge` joins Caddy to web and api, and `internal` joins api and worker to PostgreSQL. Volumes: `pgdata`, `caddy_data` (certificates), `media` (uploaded files, mounted in api), `backups`.

**Health checks.** The api serves `/api/v1/health/live` (process up) and `/api/v1/health/ready` (database reachable, migrations current). The web container serves `/healthz`, and PostgreSQL uses `pg_isready`. Compose starts api only after `postgres` reports healthy (`depends_on: condition: service_healthy`), and Caddy only after api and web do.

**Configuration and secrets.** All settings come from one `.env` file next to `compose.yml`, readable only by its owner (`chmod 600 .env`). Nothing is baked into an image. Main variables: `ADMIN_HOST`, `STORE_HOST`, `API_HOST` (empty until a mobile app ships), `DEPLOYMENT_MODE` (`single` or `multi`), `DATABASE_URL` (as `app_user`), `MIGRATION_DATABASE_URL` (as `app_owner`), `BETTER_AUTH_SECRET`, `S3_ENDPOINT` / `S3_BUCKET` / `S3_ACCESS_KEY` / `S3_SECRET_KEY`, `SMTP_HOST` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM`, `BACKUP_REPOSITORY` and `BACKUP_PASSWORD`.

**Images.** GitHub Actions builds multi-stage images (Bun installs and builds, a slim Node 26 stage runs), pins base images by digest, generates an SBOM, scans with Trivy, and publishes to GitHub Container Registry with semver tags (`1.4.2`, `1.4`). A release also ships a tarball with `compose.yml`, `Caddyfile`, `.env.example` and the scripts.

**Caddyfile sketch**

> As built (task 30, 19 Dec 2026): the real configuration is `infrastructure/caddy/Caddyfile` with `snippets/routes.caddy`. It reads the hosts from `.env` through environment placeholders, so no setup script writes it. Images are tagged `<version>` and `sha-<commit>` only (no `1.4` minor-line tag), and the release package is described in [self-hosting.md](self-hosting.md). The dashboard host also redirects `/` to `/admin`, and store hosts answer 404 for `/admin`.


```text
{
  on_demand_tls {
    ask http://api:3000/internal/tls/ask
  }
}

(common) {
  encode zstd gzip
  request_body {
    max_size 10MB
  }
  header {
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    X-Content-Type-Options nosniff
    Referrer-Policy strict-origin-when-cross-origin
    -Server
  }
}

# Dashboard: admin.example.com, or app.<platform>.com when hosted
{$ADMIN_HOST} {
  import common
  handle /api/v1/auth/* {
    reverse_proxy api:3000
  }
  handle /api/v1/admin/* {
    reverse_proxy api:3000
  }
  handle /api/v1/health/* {
    reverse_proxy api:3000
  }
  handle /api/* {
    respond 404
  }
  handle {
    reverse_proxy web:3000
  }
}

# Mobile apps, integrations, payment webhooks (only once API_HOST is set)
{$API_HOST} {
  import common
  request_header -Cookie
  handle /api/v1/* {
    reverse_proxy api:3000
  }
  handle {
    respond 404
  }
}

# Every storefront host: the shop host, hosted store subdomains, custom domains
https:// {
  import common
  tls {
    on_demand
  }
  handle /api/v1/store/* {
    reverse_proxy api:3000
  }
  handle /api/* {
    respond 404
  }
  handle {
    reverse_proxy web:3000
  }
}
```

The Content Security Policy is set by the web app, because it needs per-request nonces. Store hosts have no site block of their own: the shop host, hosted store subdomains and merchant custom domains all reach the `https://` block, where Caddy’s on-demand TLS calls `/internal/tls/ask?domain=` on the api before it requests a certificate. The api answers 2xx only for a verified `tenant_domain` row, using one indexed lookup and no outbound calls because Caddy waits on it during the handshake, so nobody can make the server request certificates for names we do not serve. In single mode `create-admin` writes `STORE_HOST` into `tenant_domain` (the development seed does too), so the shop host has no certificate before that. The `/internal` path is never forwarded from outside, and the api answers it only to a caller on a private address that sent no `X-Forwarded-*` header, which no request through Caddy can do, and the api host strips the `Cookie` header so it serves bearer tokens and API keys only (Issue 3).

**Backups and restore**

- Nightly `pg_dump -Fc` to the `backups` volume, then an encrypted restic copy to off-site S3-compatible storage. Retention: 14 daily and 8 weekly snapshots.
- The `media` volume (uploaded files) is synced to the same off-site repository, so product images come back with the data.
- Each dump has a manifest of row counts taken from the same database snapshot. The uploaded files (`media` volume) go into the same restic snapshot as the dump.
- `scripts/restore.sh <snapshot>` stages the uploaded files, stops api and worker, keeps the current database under another name, restores the dump into a fresh one, swaps the files, runs `migrate`, starts the services again and compares row counts with the manifest.
- A restore drill runs monthly on a scratch VPS (and `infrastructure/scripts/restore-drill.sh` on one machine after any change to the backup path), and its result goes into `docs/operations/restore-log.md`. A backup counts as working only after a restore from it has succeeded.

**Upgrades.** Unpack the new release folder and run its `scripts/upgrade.sh <install folder>`: it reads the release notes, backs up, installs the new files over the install (the folder and its `.env` keep their paths), migrates and restarts ([upgrades.md](upgrades.md)). `docker compose up` itself applies migrations before the new api starts. Migrations follow expand-then-contract: a release only adds columns and tables, and removal waits for the next release, so the old api keeps working while the new one starts. Rolling back means returning to the previous tag, which is safe only because migrations in a release are additive.

**Customer install, step by step**

1. Provision a VPS with Ubuntu LTS: 2 vCPU, 4 GB RAM and 40 GB SSD for a single store. For shoppers in Nepal, a Singapore or Mumbai region keeps latency low.
2. Install Docker: `curl -fsSL https://get.docker.com | sh`.
3. Download and unpack the release: `curl -fsSL -o platform.tar.gz <release URL>` then `tar xzf platform.tar.gz && cd platform`.
4. Configure: `cp .env.example .env`, fill in the values, then `chmod 600 .env`.
5. Point the domains: DNS A records for the shop host and the admin host (for example `shop.example.com` and `admin.example.com`) to the VPS address, matching `STORE_HOST` and `ADMIN_HOST` in `.env`.
6. Start: `docker compose up -d`.
7. Migrate: `docker compose run --rm migrate`.
8. Create the first administrator: `docker compose run --rm api node dist/cli.js create-admin`.
9. Verify: `curl https://<admin host>/api/v1/health/ready` returns 200, then sign in to the dashboard on the admin host.

**Hosted multi-tenant mode** runs the same Compose file with `DEPLOYMENT_MODE=multi`: the dashboard on `app.<platform>.com`, the API for apps and integrations on `api.<platform>.com`, and stores on `<platform>shops.com` subdomains or their own domains (Issue 3). When load requires it, api replicas are added behind Caddy and PostgreSQL can move to a managed service; neither change touches application code.

#### Issue 3: one hosting and cookie layout

**Problem.** Sections 1 and 5 routed every browser call through `/api` on the same host, while section 13 recommended a separate `admin.` host for the dashboard and section 6 put the staff cookie on that host. Read together, they left open whether the dashboard and the storefront share an origin, which cookie lives on which host, and how mobile apps reach the API. The two ideas fit once stated precisely: every host a browser visits gets its own `/api/*` route to the one api service, so each frontend calls the API on its own origin, and hosts are split by audience.

**Recommendation.** Three kinds of host in front of one api service. A browser only ever talks to the host it loaded the page from.

| Host | Serves | Sign-in | Cookie | API paths Caddy forwards |
| --- | --- | --- | --- | --- |
| `app.<platform>.com` (hosted) | Dashboard | Staff session | `__Host-` staff session | `/api/v1/auth/*`, `/api/v1/admin/*`, `/api/v1/health/*` |
| `<store>.<platform>shops.com` (hosted) | Storefront | Optional shopper session, guest cart | `__Host-store_session` | `/api/v1/store/*` |
| `shop.merchant.com` (custom domain) | Storefront | Same as a hosted store | `__Host-store_session` | `/api/v1/store/*` |
| `api.<platform>.com` (hosted) | Mobile apps, integrations, payment webhooks | Bearer tokens and API keys only | None; Caddy strips `Cookie` | `/api/v1/*` |
| `shop.example.com` (self-hosted) | Storefront | Optional shopper session, guest cart | `__Host-store_session` | `/api/v1/store/*` |
| `admin.example.com` (self-hosted) | Dashboard | Staff session | `__Host-` staff session | `/api/v1/auth/*`, `/api/v1/admin/*`, `/api/v1/health/*` |

A self-hosted install adds `api.example.com` only when a mobile app ships. The marketing site at `<platform>.com` gets no `/api` route.

- **No CORS anywhere.** The dashboard calls `/api/v1/admin/...` on its own host and the storefront calls `/api/v1/store/...` on its own, so every browser call is same-origin and the api never sends `Access-Control-Allow-Origin`.
- **Stores on a separate registrable domain in hosted mode.** `<platform>shops.com` and `<platform>.com` are different sites to a browser, so a store page cannot set a cookie the dashboard receives, and `SameSite=Lax` keeps the staff cookie off any cross-site POST a store page sends. Merchant theme code and embeds run on store hosts, which is where cross-site scripting is most likely, so this is the boundary that matters most.
- **`__Host-` on every session cookie.** The prefix forces `Secure`, `Path=/` and no `Domain` attribute, and the browser rejects the cookie otherwise. One store subdomain therefore cannot plant a session cookie for another store (cookie tossing), even though all hosted stores share `<platform>shops.com`.
- **Audience checked twice.** Caddy forwards only the paths in the table for each host. In the api, a `HostAudienceGuard` classifies the host as dashboard, store or api host and answers 404 for anything else, such as `/api/v1/admin/*` on a store host.
- **Server-side rendering.** TanStack Start server functions call `http://api:3000` on the internal network, forward the incoming cookie and send the original host in `X-Forwarded-Host`. The api trusts that header only from the internal network.
- **Custom domains and store subdomains** use Caddy’s on-demand TLS. Caddy calls an internal api endpoint with `?domain=` before it requests a certificate, and the api answers 2xx only for a verified `tenant_domain` row, so nobody can make the server request certificates for names we do not serve. The same block serves hosted subdomains, so launch needs no wildcard certificate.

**Self-hosted install.** `shop.example.com` and `admin.example.com` share the site `example.com`, so `SameSite=Lax` does not stop the shop from sending a request to the admin host. Three checks close that gap: `__Host-` cookies (nothing planted from the shop host), Better Auth’s origin checks on `/api/v1/auth/*`, and on `/api/v1/admin/*` a rule that every state-changing request carries `Origin: https://admin.example.com` exactly and, where the browser sends it, `Sec-Fetch-Site: same-origin`. A request from the shop arrives as `same-site` and gets 403. Serving the dashboard under `/admin` on the shop host would save one DNS record, but storefront scripts would then run in the same origin as staff sessions; I recommend against it.

**Better Auth cookie names need explicit configuration.** Better Auth 1.7.30, the current npm release, names its cookies `__Secure-better-auth.session_token` on HTTPS. That cookie is host-only and `Secure`, but `__Secure-` still allows a `Domain` attribute, so it does not block cookie tossing. Its source (`dist/cookies/index.mjs`) prepends `__Secure-` to any configured name while secure cookies are on, so naming a cookie `__Host-…` would give `__Secure-__Host-…`. The configuration that should produce real `__Host-` cookies is `advanced.useSecureCookies: false`, `advanced.defaultCookieAttributes: { secure: true }`, and `advanced.cookies.<cookie>.name` set to `__Host-ba.<cookie>` for `session_token`, `session_data`, `account_data` and `dont_remember`. The Better Auth proof of concept (issue 4) has to confirm that sign-in, session reads and sign-out work with those names. If it does not work, the fallback is the default `__Secure-` cookie plus the Origin and Fetch-Metadata checks above; hosted mode stays safe because stores sit on another registrable domain.

**Mobile apps** talk to the api host only. The staff app holds a Better Auth bearer token in SecureStore and sends `Authorization: Bearer`. Better Auth’s Expo plugin replays the session as a `Cookie` header, which the api host strips, so the staff app uses the bearer plugin instead. The shopper app sends its `customer_session` token as a bearer header plus `X-Store-Id`, and the api checks that the token belongs to that store. Native requests carry no ambient cookies, so cross-site request forgery does not apply; stripping cookies on the api host stops a browser from using it as a cookie-authenticated side door.

**Trade-offs**

- Hosted mode needs a second domain (`<platform>shops.com`) and DNS for both. A self-hosted install needs two DNS records, three once the mobile app ships.
- More Caddy site blocks and a host check in the api. A wrong host list fails closed with 404, which is the safe direction but can confuse a first-time self-hoster, so the setup script writes the Caddyfile from `ADMIN_HOST`, `STORE_HOST` and `API_HOST`.
- On-demand TLS issues a certificate on the first visit to each store host, so that first request is slower and the certificate authority’s rate limits apply. With many stores, `*.<platform>shops.com` can move to one wildcard certificate, which needs a Caddy build with a DNS provider module.
- All hosted stores share the site `<platform>shops.com`. `__Host-` cookies keep their sessions apart; submitting the domain to the Public Suffix List would make each store its own site to browsers, and can wait until after launch.
- No CORS means a merchant cannot call the API from their own browser frontend on another origin in v1. Server-to-server calls with API keys still work.
- Local development runs the same Caddyfile with `app.localhost`, `shop.localhost` and `api.localhost`. Caddy issues certificates from its own local authority for `.localhost` names, so `__Host-` cookies, which need HTTPS, behave as in production.

**Evidence.** Pages opened on 17 Dec 2026: [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) for the `__Host-` and `__Secure-` rules, host-only cookies and `SameSite=Lax`; [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https) and [Caddy global options](https://caddyserver.com/docs/caddyfile/options) for on-demand TLS (`ask` receives `?domain=`, 2xx approves, on-demand must be restricted) and local certificates; [Better Auth cookies](https://www.better-auth.com/docs/concepts/cookies) and [Better Auth options](https://www.better-auth.com/docs/reference/options); [Public Suffix List](https://publicsuffix.org/learn/) for cookie boundaries. I also read the cookie code in the `better-auth` 1.7.30 package downloaded from npm.

