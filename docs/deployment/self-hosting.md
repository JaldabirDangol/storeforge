# Self-hosting: install on your own VPS

This guide is for a store owner, or the developer who sets up a store for them, installing storeforge on a VPS they own. The result is one store (`DEPLOYMENT_MODE=single`) with its own dashboard host and shop host, behind Caddy with automatic HTTPS. The deployment design behind it is in [architecture.md](architecture.md).

> **Status (19 Dec 2026, roadmap task 30).** The production Compose file, the Caddy configuration, the release package and `install.sh` are built. The whole install was run end to end on one machine with `infrastructure/scripts/smoke-test-production.sh` (Caddy's local certificate authority instead of Let's Encrypt, because there was no public DNS). It has not yet been run on a real VPS with a real domain; the Phase 3 gate (a fresh VPS install from this page in under an hour) is still to be checked. Backups and restore (task 31) are built and proven by a restore drill on one machine; see [backup-and-restore.md](backup-and-restore.md). Upgrades (task 32): migrations run on every start and `scripts/upgrade.sh` moves an install to a new release, tested end to end with `infrastructure/scripts/smoke-test-upgrade.sh`; see [upgrades.md](upgrades.md).

## What you end up with

| Piece | Where it runs | Reachable from the internet |
| --- | --- | --- |
| Caddy (HTTPS certificates, security headers) | `caddy` container | Yes, ports 80 and 443 only |
| Storefront and dashboard (TanStack Start) | `web` container | Only through Caddy |
| API (NestJS, `/api/v1`) | `api` container | Only through Caddy, on the paths each host allows |
| Background jobs, emails | `worker` container | No |
| PostgreSQL 18 | `postgres` container, `pgdata` volume | No |
| Uploaded files (product images, invoices) | `media` volume on this server, or your S3 bucket | Only through the api |
| Backups | `backup` and `restic` containers, run by `backup.sh`; `media-files` for restores | No (restic connects out to your backup storage) |

Hosts:

- **Dashboard host**, for example `admin.example.com` (`ADMIN_HOST`). The dashboard is at `https://admin.example.com/admin`; the bare host redirects there. Only `/api/v1/auth`, `/api/v1/admin` and `/api/v1/health` reach the api.
- **Shop host**, for example `shop.example.com` or `example.com` (`STORE_HOST`). Only `/api/v1/store` reaches the api, and the dashboard pages answer 404 here.
- **API host** (`API_HOST`): leave empty until a mobile app or an integration needs it.

Why two hosts: each audience gets its own `__Host-` cookies and every browser call is same-origin. See [../security/authentication.md](../security/authentication.md).

How HTTPS works: Caddy gets a Let's Encrypt certificate for the dashboard host on start (ZeroSSL is its fallback). The shop host uses on-demand TLS: on the first visit, Caddy asks the api whether the name belongs to a store, and only then requests a certificate. `install.sh` registers `STORE_HOST` as the store's domain when it creates the business, so the shop's certificate is requested on its first visit. Any other name pointed at the server gets no certificate.

## Before you start

You need:

- A VPS running Ubuntu LTS (or another Linux with Docker) with a public IPv4 address and sudo access over SSH. Size for one store: **2 vCPU, 4 GB RAM, 40 GB SSD**. For shoppers in Nepal, a Singapore or Mumbai region keeps latency low.
- A domain where you can add DNS records.
- An SMTP account for outgoing email (order emails, shopper sign-in codes, password resets): host, port, user name, password and a sender address.
- For backups (before taking real orders): an S3-compatible bucket, ideally with another provider or account. See [backup-and-restore.md](backup-and-restore.md).

Plan about one hour.

## Step 1: Prepare the server

Standard hardening, not specific to storeforge:

```bash
# as root, once
adduser deploy && usermod -aG sudo deploy        # work as a normal user
# copy your SSH key to the deploy user, then in /etc/ssh/sshd_config set:
#   PasswordAuthentication no
#   PermitRootLogin no
systemctl reload ssh

apt update && apt -y upgrade
apt -y install unattended-upgrades ufw openssl curl
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp      # HTTP/3
ufw enable
```

Docker writes its own firewall rules and can bypass `ufw` for published ports. That is safe here because only Caddy publishes ports; do not add `ports:` to any other service.

