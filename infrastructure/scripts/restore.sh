#!/usr/bin/env bash
# storeforge restore from an off-site restic snapshot (architecture section 11).
#
#   infrastructure/scripts/restore.sh <snapshot-id|latest> [dump-file-name]
#   infrastructure/scripts/restore.sh --list          list snapshots
#
# Steps:
#   1. Finds the newest storeforge-*.dump in the snapshot (or the named one).
#   2. Stops api and worker so nothing writes during the restore.
#   3. Renames the current database to <db>_pre_restore_<timestamp>. Nothing is
#      dropped: the old database stays until you remove it yourself.
#   4. Streams the dump from restic into pg_restore --create, which recreates the
#      database under its original name, with its owners and grants. The database
#      roles must already exist (the postgres init script creates them on a new
#      server from packages/db/sql).
#   5. Copies the uploaded files in the snapshot (/media) back into the media volume.
#      Files added since the snapshot are left in place; nothing is deleted.
#   6. Runs the migrate job, so a restore of an older release comes up to date.
#   7. Starts api and worker, waits until they are healthy and prints row counts.
# If step 4 fails, the half-restored database is dropped and the old one is
# renamed back, then api and worker are started on it.
#
# Asks for confirmation; set STOREFORGE_RESTORE_YES=1 to skip it (restore drills).
# Settings come from the .env next to compose.yml. Override the compose file with
# STOREFORGE_COMPOSE_FILE.

# -E: the ERR trap below also fires inside functions.
set -Eeuo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
compose_file="${STOREFORGE_COMPOSE_FILE:-$script_dir/../compose/compose.yml}"

log() { printf '%s restore: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() {
  log "ERROR: $*"
  exit 1
}

[[ -f "$compose_file" ]] || die "compose file not found: $compose_file"

compose_files=(-f "$compose_file")
# Testing only: one more compose file layered on top (smoke-test-production.sh).
if [[ -n "${COMPOSE_EXTRA_FILE:-}" ]]; then compose_files+=(-f "$COMPOSE_EXTRA_FILE"); fi
dc() { docker compose "${compose_files[@]}" --profile backup "$@"; }
restic_run() { dc run --rm -T restic "$@"; }
# psql as the superuser over the container's local socket (peer authentication).
psql_admin() { dc exec -T -u postgres postgres psql --no-psqlrc -v ON_ERROR_STOP=1 -d postgres "$@"; }

case "${1:-}" in
  '' | -h | --help)
    sed -n '2,/^$/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
    exit 0
    ;;
  --list)
    restic_run snapshots --host storeforge --tag storeforge
    exit 0
    ;;
esac

snapshot="$1"
dump_name="${2:-}"

[[ "$snapshot" =~ ^(latest|[0-9a-f]{8,64})$ ]] || die "snapshot must be 'latest' or a snapshot id, got: $snapshot"
if [[ -n "$dump_name" && ! "$dump_name" =~ ^storeforge-[0-9]{8}T[0-9]{6}Z\.dump$ ]]; then
  die "dump file name must look like storeforge-20261217T023000Z.dump, got: $dump_name"
fi

# Pin "latest" to one id now, so a nightly backup that runs meanwhile cannot make
# the database and the files come from different snapshots.
if [[ "$snapshot" == latest ]]; then
  snapshot="$(restic_run snapshots latest --host storeforge --tag storeforge --json |
    sed -n 's/.*"short_id":"\([0-9a-f]*\)".*/\1/p')"
  [[ -n "$snapshot" ]] || die "the repository has no storeforge snapshot"
fi

if [[ -z "$dump_name" ]]; then
  log "looking for the newest dump in snapshot $snapshot"
  dump_name="$(restic_run ls --host storeforge "$snapshot" /backups |
    sed -n 's#^/backups/\(storeforge-[0-9]\{8\}T[0-9]\{6\}Z\.dump\)$#\1#p' | sort | tail -n 1)"
  [[ -n "$dump_name" ]] || die "no storeforge-*.dump found in snapshot $snapshot"
fi

# shellcheck disable=SC2016 # POSTGRES_DB expands inside the container
db_name="$(dc exec -T postgres sh -c 'printf %s "$POSTGRES_DB"')"
[[ "$db_name" =~ ^[a-z_][a-z0-9_]{0,40}$ ]] || die "unexpected database name: '$db_name'"
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
old_db="${db_name}_pre_restore_${timestamp}"

cat >&2 <<EOF

  Restore database '$db_name' from snapshot '$snapshot', file '$dump_name'.
  api and worker stop during the restore. The current database is kept as
  '$old_db' and is not deleted.

EOF
if [[ "${STOREFORGE_RESTORE_YES:-}" != "1" ]]; then
  read -r -p "Type RESTORE to continue: " answer
  [[ "$answer" == "RESTORE" ]] || die "cancelled"
fi

log "stopping api and worker"
dc stop api worker

renamed=0
restart_services() {
  log "starting api and worker"
  dc up -d api worker
}
rollback() {
  log "restore failed; rolling back"
  if [[ "$renamed" -eq 1 ]]; then
    # Only reached after the rename succeeded, so this database is the partial restore.
    psql_admin -v db="$db_name" -v old="$old_db" <<'SQL' || log "rollback failed; the previous database is still named '$old_db'"
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'db' AND pid <> pg_backend_pid();
SELECT format('DROP DATABASE IF EXISTS %I', :'db') \gexec
SELECT format('ALTER DATABASE %I RENAME TO %I', :'old', :'db') \gexec
SQL
  fi
  restart_services || true
}
trap rollback ERR

log "renaming '$db_name' to '$old_db'"
psql_admin -v db="$db_name" -v old="$old_db" <<'SQL'
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'db' AND pid <> pg_backend_pid();
SELECT format('ALTER DATABASE %I RENAME TO %I', :'db', :'old') \gexec
SQL
renamed=1

log "restoring '$dump_name' into a fresh '$db_name'"
restic_run dump --host storeforge "$snapshot" "/backups/$dump_name" |
  dc exec -T -u postgres postgres pg_restore --create --exit-on-error --dbname=postgres

trap - ERR

log "restoring uploaded files"
if ! dc run --rm -T restore-media restore "$snapshot:/media" --host storeforge --target /restore-media; then
  die "the database is restored but the uploaded files are not. api and worker are stopped. Fix the cause, run the restore-media step in docs/deployment/backup-and-restore.md, then 'docker compose up -d'."
fi

log "running migrations"
if ! dc --profile tools run --rm migrate; then
  die "migrations failed. The restored '$db_name' is in place, the previous database is '$old_db', and api and worker are stopped. Fix the cause, run 'docker compose run --rm migrate', then 'docker compose up -d'."
fi

log "starting api and worker"
dc up -d --wait --wait-timeout 240 api worker

log "restored snapshot $snapshot, file $dump_name; check these against what you expect:"
psql_admin -d "$db_name" -At -F ': ' >&2 <<'SQL'
SELECT 'businesses', count(*) FROM app.organization;
SELECT 'products', count(*) FROM app.product;
SELECT 'orders', count(*) FROM app."order";
SELECT 'customers', count(*) FROM app.customer;
SELECT 'latest order', coalesce(max(created_at)::text, 'none') FROM app."order";
SQL
log "done. When the shop works, remove the old database yourself:"
log "  docker compose exec -u postgres postgres dropdb '$old_db'"
