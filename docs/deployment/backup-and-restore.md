# Backup and restore

This page sets out how a self-hosted install backs up its database and files, how to restore them, and how restores are proven to work by a regular drill. It expands the "Backups and restore" part of [architecture.md](architecture.md). The rule behind all of it: a backup counts as working only after a restore from it has succeeded.

> **Status (19 Dec 2026, roadmap task 31).** `scripts/backup.sh` and `scripts/restore.sh` are built, and `infrastructure/scripts/smoke-test-production.sh` drills both on one machine against a restic repository in a local folder. Not yet done: a restore from a real off-site bucket onto a separate VPS (the Phase 3 gate), and the items marked "Planned" below. Nothing schedules the nightly backup for you; add the cron entry under [Schedule](#schedule).

## What is backed up

| Data | Where it lives | How it is backed up |
| --- | --- | --- |
| PostgreSQL database (all store data, staff and shopper accounts, orders, audit log) | `pgdata` volume | Nightly `pg_dump -Fc`, then encrypted restic snapshot off-site |
| Product images and uploads, external bucket (default) | Customer's R2, B2 or S3 bucket | Synced into the same off-site restic repository |
| Product images and uploads (`STORAGE_DRIVER=disk`) | `media` volume | Synced into the same off-site restic repository |
| Product images and uploads (`STORAGE_DRIVER=s3`) | your S3 bucket | **Not copied by `backup.sh`.** Turn on object versioning in the bucket |
| Configuration | `.env`, `compose.yml`, `Caddyfile` | `.env` is **not** copied into the backup repository by default because it holds the backup password itself. Keep a copy of `.env` in a password manager. |
| TLS certificates | `caddy_data` volume | Not backed up; Caddy requests new ones after a restore |

Not backed up on purpose: container images (pulled again by tag), logs, caches.

## Backup design

- **Containers.** `backup` (the PostgreSQL image, for `pg_dump`) and `restic` run only when `backup.sh` or `restore.sh` starts them. `restore-media` is the same restic image with the `media` volume writable, used only by restores. Both mount `media` with `nocopy`; without it, a backup of a still-empty volume hands it to root and image uploads fail. An install that hit this is fixed with `docker compose run --rm --no-deps --user root --cap-add CHOWN --entrypoint chown api node:node /var/lib/storeforge/media`.
- **Database dump.** `pg_dump -Fc` (custom format, compressed) to the `backups` volume. It runs against a consistent snapshot, so the store stays online. The dump connects as `app_backup`, a read-only role exempt from row policies so that every store's rows are included.
- **Encryption.** restic encrypts every snapshot on the VPS before upload (AES-256, key derived from `BACKUP_PASSWORD`). The storage provider only sees encrypted data.
- **Off-site copy.** restic pushes to `BACKUP_REPOSITORY`, an S3-compatible bucket. Use a different provider or at least a different account from the image bucket and the VPS host, so one compromised or closed account cannot take both the store and its backups. The backup bucket's access key should allow writing new data but not deleting old snapshots where the provider supports it (object lock or an append-only key); pruning then runs with a separate key.
- **Files.** The `media` volume is synced into the same repository after the database dump, so product images come back with the data that references them.
- **Retention.** 14 daily and 8 weekly snapshots (`restic forget --keep-daily 14 --keep-weekly 8 --prune`). Planned option: add monthly snapshots for shops that need a longer history for accounting.
- **Local copy.** The last dump stays on the `backups` volume for fast restores. It is not a backup on its own, because it dies with the VPS.
- **Monitoring.** Planned: a "last successful backup" line in the dashboard and an email to the owner when a run fails. Until then, read the cron log.

### Schedule

Once, after filling in the `BACKUP_*` values in `compose/.env`, create the repository and take the first backup. Run these from the install folder:

```bash
./scripts/backup.sh --init
./scripts/backup.sh
```

Then add to root's crontab (`sudo crontab -e`), with your install folder. Cron uses the server's time zone:

```
30 2 * * *  /opt/storeforge/scripts/backup.sh >>/var/log/storeforge-backup.log 2>&1
0 4 * * 0   /opt/storeforge/scripts/backup.sh --check >>/var/log/storeforge-backup.log 2>&1
```

### Manual backup

```bash
./scripts/backup.sh          # run one backup now
./scripts/restore.sh --list  # list snapshots
```

Run one by hand right after install (step 7 of [self-hosting.md](self-hosting.md)) and before every upgrade ([upgrades.md](upgrades.md)).

## Restore

`scripts/restore.sh <snapshot-id|latest>` is the one supported restore path. It:

1. Takes the newest database dump in the snapshot and asks you to type `RESTORE`.
2. Stops `api` and `worker`, so no orders are written during the restore. The shop and dashboard show errors until step 7.
3. Renames the current database to `<name>_pre_restore_<time>`. It is kept until you drop it, so a bad restore can be undone.
4. Restores the dump into a fresh database. If this fails, the old database is renamed back.
5. Copies the snapshot's uploaded files into the `media` volume. Files added since the snapshot stay; nothing is deleted.
6. Runs `migrate`, which brings a dump from an older release up to the current schema.
7. Starts `api` and `worker`, waits until they are healthy and prints row counts and the latest order time.

```bash
./scripts/restore.sh --list
./scripts/restore.sh <snapshot-id>
curl -fsS https://<admin host>/api/v1/health/ready
```

If step 5 fails, the database is already restored and `api` and `worker` stay stopped. Fix the cause, then from `compose/`:

```bash
docker compose --profile backup run --rm restore-media restore <snapshot-id>:/media --host storeforge --target /restore-media
docker compose up -d
```

After a restore:

- Sign in to the dashboard and check the most recent orders against what the owner expects.
- Shopper and staff sessions issued after the snapshot no longer exist, so some people must sign in again. This is expected.
- Orders placed between the snapshot and the failure are lost. Recover them from order emails and payment records (bank statements for bank transfer, delivery partner records for cash on delivery), then re-enter them.

### Restore to a new server (disaster recovery)

When the VPS itself is lost:

1. On a new VPS, follow [self-hosting.md](self-hosting.md) up to unpacking the release, but do **not** run `install.sh`.
2. Copy your saved `.env` to `compose/.env` (`chmod 600`). The same `BACKUP_REPOSITORY` and `BACKUP_PASSWORD` are what make the old backups readable.
3. Point DNS at the new VPS address.
4. From the install folder:

   ```bash
   (cd compose && docker compose up -d --wait postgres)
   ./scripts/restore.sh latest
   (cd compose && docker compose up -d --wait)
   ```

5. Verify as above. Do **not** run `create-admin`; the restored database already has the owner account.

Target, to confirm on a real server: the store is back online within about two hours of starting, losing at most one day of orders (one nightly backup). If a shop cannot accept losing a day, it needs more frequent dumps or PostgreSQL WAL archiving; that is not in the MVP.

## Restore drill (recovery test)

A backup that has never been restored is not trusted. The drill proves the whole path works.

- **When:** monthly for each install we operate, and before the release-and-pilot gate. Also after any change to the backup scripts, the PostgreSQL major version or the restic version.
- **Where:** a scratch VPS (or a local machine), never the live server. It uses a read-only copy of the repository credentials where possible.
- **Steps:**
  1. Create the scratch server and install the stack from the current release (steps 1 to 4 of [self-hosting.md](self-hosting.md)), with throwaway hosts.
  2. Restore the most recent snapshot with `scripts/restore.sh`.
  3. Check: `/api/v1/health/ready` returns 200; row counts match the backup report; the latest order and a sample product with images open in the dashboard; one staff account can sign in; a cross-store isolation check still passes on the restored data (multi mode).
  4. Write down how long the restore took and how old the snapshot was.
  5. Destroy the scratch server and its data.
- **Record:** append the result to `docs/operations/restore-log.md` (date, release version, snapshot id and age, restore duration, checks passed or failed, who ran it). A failed drill is fixed before the next release.

## Security notes

- `BACKUP_PASSWORD` and the repository keys live only in `.env` (mode 600) and the owner's password manager. They never appear in logs or in the dashboard.
- Backups contain personal data (shopper names, phone numbers, addresses). Treat the backup bucket with the same care as the database: private bucket, separate account, keys with the least rights needed.
- Deleting a shopper on request must also be reflected in backups over time; with 14 daily and 8 weekly snapshots, a deleted record ages out of all backups within about two months. State this in the store's privacy notice.

## Related

- [architecture.md](architecture.md): the `backup` service, volumes and variables.
- [self-hosting.md](self-hosting.md): first install, including the first manual backup.
- [upgrades.md](upgrades.md): take a backup before every upgrade.