## Step 2: Install Docker

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker deploy     # log out and back in afterwards
docker --version
docker compose version             # the Compose v2 plugin is required
```

## Step 3: Point your domain at the server

Create DNS **A records** (and AAAA if the VPS has IPv6) for both hosts:

| Name | Type | Value |
| --- | --- | --- |
| `admin.example.com` | A | VPS IPv4 |
| `shop.example.com` | A | VPS IPv4 |

If you use Cloudflare, set both to "DNS only" (grey cloud), at least for the first start, so Caddy can complete the certificate challenge. Check from the server:

```bash
getent hosts admin.example.com
getent hosts shop.example.com
```

`install.sh` checks this too and stops if a host does not point at the server yet.

## Step 4: Download the release package

Each release on GitHub has a package `storeforge-<version>.tar.gz` and a `SHA256SUMS` file. Replace `0.1.0` with the version you install:

```bash
cd ~
v=0.1.0
base=https://github.com/JaldabirDangol/storeforge/releases/download/v$v
curl -fsSLO "$base/storeforge-$v.tar.gz"
curl -fsSLO "$base/SHA256SUMS"
sha256sum -c SHA256SUMS           # must print: storeforge-0.1.0.tar.gz: OK
tar xzf "storeforge-$v.tar.gz"
cd "storeforge-$v"
ls                                # compose/  caddy/  scripts/  VERSION  README.md
```

The images (`ghcr.io/<owner>/storeforge-api` and `storeforge-web`, tagged with the version) are pulled by the install script. `compose/.env.example` in the package already names them.

## Step 5: Run the installer

```bash
cd scripts
./install.sh
```

It asks for:

1. the dashboard host and the shop host;
2. an email address for Let's Encrypt (certificate notices);
3. the SMTP host, port, user name, password (typed hidden) and sender, for example `Shop Name <no-reply@example.com>`;
4. optional extras, each skipped with Enter and then off: text messages (Sparrow SMS token and sender), Khalti (secret key, `test` or `live`), eSewa (product code, secret key, mode) and an error-monitoring DSN (Sentry or GlitchTip);
5. after the stack is running: the owner's email, the owner's name and the shop name.

Then it:

- writes `compose/.env` (mode 600) from `.env.example`, with every database password, `BETTER_AUTH_SECRET` and `BACKUP_PASSWORD` generated (`openssl rand -hex 32`);
- checks that both hosts resolve to this server;
- pulls the images, starts PostgreSQL (its first start creates the database roles), runs the migrations, and starts Caddy, web, api and worker, waiting until each is healthy;
- creates the business, its owner and the shop's domain in one transaction, and prints a **one-time link, valid for 1 hour**, where the owner sets a password. No password is printed or typed on the server.

Every answer can also be given as a flag, for a scripted install (`./install.sh --help`). The SMTP password is then read from the `SMTP_PASSWORD` environment variable, never from a flag, so it does not end up in the process list. The optional extras work the same way: `--sms sparrow --sparrow-from SENDER`, `--khalti-mode`, `--esewa-product-code`, `--esewa-mode`, `--sentry-dsn` and `--sentry-environment` are flags, and their secrets come from `SPARROW_SMS_TOKEN`, `KHALTI_SECRET_KEY` and `ESEWA_SECRET_KEY`. A provider with only some of its values stays off (the installer says so). They are written only when `.env` is first created; later, edit `.env` and run `docker compose up -d`. Online payments are then switched on per provider in the dashboard under Settings.

```bash
SMTP_PASSWORD='...' ./install.sh --yes \
  --admin-host admin.example.com --store-host shop.example.com --acme-email you@example.com \
  --smtp-host smtp.example.com --smtp-port 587 --smtp-user apikey \
  --smtp-from "Shop Name <no-reply@example.com>" \
  --owner-email owner@example.com --owner-name "Owner Name" --business "Shop Name"
