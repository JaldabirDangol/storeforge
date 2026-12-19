# Self-hosting: install on your own VPS

This guide is for a store owner, or the developer who sets up a store for them, installing the platform on a VPS they own. It follows the nine install steps in the master specification (§15) and the deployment design in [architecture.md](architecture.md): one Docker Compose file, Caddy in front, PostgreSQL inside a private network, and one `.env` file for every setting. The result is a single store (`DEPLOYMENT_MODE=single`) with its own dashboard host and shop host.

> **Planned — the deployment package is built in Phase 5; commands may change.**
> Status: not built yet. Nothing in this guide has been run against a real release. In the approved one-developer roadmap, the production install, backups and upgrades are scheduled in the release-and-pilot phase (weeks 25 to 30, see [../roadmap/roadmap.md](../roadmap/roadmap.md)). Its gate is that a fresh VPS install from these docs takes under an hour. This page is rewritten from the real package before that gate.

## What you end up with

| Piece | Where it runs | Reachable from the internet |
| --- | --- | --- |
| Caddy (HTTPS, security headers) | `caddy` container | Yes, ports 80 and 443 only |
| Storefront and dashboard (TanStack Start) | `web` container | Only through Caddy |
| API (NestJS, `/api/v1`) | `api` container | Only through Caddy, on the paths each host allows |
| Background jobs, emails | `worker` container | No |
| PostgreSQL 18 | `postgres` container, `pgdata` volume | No |
| Nightly backups | `backup` container | No (it connects out to your backup storage) |
| File storage | Your S3-compatible bucket, or the optional `minio` container | No for MinIO; your bucket provider's rules otherwise |

Hosts in single mode:

- **Admin host**, for example `admin.example.com` (`ADMIN_HOST`): the dashboard and its `/api/v1/auth`, `/api/v1/admin` and `/api/v1/health` paths.
- **Shop host**, for example `shop.example.com` or `example.com` (`STORE_HOST`): the storefront and `/api/v1/store`.
- **API host** (`API_HOST`): leave empty until a mobile app or an integration needs it. It takes bearer tokens and API keys only and strips cookies.

Why separate hosts: each audience gets its own `__Host-` session cookies with no cross-origin requests. See [../security/authentication.md](../security/authentication.md) and Issue 3 in the Phase 0 proposal.

## Before you start

You need:

- A VPS running Ubuntu LTS with a public IPv4 address and root or sudo access over SSH.
- A domain where you can add DNS records.
- An SMTP account for sending email (order confirmations, sign-in codes, staff invitations). Which provider to document as the default is still an open, non-blocking decision.
- Storage for product images: either an S3-compatible bucket (Cloudflare R2, Backblaze B2, AWS S3), which is the recommended default, or the bundled MinIO container.
- A separate S3-compatible bucket, ideally with a different provider or account, for off-site backups. See [backup-and-restore.md](backup-and-restore.md).

Plan about one hour for the first install.

## Step 1: Provision a VPS

Recommended size for a single store: **2 vCPU, 4 GB RAM, 40 GB SSD**, Ubuntu LTS. For shoppers in Nepal, choose a Singapore or Mumbai region to keep latency low.

Basic hardening before installing anything (standard practice, not specific to this platform):

```bash
# as root, once
adduser deploy && usermod -aG sudo deploy        # work as a normal user
# copy your SSH key to the deploy user, then disable password logins in /etc/ssh/sshd_config:
#   PasswordAuthentication no
#   PermitRootLogin no
systemctl reload ssh

apt update && apt -y upgrade
apt -y install unattended-upgrades ufw
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
```

Only ports 22, 80 and 443 need to be open. PostgreSQL, the API and MinIO never publish ports.

Note: Docker writes its own firewall rules and can bypass `ufw` for published ports. That is safe here because only Caddy publishes ports; do not add `ports:` to any other service.

