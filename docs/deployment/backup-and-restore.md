# Backup and restore

This page sets out how a self-hosted install backs up its database and uploaded files, how to restore them, and how restores are proven to work by a regular drill. It expands the "Backups and restore" part of [architecture.md](architecture.md). The rule behind all of it: a backup counts as working only after a restore from it has succeeded.

> **Status (19 Dec 2026, roadmap task 31).** Built: `backup.sh` (database dump with a row-count manifest, uploaded files, encrypted off-site copy, retention), `restore.sh` (database and uploaded files from one snapshot, with a report), and `restore-drill.sh`, which runs the whole path on one machine. The drill passed on 19 Dec 2026 (see [../operations/restore-log.md](../operations/restore-log.md)). Not built yet: the dashboard's "last successful backup" line and the failure email, a scheduled `restic check`, and append-only backup keys. Not yet run against a real off-site bucket or on a real VPS. `smoke-test-production.sh` drills install, upgrade, backup and restore of the same scripts as part of the release workflow. Nothing schedules the nightly backup for you; add the cron entry under [Schedule](#schedule).

## What is backed up

| Data | Where it lives | How it is backed up |
| --- | --- | --- |
| PostgreSQL database (all store data, staff and shopper accounts, orders, audit log) | `pgdata` volume | Nightly `pg_dump -Fc` with a manifest of row counts, then an encrypted restic snapshot off-site |
| Product images and uploads (`STORAGE_DRIVER=disk`) | `media` volume | Synced into the same off-site restic repository |
| Product images and uploads (`STORAGE_DRIVER=s3`) | your S3 bucket | **Not copied by `backup.sh`.** Turn on object versioning in the bucket |
| Configuration | `compose/.env`, `compose.yml`, `Caddyfile` | `.env` is **not** copied into the backup repository, because it holds `BACKUP_PASSWORD`, the key to the backups themselves. Keep a copy of `.env` in a password manager outside the server. `compose.yml` and the Caddyfile come from the release package. |
| TLS certificates | `caddy_data` volume | Not backed up; Caddy requests new ones after a restore |

Not backed up on purpose: container images (pulled again by tag), logs, caches.

## Backup design

- **Containers.** `backup` (the PostgreSQL image, for `pg_dump`) and `restic` run only when `backup.sh` or `restore.sh` starts them. `media-files` (no network, no secrets) puts uploaded files back during a restore and counts them in restore drills. `restic` and `media-files` mount `media` with `nocopy`; without it, a backup of a still-empty volume hands it to root and image uploads fail. An install that hit this is fixed with `docker compose run --rm --no-deps --user root --cap-add CHOWN --entrypoint chown api node:node /var/lib/storeforge/media`.
- **Database dump.** `pg_dump --format=custom --create` to the `backups` volume as `storeforge-<UTC time>.dump`, written to a `.partial` file, checked with `pg_restore --list`, then renamed. It connects as `app_backup`, a read-only role (`pg_read_all_data`, `BYPASSRLS`, at most 2 connections; see `packages/db/sql/000_roles.sql`), so the dump includes every store's rows despite `FORCE ROW LEVEL SECURITY`, and the store stays online.
- **Manifest.** Next to each dump, `storeforge-<UTC time>.manifest` records the release that made it, the dump's size and SHA-256, the PostgreSQL version, and row counts of the key tables (stores, staff accounts, products, variants, product images, customers, orders, order lines, payments, audit entries) and the newest order's time. The counts come from the same database snapshot as the dump (`pg_export_snapshot` and `pg_dump --snapshot`), so a restore must reproduce them exactly.
- **Encryption.** restic encrypts every snapshot on the server before upload (AES-256, key derived from `BACKUP_PASSWORD`). The storage provider only sees encrypted data.
- **Off-site copy.** restic copies `/backups` (dumps and manifests) and `/media` (uploaded files) as one snapshot to `BACKUP_REPOSITORY`, an S3-compatible bucket, so product images always come back with the rows that point at them. Use a different provider, or at least a different account, from the VPS host, so one compromised or closed account cannot take both the store and its backups. Where the provider supports it, give the server a key that can add data but not delete it (object lock or an append-only key) and run pruning with a separate key; this split is not automated yet. Uploads in an S3 bucket (`STORAGE_DRIVER=s3`) are not part of the snapshot.
- **Retention.** 14 daily and 8 weekly snapshots (`restic forget --keep-daily 14 --keep-weekly 8 --prune`, after each backup). Planned option: monthly snapshots for shops that need a longer history for accounting.
- **Local copy.** Dumps and manifests from the last `BACKUP_LOCAL_KEEP_DAYS` days (default 3) stay on the `backups` volume. They are not a backup on their own, because they die with the server. `upgrade.sh` also writes its pre-upgrade dump there when off-site backups are not set up.
- **Safety.** `backup.sh` refuses to run if the repository is missing or the password is wrong, instead of creating a new empty repository that would hide the mistake.
- **Monitoring (planned).** Each run should record its result where the dashboard can show "last successful backup" to the owner, and a failed run should email the owner. Until then, read the cron log, and run `backup.sh --check` (`restic check`) weekly.