```

Running `install.sh` again is safe: it keeps an existing `.env` unchanged, brings the stack up to date and skips the owner step once the business exists.

**Keep a copy of `BACKUP_PASSWORD`** from `compose/.env` in a password manager outside the server. Without it, backups cannot be restored.

### What is in `compose/.env`

Every setting and secret lives in this one file; nothing is baked into the images. Do not commit it or send it by email or chat.

| Variable | Set by | Meaning |
| --- | --- | --- |
| `ADMIN_HOST`, `STORE_HOST` | you | Dashboard and shop hosts. |
| `ACME_EMAIL` | you | Contact address for Let's Encrypt. Required: Caddy does not start without it. |
| `API_HOST` | empty | Leave empty until a mobile app needs it (then see `caddy/sites/api-host.caddy.example`). |
| `DEPLOYMENT_MODE` | `single` | One store per server. |
| `IMAGE_OWNER`, `IMAGE_TAG` | the package | Which images run. An upgrade changes `IMAGE_TAG` ([upgrades.md](upgrades.md)). |
| `POSTGRES_PASSWORD`, `APP_*_PASSWORD` | generated | One login per role: the api uses `app_user`, the worker `app_worker`, migrations `app_migrate`, backups `app_backup`. Each container only sees its own. |
| `DATABASE_URL`, `WORKER_DATABASE_URL`, `MIGRATION_DATABASE_URL`, `BACKUP_DATABASE_URL` | built from the passwords | Leave as they are. |
| `BETTER_AUTH_SECRET` | generated | Signs staff sessions. Changing it signs every staff member out. |
| `SMTP_*` | you | Outgoing email, sent by the worker only. Port 465 uses TLS from the start; any other port must offer STARTTLS. |
| `SMS_DRIVER`, `SPARROW_SMS_*`, `KHALTI_*`, `ESEWA_*`, `SENTRY_*` | empty | Optional text messages, online payments and error monitoring; each is off while blank. `install.sh` can set them; see the sections below. |
| `PUSH_DRIVER`, `EXPO_ACCESS_TOKEN` | empty | Push notifications to the shopper app; see [Shopper app push notifications](#shopper-app-push-notifications-optional). |
| `STORAGE_DRIVER` | `disk` | `disk` keeps uploads in the `media` volume. `s3` sends them to an S3-compatible bucket; see [Storing uploads in S3](#storing-uploads-in-s3). |
| `BACKUP_*` | you, later | Off-site backups ([backup-and-restore.md](backup-and-restore.md)). `BACKUP_PASSWORD` is generated. |

## Step 6: Hand over the dashboard

1. Give the owner the one-time link. It opens the "set a password" page at `https://admin.example.com/admin/reset-password`. If an hour has passed, use **Forgot password** on the sign-in page instead (this needs working SMTP).
2. The owner signs in at `https://admin.example.com/admin` and sets up the shop with the [store owner guide](../guides/store-owner-guide.md). This version has no dashboard screen for inviting more staff, although `install.sh` says it does.

## Step 7: Verify

```bash
curl -fsS https://admin.example.com/api/v1/health/ready    # 200 once migrations are applied
curl -sI https://shop.example.com | head -1                 # HTTP/2 200
curl -sI https://shop.example.com/admin | head -1           # HTTP/2 404 (the dashboard is not on the shop host)
```

Then:

1. Open `https://shop.example.com` and check the storefront loads with a valid certificate. The first visit can take a few seconds while Caddy gets the certificate.
2. Add one product with an image and some stock in the dashboard, publish it and see it on the shop (file storage works).
3. Add a delivery zone in **Settings** (checkout needs one), place a test order and check its confirmation email arrives (SMTP works).
4. Set up backups and run the first one by hand ([backup-and-restore.md](backup-and-restore.md)).
5. From your own computer, `nc -zv <VPS IP> 5432` must fail: the database is not reachable from outside.

An install counts as done only after the first backup succeeds, because a store with no working backup is not ready for real orders.

## Building the images yourself

Without a release (a fork, an unreleased commit, a server that cannot reach ghcr.io), install from a repository checkout and build the images on the server:

```bash
git clone https://github.com/JaldabirDangol/storeforge.git && cd storeforge/infrastructure/scripts
./install.sh --build
```

`--build` layers `compose/compose.build.yml` on top of `compose.yml` and names the images `ghcr.io/local/storeforge-{api,web}:local` (`IMAGE_OWNER=local`, `IMAGE_TAG=local` in `.env`). Building needs about 4 GB of RAM and several minutes. Images moved over with `docker save` and `docker load` work too: tag them as `.env` names them and run `./install.sh --no-pull`.

## Day-to-day commands

From `compose/`:

```bash
docker compose ps                         # status and health
docker compose logs -f caddy              # certificates and requests
docker compose logs -f api worker         # application logs
docker compose restart caddy              # after changing anything under caddy/
../scripts/create-admin.sh --help         # first owner by hand (install.sh already ran it)
# staff member lost their authenticator app and recovery codes:
docker compose run --rm --no-deps api node dist/cli.js reset-two-factor --email owner@example.com
```

Logs never include passwords, session tokens or sign-in codes (see [../security/threat-model.md](../security/threat-model.md)).

## Error monitoring (optional)

Set `SENTRY_DSN` in `.env` to the DSN of a Sentry-compatible service (Sentry, GlitchTip and others) and run `docker compose up -d`. The api, the worker, the web server and visitors' browsers then report crashes and unexpected errors. Unset, nothing is collected or sent. `SENTRY_ENVIRONMENT` is an optional label; the release shown is `IMAGE_TAG`.

An event holds the error type, its message with addresses, phone numbers, tokens, ids and quoted input removed, stack frames, the route, and for the api the request id and business id. No request bodies, headers, cookies, query strings or user. Scrubbing is pattern based, so a name written unquoted into an error message could get through. Browsers send straight to the service, which therefore sees visitors' IP addresses: turn off IP storage in the project's settings and mention the service in your privacy notice. Stack frames in browser errors point at the built files (no source maps are uploaded).

## Text messages (optional)

