# Backup and restore

This page sets out how a self-hosted install backs up its database and files, how to restore them, and how restores are proven to work by a regular drill. It expands the "Backups and restore" part of [architecture.md](architecture.md). The rule behind all of it: a backup counts as working only after a restore from it has succeeded.

> **Planned — the deployment package is built in Phase 5; commands may change.**
> Status: not built yet. The backup and restore scripts and the restore drill are roadmap task 31 (2 days, release-and-pilot phase, see [../roadmap/roadmap.md](../roadmap/roadmap.md)). That phase's gate requires a successful restore drill.

## What is backed up

| Data | Where it lives | How it is backed up |
| --- | --- | --- |
| PostgreSQL database (all store data, staff and shopper accounts, orders, audit log) | `pgdata` volume | Nightly `pg_dump -Fc`, then encrypted restic snapshot off-site |
| Product images and uploads, external bucket (default) | Customer's R2, B2 or S3 bucket | Synced into the same off-site restic repository |
| Product images and uploads, bundled MinIO (`storage` profile) | `minio_data` volume | Synced into the same off-site restic repository |
| Configuration | `.env`, `compose.yml`, `Caddyfile` | `.env` is **not** copied into the backup repository by default because it holds the backup password itself. Keep a copy of `.env` in a password manager. |
| TLS certificates | `caddy_data` volume | Not backed up; Caddy requests new ones after a restore |

Not backed up on purpose: container images (pulled again by tag), logs, caches.

## Backup design

- **Schedule.** The `backup` container (a small image with `pg_dump` and restic) runs nightly. Planned default: 02:00 in the server's time zone, configurable. For Nepal shops, that is the low-traffic window.
- **Database dump.** `pg_dump -Fc` (custom format, compressed) to the `backups` volume. It runs against a consistent snapshot, so the store stays online. Planned: the dump connects with a dedicated read-only backup role, not `app_owner`. Because row-level security uses `FORCE ROW LEVEL SECURITY`, that role must be exempt from row policies for the dump to include every store's rows; this needs testing in Phase 1 alongside the RLS suite.
- **Encryption.** restic encrypts every snapshot on the VPS before upload (AES-256, key derived from `BACKUP_PASSWORD`). The storage provider only sees encrypted data.
- **Off-site copy.** restic pushes to `BACKUP_REPOSITORY`, an S3-compatible bucket. Use a different provider or at least a different account from the image bucket and the VPS host, so one compromised or closed account cannot take both the store and its backups. The backup bucket's access key should allow writing new data but not deleting old snapshots where the provider supports it (object lock or an append-only key); pruning then runs with a separate key.
- **Files.** The object storage bucket (or `minio_data`) is synced into the same repository after the database dump, so product images come back with the data that references them.
- **Retention.** 14 daily and 8 weekly snapshots (`restic forget --keep-daily 14 --keep-weekly 8 --prune`). Planned option: add monthly snapshots for shops that need a longer history for accounting.
- **Local copy.** The last dump stays on the `backups` volume for fast restores. It is not a backup on its own, because it dies with the VPS.
- **Monitoring.** Planned: each run writes its result (time, size, snapshot id, success or failure) where the dashboard can show "last successful backup" to the store owner, and a failed run sends an email to the owner address. `restic check` runs weekly to verify the repository.

### Manual backup

```bash
docker compose run --rm backup /scripts/backup.sh        # run one backup now
docker compose run --rm backup restic snapshots          # list snapshots
```

Run one by hand right after install (step 9 of [self-hosting.md](self-hosting.md)) and before every upgrade ([upgrades.md](upgrades.md)).

## Restore

`scripts/restore.sh <snapshot>` is the one supported restore path. Planned steps it performs:

1. Ask for confirmation, showing the snapshot id and date and that the current data will be replaced.
2. Stop `api` and `worker`, so no orders are written during the restore. Caddy and `web` keep serving a maintenance response.
3. Fetch the snapshot from `BACKUP_REPOSITORY` with `BACKUP_PASSWORD`.
4. Restore into a **fresh database** with `pg_restore`, not over the live one. The old database is renamed and kept until the owner removes it, so a bad restore can be undone.
5. Restore files to the object storage bucket (or `minio_data`).
6. Run `migrate`, which brings a dump taken on an older release up to the current schema.
7. Start `api` and `worker` and wait for `/api/v1/health/ready` to return 200.
8. Print a short report: snapshot restored, row counts for key tables (stores, products, orders, customers), latest order time.

```bash
docker compose run --rm backup restic snapshots     # pick a snapshot id
./scripts/restore.sh <snapshot>
curl -fsS https://<admin host>/api/v1/health/ready
```

After a restore:

- Sign in to the dashboard and check the most recent orders against what the owner expects.
- Shopper and staff sessions issued after the snapshot no longer exist, so some people must sign in again. This is expected.
- Orders placed between the snapshot and the failure are lost. Recover them from order emails and payment records (bank statements for bank transfer, delivery partner records for cash on delivery), then re-enter them.

### Restore to a new server (disaster recovery)

When the VPS itself is lost:

1. Follow [self-hosting.md](self-hosting.md) steps 1 to 4 on a new VPS, with the same `.env` (from the password manager copy). The same `BACKUP_REPOSITORY` and `BACKUP_PASSWORD` are what make the old backups readable.
2. Point DNS at the new VPS address (step 5).
3. Start only `postgres` and `backup`, then run `./scripts/restore.sh <snapshot>`.
4. Start the full stack and verify as in step 9. Do **not** run `create-admin`; the restored database already has the owner account.

Target, to confirm by the drill: the store is back online within about two hours of starting, losing at most one day of orders (one nightly backup). If a shop cannot accept losing a day, it needs more frequent dumps or PostgreSQL WAL archiving; that is not in the MVP.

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