### Schedule

Once, after filling in the `BACKUP_*` values in `compose/.env`, create the repository and take the first backup. Run these from the install folder:

```bash
./scripts/backup.sh --init
./scripts/backup.sh
```

Then add to root's crontab (`sudo crontab -e`), with your install folder. Cron uses the server's time zone; 02:30 is the low-traffic window for Nepal shops:

```
30 2 * * *  /opt/storeforge/scripts/backup.sh >>/var/log/storeforge-backup.log 2>&1
0 4 * * 0   /opt/storeforge/scripts/backup.sh --check >>/var/log/storeforge-backup.log 2>&1
```

### Setting up backups

1. Create a private bucket with an S3-compatible provider (another provider or account than the VPS) and a key for it.
2. In `compose/.env` fill in `BACKUP_REPOSITORY` (for example `s3:https://s3.eu-central-003.backblazeb2.com/my-backups/storeforge`), `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY` and `BACKUP_S3_REGION`. `BACKUP_PASSWORD` is generated by `install.sh`.
3. Copy `compose/.env` (at least `BACKUP_REPOSITORY`, `BACKUP_PASSWORD` and the bucket key) into a password manager outside the server. Without `BACKUP_PASSWORD` no backup can be read.
4. Create the repository once, run the first backup by hand, and add the cron line. From `compose/`:

```bash
../scripts/backup.sh --init       # create the encrypted repository (once)
../scripts/backup.sh              # run one backup now
../scripts/restore.sh --list      # list snapshots
../scripts/backup.sh --check      # verify the repository (weekly)
```

Run a backup by hand right after install (step 7 of [self-hosting.md](self-hosting.md)) and before every upgrade ([upgrades.md](upgrades.md)).

## Restore

`scripts/restore.sh <snapshot>` is the one supported restore path. `latest` picks the newest snapshot; `restore.sh --list` shows them all. It asks you to type `RESTORE` first. What it does:

1. Finds the newest dump in the snapshot (or the one you name as a second argument) and its manifest, and checks that the snapshot holds `/media`.
2. Copies the snapshot's uploaded files into a staging folder on the `media` volume while the shop still runs. If this fails, nothing has changed.
3. Stops `api` and `worker`, so nothing is written during the restore. Caddy and `web` keep running; shop pages show errors for the minute or so it takes.
4. Renames the current database to `storeforge_pre_restore_<time>`. It is kept until you remove it, so a bad restore can be undone.
5. Streams the dump from the repository into `pg_restore --create`, which recreates the database with its owners and grants. If this fails, the partial database is dropped, the old one renamed back, the staged files removed, and `api` and `worker` started again on the old data.
6. Swaps the uploaded files: the current ones move to `.pre-restore-<time>` on the `media` volume (kept, and never served, because only files the database names are served) and the staged ones take their place.
7. Runs `migrate`, which brings a dump taken on an older release up to the current schema.
8. Starts `api` and `worker`, waits until the api reports healthy, and prints a report: snapshot, dump, when the backup was made and by which release, how long the restore took, the number of uploaded files, and each row count next to the manifest's. It exits with code 3 if any count differs.

From `compose/`:

```bash
../scripts/restore.sh --list
../scripts/restore.sh latest
curl -fsS https://<admin host>/api/v1/health/ready
```

If step 6 or 7 fails, the database is already restored and `api` and `worker` stay stopped; the message names where the staged and the previous files are on the `media` volume (`.restore-incoming-<time>`, `.pre-restore-<time>`). Move them by hand if needed (`docker compose --profile backup run --rm media-files '...'`), fix the cause, run `docker compose run --rm migrate`, then `docker compose up -d`.

After a restore:

- Sign in to the dashboard and check the most recent orders against what the owner expects.
- Shopper and staff sessions issued after the snapshot no longer exist, so some people must sign in again. This is expected.
- Orders placed between the snapshot and the failure are lost. Recover them from order emails and payment records (bank statements for bank transfer, delivery partner records for cash on delivery), then re-enter them.
- When the shop works, remove the kept copies (the script prints both commands with the right names):

```bash
docker compose exec -u postgres postgres dropdb 'storeforge_pre_restore_<time>'
docker compose --profile backup run --rm media-files 'rm -rf /media/.pre-restore-<time>'
```

### Restore to a new server (disaster recovery)

When the VPS itself is lost:

1. Follow [self-hosting.md](self-hosting.md) steps 1 to 4 on a new VPS (prepare the server, install Docker, point the domain at it, download the same release package). Put the `.env` from the password manager in `compose/.env` and `chmod 600` it. The same `BACKUP_REPOSITORY` and `BACKUP_PASSWORD` are what make the old backups readable. Do **not** run `install.sh`: it would create a new business and owner.
2. Start only PostgreSQL, restore, then start everything. From `compose/`:

```bash
docker compose up -d --wait postgres
../scripts/restore.sh latest
docker compose up -d
```

3. Verify as in step 7 of [self-hosting.md](self-hosting.md). The owner signs in with the password they had; Caddy gets new certificates on the first visit. On a new server the empty database PostgreSQL created at start is the one kept as `storeforge_pre_restore_<time>`; drop it once the shop works.

Target: the store is back online well within two hours of starting on a ready server, losing at most one day of orders (one nightly backup). The restore itself took under 30 seconds in the drill on a small store; download time from the bucket grows with the number of images. If a shop cannot accept losing a day, it needs more frequent backups (a second cron line) or PostgreSQL WAL archiving; WAL archiving is not in the MVP.

## Restore drill (recovery test)

A backup that has never been restored is not trusted. The drill proves the whole path works.

`infrastructure/scripts/restore-drill.sh` (repository checkouts only) does it on one machine, with nothing leaving it:

1. Builds a release package and installs it with `install.sh` against locally built images (Caddy's local certificate authority instead of Let's Encrypt, as in the install smoke test).
2. Starts an S3-compatible server in its own container (`rclone serve s3`) as the off-site repository.
3. Puts real data in through the HTTP api: a product with an image, stock, a delivery zone and a cash-on-delivery order.
4. Runs `backup.sh --init` and `backup.sh`, and checks the manifest.
5. Checks that `restore.sh` refuses an unknown snapshot without changing anything.
6. **In-place restore:** adds a second order and a second image, restores the latest snapshot, and checks that the later order and image are gone, the earlier ones are back (the image byte for byte), every uploaded file matches its checksum from before the backup, and the replaced database and files were kept aside.
7. **Disaster recovery:** deletes every volume of the stack (database, files, local dumps, certificates), starts PostgreSQL on empty storage, restores, starts the stack, and checks over HTTPS: health, the owner signs in with the password set before the backup, the order opens, the product and its image are served unchanged, every file checksum matches, the row counts equal the manifest, and a new order can be placed.

```bash
docker build -f infrastructure/docker/Dockerfile.api -t storeforge-api:local .
docker build -f infrastructure/docker/Dockerfile.web -t storeforge-web:local .
infrastructure/scripts/restore-drill.sh            # add --keep to leave the stack running
```

It needs Docker with Compose v2, `curl`, `jq`, `openssl` and free ports 80 and 443, and it prints a summary to copy into the restore log.

For a store we operate, the drill also runs against its real backups:

- **When:** monthly for each install we operate, and before the release-and-pilot gate. Also run `restore-drill.sh` after any change to the backup scripts, the PostgreSQL major version or the restic version.
- **Where:** a scratch VPS (or a local machine), never the live server, with a read-only copy of the repository credentials where the provider allows it.
- **Steps:**
  1. Set up the scratch server as in "Restore to a new server" above, with the store's `.env` and throwaway hosts.
  2. Restore the most recent snapshot with `restore.sh latest`.
  3. Check: the report shows no count that differs from the manifest; `/api/v1/health/ready` returns 200; the latest order and a sample product with images open in the dashboard; one staff account can sign in; in multi mode, a cross-store isolation check still passes on the restored data.
  4. Write down how long the restore took and how old the snapshot was.
  5. Destroy the scratch server and its data.
- **Record:** append the result to [../operations/restore-log.md](../operations/restore-log.md) (date, release, snapshot id and age, restore duration, checks passed or failed, who ran it). A failed drill is fixed before the next release.

## Security notes

- `BACKUP_PASSWORD` and the bucket keys live only in `compose/.env` (mode 600) and the owner's password manager. Only the `restic` container receives them (checked in CI by `check-compose-credentials.sh`). They never appear in logs or in the dashboard.
- The `media-files` container that puts files back has no network and no secrets.
- Backups contain personal data (shopper names, phone numbers, addresses). Treat the backup bucket with the same care as the database: private bucket, separate account, keys with the least rights needed.
- Deleting a shopper on request must also be reflected in backups over time; with 14 daily and 8 weekly snapshots, a deleted record ages out of all backups within about two months. State this in the store's privacy notice.

## Related

- [architecture.md](architecture.md): the `backup`, `restic` and `media-files` containers, volumes and variables.
- [self-hosting.md](self-hosting.md): first install, including the first manual backup.
- [upgrades.md](upgrades.md): take a backup before every upgrade.
- [../operations/restore-log.md](../operations/restore-log.md): every drill's result.