Shoppers can sign in with a Nepali mobile number, and the store can text order updates, through [Sparrow SMS](https://docs.sparrowsms.com/). In `compose/.env` set `SMS_DRIVER=sparrow`, `SPARROW_SMS_TOKEN` and `SPARROW_SMS_FROM` (the token and sender identity from the Sparrow dashboard), allow this server's public IP address in the Sparrow account, and run `docker compose up -d`. Then sign in by phone once to check that the text arrives, and turn on order texts under store settings if wanted.

Each text costs credit. `SMS_HOURLY_LIMIT` (default 100) and `SMS_DAILY_LIMIT` (default 500) cap what one store can send. Failures are logged by the worker (`docker compose logs worker`) without the number. Unset `SMS_DRIVER` to turn texts off; accounts that have only a phone number cannot sign in while it is off.

## Shopper app push notifications (optional)

The shopper app (on the api host, see `API_HOST`) can be told when staff confirm, ship, deliver or cancel an order, through [Expo's push service](https://docs.expo.dev/push-notifications/sending-notifications/). In `compose/.env` set `PUSH_DRIVER=expo`, and `EXPO_ACCESS_TOKEN` if the Expo project has enhanced push security on (the token from the project's access token settings; only the worker sees it), then run `docker compose up -d`. A notification says only the order number and what happened. Devices Expo reports as no longer registered are forgotten. Unset `PUSH_DRIVER` to turn it off; the app can still register devices.

## Troubleshooting

| Symptom | Likely cause | What to check |
| --- | --- | --- |
| `install.sh` stops at the DNS check | A host does not resolve to this server yet | `getent hosts <host>`; wait for DNS, or `--skip-dns-check` to start anyway |
| Certificate error in the browser | DNS not pointing here yet, port 80 or 443 blocked, or a Cloudflare proxy in front | `docker compose logs caddy`, `sudo ufw status` |
| Shop host gets no certificate | `STORE_HOST` is not registered as the store's domain (the TLS check refuses it) | Was the business created with this `STORE_HOST`? `docker compose logs api` |
| `/api/...` answers 404 on a host | Each host only forwards its own api paths (by design) | Store calls go to `/api/v1/store/*` on the shop host, dashboard calls to the dashboard host |
| `health/ready` not 200 | Database down or migrations not applied | `docker compose ps -a` (is `migrate` exited 0?), `docker compose logs migrate` |
| Compose stops with `set ACME_EMAIL in .env` | A `.env` from before this setting existed | Add `ACME_EMAIL=you@example.com` to `compose/.env` |
| Emails not arriving | SMTP settings | `docker compose logs worker` |
| One-time link expired | It lasts 1 hour | **Forgot password** on the sign-in page |

## Testing the install without a server

`infrastructure/scripts/smoke-test-production.sh` (repository checkouts only) builds a release package, runs `install.sh` from it non-interactively against locally built images, and checks the running stack through Caddy: HTTPS on both hosts, the routing rules, that unknown hosts get no certificate, that only Caddy publishes ports, the owner's one-time link, setting the password, signing in with a `__Host-` session cookie, and that a second `install.sh` run changes nothing. It uses Caddy's local certificate authority and ports 80 and 443 on the machine, and removes everything afterwards unless you pass `--keep`.

```bash
docker build -f infrastructure/docker/Dockerfile.api -t storeforge-api:local .
docker build -f infrastructure/docker/Dockerfile.web -t storeforge-web:local .
infrastructure/scripts/smoke-test-production.sh
```

`infrastructure/scripts/restore-drill.sh` does the same install, puts data in, backs it up to a local S3-compatible container and restores it twice, in place and on empty storage; see [backup-and-restore.md](backup-and-restore.md#restore-drill-recovery-test).

## Related

- [architecture.md](architecture.md): containers, networks, hosts and cookies.
- [backup-and-restore.md](backup-and-restore.md): backups, restore and the monthly restore drill.
- [upgrades.md](upgrades.md): moving to a new release and rolling back.
- [staging.md](staging.md): the staging server that main deploys to.

## Storing uploads in S3

Choose this before the first upload: switching later does not move files that already exist.

1. Create a **private** bucket. The api serves the images itself, so no public access or CORS rule is needed.
2. Create an access key that can read, write and delete objects in that bucket only.
3. Add to `.env`, then run `docker compose up -d`:

```
STORAGE_DRIVER=s3
S3_BUCKET=my-shop-media
S3_ACCESS_KEY=...
S3_SECRET_KEY=...
# AWS S3: the bucket's region, and no endpoint.
S3_REGION=ap-south-1
# Cloudflare R2 and other services: their endpoint instead, with S3_REGION=auto.
# S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com
# RustFS or MinIO also need: S3_FORCE_PATH_STYLE=true
```

4. Upload a product image and check that it shows on the shop.

`backup.sh` does **not** copy the bucket. Turn on object versioning in the bucket, so that a deleted or overwritten file can be recovered, and keep the database backups running as before.