## Step 2: Install Docker

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker deploy     # log out and back in afterwards
docker --version
docker compose version             # Compose v2 plugin is required
```

## Step 3: Download the deployment package

Each release ships a tarball with `compose.yml`, `Caddyfile`, `.env.example` and the scripts (backup, restore, create-admin, upgrade). Images are pulled from GitHub Container Registry by version tag.

```bash
mkdir -p ~/platform && cd ~
curl -fsSL -o platform.tar.gz <release URL>
tar xzf platform.tar.gz && cd platform
ls    # compose.yml  Caddyfile  .env.example  scripts/
```

The release URL and a checksum file are published with each release. Planned: verify the checksum (`sha256sum -c`) before unpacking; the release workflow will publish it.

## Step 4: Configure environment variables

```bash
cp .env.example .env
nano .env          # fill in the values below
chmod 600 .env     # readable only by its owner
```

Nothing is baked into the images; every setting and secret lives in this one file. Do not commit it anywhere or send it by email or chat.

| Variable | Example | Meaning |
| --- | --- | --- |
| `DEPLOYMENT_MODE` | `single` | `single` for one store on your own VPS. `multi` is the hosted multi-store mode (after launch). |
| `ADMIN_HOST` | `admin.example.com` | Dashboard host. |
| `STORE_HOST` | `shop.example.com` | Shop host. `create-admin` (step 8) writes it into `tenant_domain`, which is how the api finds the store and will also allow Caddy to get its certificate. |
| `API_HOST` | *(empty)* | Leave empty until a mobile app or integration needs it. |
| `DATABASE_URL` | `postgres://app_user:<password>@postgres:5432/platform` | Used by api and worker. `app_user` is subject to row-level security. |
| `MIGRATION_DATABASE_URL` | `postgres://app_owner:<password>@postgres:5432/platform` | Used only by the one-off `migrate` container. |
| `BETTER_AUTH_SECRET` | 32+ random bytes, base64 | Signs staff sessions. Generate with `openssl rand -base64 32`. Changing it signs every staff member out. |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | your bucket | Product images and uploads. Point at R2, B2 or S3, or at `http://minio:9000` if you enable the `storage` profile. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | your mail provider | Outgoing email, sent by the worker only. `SMTP_HOST` and `SMTP_FROM` are required; the worker refuses to start without them. Port 465 uses TLS from the start; any other port (default 587) must offer STARTTLS, which the worker requires in production. `SMTP_USER` and `SMTP_PASSWORD` go together, or both stay empty for a server without login. |
| `BACKUP_REPOSITORY` | `s3:https://<endpoint>/<backup-bucket>` | Off-site restic repository. |
| `BACKUP_PASSWORD` | long random string | Encrypts backups. **Store a copy outside the VPS** (a password manager). Without it, backups cannot be restored. |

Also in `.env`: the release version tag that `compose.yml` pulls (named when the package is built; this documentation calls it `PLATFORM_VERSION`). The database passwords inside the two URLs must be long random strings; planned: the setup script generates them and the other secrets on first run.

Optional profiles:

- `storage`: runs MinIO on the VPS. Then the `minio_data` volume must be backed up too (it is, see [backup-and-restore.md](backup-and-restore.md)), and the VPS needs more disk.
- `observability`: runs the OpenTelemetry collector and Grafana. Off by default so a small shop does not pay for it in RAM.

Planned: the setup script writes the Caddyfile host blocks from `ADMIN_HOST`, `STORE_HOST` and `API_HOST`, so you do not edit the Caddyfile by hand.

## Step 5: Point your domain

Create DNS **A records** (and AAAA if the VPS has IPv6) to the VPS address:

| Name | Type | Value |
| --- | --- | --- |
| `admin.example.com` (same as `ADMIN_HOST`) | A | VPS IPv4 |
| `shop.example.com` (same as `STORE_HOST`) | A | VPS IPv4 |
| `api.example.com` (only once `API_HOST` is set) | A | VPS IPv4 |

