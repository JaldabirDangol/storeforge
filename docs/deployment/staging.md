# Staging deploy from CI

Roadmap task 15: every commit on `main` that passes CI is deployed to one staging VPS. This page says how the workflow works, how to prepare the server, and which GitHub settings it needs. It is written for the repository owner.

> Status: the workflow (`.github/workflows/deploy-staging.yml`) and the server script (`infrastructure/scripts/deploy.sh`) exist and pass actionlint and shellcheck. They have not run yet: there is no staging server and none of the secrets below exist. The Phase 1b gate ("deploy staging from CI") is met only after a real run.

## How it works

1. CI (`ci.yml`) finishes on a push to `main`. If it passed, `deploy-staging.yml` starts (`workflow_run`). It can also be started by hand on `main` (Actions > Deploy staging > Run workflow). Pull requests and forks never deploy.
2. **images job**: builds `storeforge-api` and `storeforge-web` from the exact commit CI tested and pushes them to GitHub Container Registry as `ghcr.io/<owner>/storeforge-{api,web}:sha-<commit>` (and the moving tag `staging`). It uses the workflow's own `GITHUB_TOKEN`; no registry secret is needed.
3. **deploy job** (GitHub environment `staging`):
   - connects over SSH with a key from the environment's secrets and a pinned host key (no trust-on-first-use);
   - copies `infrastructure/` and `packages/db/sql/` at that commit to the deploy path with `rsync --delete`, never touching the server's `infrastructure/compose/.env` or any `infrastructure/caddy/sites/*.caddy` it enables;
   - logs the server in to `ghcr.io` with the job's short-lived token, runs `infrastructure/scripts/deploy.sh <owner> sha-<commit>`, and always logs it out again;
   - `deploy.sh` writes `IMAGE_OWNER` and `IMAGE_TAG` into `.env`, then pulls, runs `docker compose run --rm migrate`, and `docker compose up -d --wait` (the [upgrade steps](upgrades.md)); it stops at the first failure;
   - checks `https://<STAGING_ADMIN_HOST>/api/v1/health/ready` for up to two minutes.

Only one staging deploy runs at a time; a newer one waits.

## Prepare the server (once)

Follow [self-hosting.md](self-hosting.md) steps 1, 2 and 5 (VPS hardening, Docker, DNS), with these differences:

1. Create a deploy user that can run Docker, and a deploy path it owns:
   ```sh
   sudo adduser --disabled-password deploy
   sudo usermod -aG docker deploy
   sudo install -d -o deploy -g deploy /opt/storeforge
   sudo apt-get install -y rsync
   ```
   Membership of the `docker` group is root-equivalent on that server; use a server that holds staging only.
2. Make an SSH key pair for CI only (on your machine), and allow it for the deploy user:
   ```sh
   ssh-keygen -t ed25519 -N '' -C storeforge-staging-ci -f storeforge-staging-ci
   # append storeforge-staging-ci.pub to /home/deploy/.ssh/authorized_keys on the server
   ```
3. Record the server's host key from a trusted connection (for example the provider's console, or your own first login after checking the fingerprint):
   ```sh
   ssh-keyscan -p 22 staging.example.com   # compare with: ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub on the server
   ```
4. Create `/opt/storeforge/infrastructure/compose/.env` from `.env.example` (`chmod 600`, owned by `deploy`) with staging-only values: staging hosts (for example `ADMIN_HOST=admin.staging.example.com`, `STORE_HOST=shop.staging.example.com`), `ACME_EMAIL` (the Let's Encrypt contact address, required since task 30), fresh passwords and secrets made with `openssl rand -hex 32`, and a staging bucket or the `storage` profile (`COMPOSE_PROFILES=storage` in `.env`). Never reuse a production secret. `IMAGE_OWNER` and `IMAGE_TAG` are filled in by every deploy.
5. Staging holds sample data only; never restore a production backup onto it.

The first deploy copies the files and starts the stack; PostgreSQL runs the role setup on its first start, then the migrate job applies the migrations.

## GitHub settings the owner creates

Repository settings > Environments > New environment `staging`:

- **Deployment branches and tags**: selected branches, `main` only.
- Optional: required reviewers, if a deploy should wait for approval.

Environment secrets (`staging`):

| Secret | Value |
| --- | --- |
| `STAGING_SSH_HOST` | Server hostname or IP address |
| `STAGING_SSH_USER` | `deploy` |
| `STAGING_SSH_PRIVATE_KEY` | The whole private key file `storeforge-staging-ci` |
| `STAGING_SSH_KNOWN_HOSTS` | The checked `ssh-keyscan` output line(s) for that host |

Environment variables (`staging`, not secret):

| Variable | Value | Default |
| --- | --- | --- |
| `STAGING_ADMIN_HOST` | Dashboard host of staging, for example `admin.staging.example.com` (health check and environment URL) | required |
| `STAGING_SSH_PORT` | SSH port | `22` |
| `STAGING_DEPLOY_PATH` | Deploy path on the server | `/opt/storeforge` |

Also check: Settings > Actions > General > Workflow permissions can stay "Read repository contents"; the workflow asks for `packages: write` (images job) and `packages: read` (deploy job) itself. After the first push, the two packages appear under the owner's Packages; if they are private, the deploy job's token can still pull them because they are linked to this repository.

## Rolling back

Run `infrastructure/scripts/deploy.sh <owner> sha-<older commit>` on the server, or re-run an older successful "Deploy staging" run. Migrations are not reversed; they follow the expand-then-contract rules in [upgrades.md](upgrades.md), so the previous release still runs on the newer schema.

## Related

- [Development workflow: CI pipeline](../development/workflow.md#ci-pipeline-github-actions)
- [Self-hosting](self-hosting.md), [upgrades](upgrades.md), [deployment architecture](architecture.md)
