# Upgrades, migrations and rollback

This page describes how a self-hosted install moves to a new release, how database migrations are written so that upgrades are safe, how to roll back, and how releases are numbered. It expands the "Upgrades" part of [architecture.md](architecture.md).

> **Status (19 Dec 2026, roadmap task 32).** The release workflow, the release package (task 30), migrations on start, `scripts/upgrade.sh` and the release notes format are built. An upgrade between two locally built versions, with a new migration, data kept, a rollback and a second upgrade, passes end to end with `infrastructure/scripts/smoke-test-upgrade.sh`. No release has been cut yet, so no real server has been upgraded. The migration rules below apply from the first migration in Phase 1.

## Versioning

- Releases use semantic versioning: `MAJOR.MINOR.PATCH`.
  - **PATCH** (`1.4.2` to `1.4.3`): bug and security fixes only. No new settings, migrations only if a fix needs one.
  - **MINOR** (`1.4` to `1.5`): new features, additive migrations, new optional settings with safe defaults.
  - **MAJOR** (`1.x` to `2.0`): may need manual steps (a new required setting, a PostgreSQL major upgrade, removal of something deprecated). Release notes list every step.
- Pushing a tag `v1.4.2` from main runs the release workflow. It publishes the images to GitHub Container Registry tagged with the full version (`1.4.2`) and the commit (`sha-<commit>`). Installs pin the **full version** in `IMAGE_TAG`. There is deliberately no moving minor-line tag (`1.4`): automatic patch updates are not recommended for shops with live orders.
- The same run publishes a GitHub release with the deployment package `storeforge-1.4.2.tar.gz` (folders `compose/`, `caddy/`, `scripts/`, built by `infrastructure/scripts/package-release.sh`) and a `SHA256SUMS` file. A tag on a commit that is not on main is refused, and an existing release is never overwritten. Release notes are written by hand in `docs/releases/<version>.md` (format and workflow: [../releases/README.md](../releases/README.md)); the release page shows them and the package carries them as `RELEASE-NOTES.md`.
- Base images are pinned by digest, each image has an SBOM and a Trivy scan, so a release can be audited later.
- Release notes always state: migrations included (and whether any are not additive), new or changed `.env` variables, manual steps, and the oldest version you can upgrade from directly.

## Migrations on start

The `migrate` job is part of the normal stack. Every `docker compose up` runs it first, and api and worker start only after it has exited successfully (`depends_on: condition: service_completed_successfully` in `compose.yml`). So:

- A new image never serves against an old schema: change `IMAGE_TAG`, run `docker compose up -d`, and the migrations of the new image are applied before its api starts.
- If a migration fails, compose stops there. The api and worker that were running stay up on the old image, and the failed migration's transaction leaves the database as it was (all pending migrations run in one transaction).
- `migrate` applies only what is new, so running it again changes nothing. `docker compose run --rm migrate` still works on its own, and `install.sh`, `deploy.sh` and `restore.sh` keep calling it explicitly.

Before drizzle runs, the migrator (`packages/db/src/migrate.ts`) compares the image's migrations with what the database has applied and prints the plan:

| Situation | What happens |
| --- | --- |
| New migrations in the image | Listed (`2 migration(s) to apply: ...`), then applied |
| Nothing new | `database is up to date (last migration: ...)` |
| The database has migrations the image does not know (an older version after a rollback) | A warning, then nothing is applied; releases only add, so the older api works |
| A migration that has not run here is older than the newest applied one | **Refused, nothing applied.** drizzle on its own would skip it silently (it only applies migrations newer than the newest applied one), and the api would then fail against a schema without it. Happens when two branches with migrations merge in the "wrong" order after one already ran on a server. Fix: give the late migration a `when` in `meta/_journal.json` newer than every shipped migration |
| A shipped migration file was edited | A warning (rule 6 below forbids it) |

`docker compose run --rm migrate node dist/migrate.js --status` prints the plan of the image in `IMAGE_TAG` and changes nothing. `upgrade.sh` runs it after pulling, so you see what the upgrade will change before anything restarts.

## Upgrade steps

Each release is a folder `storeforge-<version>/` from the GitHub release (see [self-hosting.md](self-hosting.md), step 3). Upgrading means unpacking the new folder next to the one you run now and running its `upgrade.sh`:

```bash
cd ~
curl -fLO https://github.com/<owner>/storeforge/releases/download/v1.5.0/storeforge-1.5.0.tar.gz
curl -fLO https://github.com/<owner>/storeforge/releases/download/v1.5.0/SHA256SUMS
sha256sum -c SHA256SUMS
tar -xzf storeforge-1.5.0.tar.gz
less storeforge-1.5.0/RELEASE-NOTES.md     # read it, and the notes of any version you skip
storeforge-1.5.0/scripts/upgrade.sh --from ~/storeforge-1.4.3
```

`upgrade.sh`, stopping at the first problem:

1. Reads the new `VERSION` and `RELEASE-NOTES.md`, and the version you run now (`IMAGE_TAG` in the old `.env`). It refuses to go backwards, and refuses when your version is older than the notes' `upgrade_from` (upgrade through that version first; `--allow-version-skip` overrides this only when the notes say so).
2. Shows the notes' "Before you upgrade" and "Settings (.env)" sections, says whether the database changes are additive, and asks before going on (`--yes` for scripts).
3. Copies the old `compose/.env` (and any enabled `caddy/sites/*.caddy`) into the new folder, sets `IMAGE_TAG`, and appends any setting the new `.env.example` has that yours lacks. If a new setting needs a value of yours (a `change-me` or `example.com` placeholder), it stops and asks you to fill it in, then run it again. The old folder is never changed.
4. Takes a backup. With off-site backups set up (`BACKUP_REPOSITORY` filled in), it runs `scripts/backup.sh` and stops if that fails. Otherwise it writes a database dump, `storeforge-<time>-before-<version>.dump`, into the `backups` volume on this server (see [Restoring the pre-upgrade dump](#restoring-the-pre-upgrade-dump)). `--skip-backup` only if you have just taken one yourself.
5. Pulls the new images (`--no-pull` to use images already loaded) and prints the database changes they will apply (`migrate --status`). If the new release cannot migrate this database, it stops here with the old version still running.
6. Runs `docker compose up -d --wait`: migrations first, then api, worker, web and caddy are replaced and must become healthy within five minutes.
7. Prints how to go back.

From then on, run everything from the new folder (`docker compose`, the `backup.sh` cron line). Keep the old folder until the shop has run normally on the new version.

Running `upgrade.sh` again in the same folder is safe: it uses the `.env` already there and brings the stack up to date.

### By hand

The same steps without the script, for a repository checkout or when debugging:

```bash
cd ~/storeforge-1.4.3/compose
docker compose --profile backup run --rm -T backup \
  'pg_dump -Fc --create --no-password -f /backups/manual-before-1.5.0.dump -d "$BACKUP_DATABASE_URL"'
sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=1.5.0/' .env    # and add any new .env settings from the notes
docker compose pull
docker compose run --rm --no-deps migrate node dist/migrate.js --status
docker compose up -d --remove-orphans --wait      # runs migrate first
```

Migrations run while the old api is still serving. That is safe only because of the migration rules below.

## Release notes

Every release has hand-written notes in `docs/releases/<version>.md`; the format and the workflow for developers are in [../releases/README.md](../releases/README.md). In short: front matter with `version`, `date`, `upgrade_from` and `migrations` (`none`, `additive` or `not-additive`), then the sections "Before you upgrade", "Settings (.env)", "Database changes", "What's new" and "Fixes". Changes collect in `docs/releases/next.md` as they merge; at release time it is renamed to the version.

`infrastructure/scripts/check-release-notes.sh` checks the format and that every migration added since the last release is listed. CI runs it on every push, the release workflow runs it before any image is pushed (a tag without valid notes publishes nothing), the package carries the notes as `RELEASE-NOTES.md`, and the GitHub release page shows them. `upgrade.sh` reads `upgrade_from` and `migrations` from that file on every server.

## Migration rules (expand then contract)

These rules apply to every migration from Phase 1 on. Reviewers reject a migration that breaks them.

1. **A release only adds.** New tables, new nullable columns, columns with defaults, new indexes, new policies. The old api version must keep working against the new schema.
2. **Removal waits one release.** To rename or drop a column: release N adds the new column and writes both; release N+1 stops reading the old one; release N+2 drops it. The drop is listed in release notes as not additive.
3. **No destructive data changes in the same migration as schema changes.** Large backfills run as a worker job in batches, not inside `migrate`, so a big shop does not lock tables during the upgrade.
4. **Indexes on large tables** are created with `CREATE INDEX CONCURRENTLY` in a migration of their own.
5. **Row-level security travels with the schema.** Every new tenant table gets `ENABLE` and `FORCE ROW LEVEL SECURITY` and its permissive tenant policy in the same migration that creates it. The cross-tenant test suite runs against the migrated schema in CI. See [../architecture/multi-tenancy.md](../architecture/multi-tenancy.md).
6. **Migrations are generated by drizzle-kit 0.31.11, then reviewed by hand** and committed. Generated SQL is never edited after it has shipped in a release.
7. **A new migration is newer than every shipped one.** Its `when` in `meta/_journal.json` must be later than every migration already on main. After merging a branch whose migration was generated before another branch's, regenerate or bump its `when`. A test in `packages/db` checks the journal's order, and the migrator refuses to run a migration drizzle would skip (see [Migrations on start](#migrations-on-start)).
8. **Every migration is listed in the release notes** (`docs/releases/next.md` until the release); CI checks it.
9. **No down migrations.** Drizzle does not provide them, and they are rarely safe on real data. Recovery uses the rollback rules below or a restore.
10. **Every migration is tested on a copy of realistic data** (seeded test data in CI; for a release, also a restore of the pilot store's backup on a scratch server).

## Rolling back

Because migrations in a release are additive, the previous version still works with the new schema. Start the old folder again:

```bash
cd ~/storeforge-1.4.3/compose      # its .env still says IMAGE_TAG=1.4.3
docker compose up -d --remove-orphans --wait
```

`up` runs the old version's `migrate` job too. It finds migrations it does not know, warns, and changes nothing; the extra columns and tables stay and are ignored by the older version. To return to the new version afterwards, run its `upgrade.sh` again (or `docker compose up -d` in its folder).

Do not run the old folder's `upgrade.sh` to go back: it refuses to move to an older version.

When a version-only rollback is not enough (the release notes say `migrations: not-additive`, or data was damaged), restore the backup taken before the upgrade: with off-site backups, `scripts/restore.sh`, which puts back the database and the uploaded files (see [backup-and-restore.md](backup-and-restore.md)); otherwise the pre-upgrade dump below. Orders taken since that backup must then be re-entered, which is why the backup is taken right before upgrading.

### Restoring the pre-upgrade dump

When off-site backups are not set up, `upgrade.sh` leaves a dump in the `backups` volume. It stays on this server only and the nightly backup removes it after `BACKUP_LOCAL_KEEP_DAYS` (default 3). To restore it, from the **old** release folder:

```bash
cd ~/storeforge-1.4.3/compose
docker compose --profile backup run --rm -T --entrypoint ls backup -l /backups   # find the file
docker compose stop api worker web caddy
# Keep the current database under another name; nothing is dropped.
docker compose exec -T -u postgres postgres \
  psql -v ON_ERROR_STOP=1 -c 'ALTER DATABASE storeforge RENAME TO storeforge_before_restore'
docker compose --profile backup run --rm -T --entrypoint cat backup \
  /backups/storeforge-20270105T101500Z-before-1.5.0.dump |
  docker compose exec -T -u postgres postgres pg_restore --create --exit-on-error -d postgres
docker compose up -d --remove-orphans --wait
```

Use your `POSTGRES_DB` in place of `storeforge` if you changed it. When the shop works again, drop the old copy: `docker compose exec -T -u postgres postgres psql -c 'DROP DATABASE storeforge_before_restore'`.

## PostgreSQL major upgrades

The stack launches on PostgreSQL 18 and plans to move to 19 after its first minor releases. A major version change is never done by changing the image tag alone, because the data directory format changes. Planned procedure, shipped with the release that changes it:

1. Take a backup.
2. Dump with the old server, start the new major version on a new volume, restore the dump, run `migrate`.
3. Keep the old `pgdata` volume until the store has run normally for a week.

This is rehearsed in a restore drill before it is offered to customers.

## Upgrading the platform's own dependencies

For developers, not store owners. Significant dependencies are pinned to exact versions (see [../development/dependencies.md](../development/dependencies.md)). Upgrading one is a pull request of its own with the full test suite, never part of a feature change. Upgrades with known risk:

- **Better Auth** moves fast (1.7.0 in August 2026, 1.7.30 in December, 1.8 in beta). Every upgrade reruns the auth test suite, including the three patches we own (Issue 4 in the Phase 0 proposal).
- **Drizzle** stays on 0.45.4 until 1.0 is final; the move is one planned task of about 1 to 2 days.
- **Node, PostgreSQL, Caddy base images** are pinned by digest and updated deliberately.

## Related

- [architecture.md](architecture.md): images, tags and the `migrate` container.
- [../releases/README.md](../releases/README.md): writing release notes and cutting a release.
- [backup-and-restore.md](backup-and-restore.md): backups before upgrades and restores when rollback is not enough.
- [../architecture/database.md](../architecture/database.md): schema and migration tooling.