Check before you continue, because Caddy needs the names to resolve to the VPS to get certificates:

```bash
dig +short admin.example.com
dig +short shop.example.com
```

If you use Cloudflare, set these records to "DNS only" for the first start so Caddy can complete the certificate challenge.

## Step 6: Start the stack

```bash
docker compose pull
docker compose up -d
docker compose ps
```

Start order is enforced by health checks: `postgres` must report healthy (`pg_isready`) before `api` starts, and Caddy starts only after `api` and `web` are healthy. Until migrations have run (step 7), `/api/v1/health/ready` reports not ready, which is expected.

Add `--profile storage` and/or `--profile observability` to the `up` command if you enabled them.

## Step 7: Run database migrations

```bash
docker compose run --rm migrate
```

The `migrate` container connects as `app_owner` through `MIGRATION_DATABASE_URL`, applies the Drizzle migrations (tables, row-level security policies, roles). The `tenant_domain` row for `STORE_HOST` is written in step 8, when the business is created. The running api and worker never hold `app_owner` credentials. See [../architecture/database.md](../architecture/database.md) and [../architecture/multi-tenancy.md](../architecture/multi-tenancy.md).

## Step 8: Create the first administrator

```bash
../scripts/create-admin.sh --email owner@example.com --name "Owner Name" --business "Shop Name"
# same as: docker compose run --rm api node dist/cli.js create-admin --email ... --name ... --business ...
```

The command creates the business and its owner in one transaction and prints a one-time link, valid for 1 hour, on `https://$ADMIN_HOST` where the owner sets a password. No password is printed or typed on the server. In a single-store install it runs once; a second run is refused. More staff are invited later from the dashboard.

## Step 9: Verify

```bash
curl -fsS https://admin.example.com/api/v1/health/ready    # expect HTTP 200
curl -fsS https://admin.example.com/api/v1/health/live     # expect HTTP 200
curl -sI https://shop.example.com | head -1                 # expect HTTP/2 200
```

Then:

1. Open `https://admin.example.com` and sign in with the administrator account.
2. Open `https://shop.example.com` and check the storefront loads with a valid certificate.
3. In the dashboard, send a test email (planned settings action) to confirm SMTP works.
4. Upload one product image to confirm object storage works.
5. Run the first backup by hand and check it appears in the off-site repository (see [backup-and-restore.md](backup-and-restore.md)).
6. Confirm the database is not reachable from outside: `nc -zv <VPS IP> 5432` from your own computer should fail.

An install counts as done only after step 5 succeeds, because a store with no working backup is not ready for real orders.

## Troubleshooting

| Symptom | Likely cause | What to check |
| --- | --- | --- |
| Browser shows a certificate error | DNS not pointing at the VPS yet, or port 80/443 blocked | `dig`, `ufw status`, `docker compose logs caddy` |
| Shop host returns no certificate, or the shop shows "not found" | `STORE_HOST` not in `tenant_domain`, so the TLS `ask` check and the store routes refuse it | Was `create-admin` run with this `STORE_HOST`? `docker compose logs api` warns about it |
| `/api/...` returns 404 on a host | Each host only forwards its own API paths (by design, fails closed) | Store calls must go to `/api/v1/store/*` on the shop host, dashboard calls to the admin host |
| `health/ready` not 200 | Database down or migrations not applied | `docker compose ps`, `docker compose run --rm migrate` |
| Emails not arriving | SMTP settings | `docker compose logs worker` |

Logs: `docker compose logs -f <service>`. Logs never include passwords, session tokens or sign-in codes (see [../security/threat-model.md](../security/threat-model.md)).

## Related

- [architecture.md](architecture.md): containers, networks, Caddyfile, hosts and cookies.
- [backup-and-restore.md](backup-and-restore.md): backups, restore and the monthly restore drill.
- [upgrades.md](upgrades.md): moving to a new release and rolling back.
