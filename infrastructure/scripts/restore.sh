#!/usr/bin/env bash
# storeforge restore from an off-site restic snapshot (architecture section 11).
#
#   infrastructure/scripts/restore.sh <snapshot-id|latest> [dump-file-name]
#   infrastructure/scripts/restore.sh --list          list snapshots
#
# Restores the database and the uploaded files (media volume) from one snapshot, so
# product images come back with the rows that point at them. Steps:
#   1. Finds the newest storeforge-*.dump in the snapshot (or the named one) and its
#      manifest (row counts taken when the dump was made).
#   2. Copies the snapshot's /media into a staging folder on the media volume while the
#      shop is still running. Nothing live changes yet; a failure here stops the restore.
#   3. Stops api and worker so nothing writes during the restore.
#   4. Renames the current database to <db>_pre_restore_<timestamp>. Nothing is
#      dropped: the old database stays until you remove it yourself.
#   5. Streams the dump from restic into pg_restore --create, which recreates the
#      database under its original name, with its owners and grants. The database
#      roles must already exist (the postgres init script creates them on a new
#      server from packages/db/sql).
#   6. Swaps the uploaded files: the current ones move to .pre-restore-<timestamp> on the
#      media volume (kept, never served: only files the database names are served) and
#      the staged ones take their place.
#   7. Runs the migrate job, so a restore of an older release comes up to date.
#   8. Starts api and worker, waits until the api reports healthy, and prints a report:
#      row counts of the restored database next to the manifest's, and the newest order.
# If step 5 fails, the half-restored database is dropped, the old one is renamed back,
# the staged files are removed, and api and worker are started on the old data.
#
# On a new server (disaster recovery), start only postgres first
# (docker compose up -d postgres), run this script, then docker compose up -d.
#
# Asks for confirmation; set STOREFORGE_RESTORE_YES=1 to skip it (restore drills).
# Settings come from the .env next to compose.yml. Override the compose file with
# STOREFORGE_COMPOSE_FILE. Exit codes: 0 restored and the counts match the manifest,
# 1 failed, 3 restored but the counts differ from the manifest (check the report).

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
# Testing only (restore-drill.sh, smoke-test-production.sh): one more compose file layered on top.
if [[ -n "${COMPOSE_EXTRA_FILE:-}" ]]; then compose_files+=(-f "$COMPOSE_EXTRA_FILE"); fi
dc() { docker compose "${compose_files[@]}" --profile backup "$@"; }
restic_run() { dc run --rm -T restic "$@"; }
media_run() { dc run --rm -T media-files "$@"; }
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

running_services="$(dc ps --status running --services 2>/dev/null || true)"
grep -qx postgres <<<"$running_services" ||
  die "postgres is not running; start it first: docker compose up -d postgres"

listing="$(restic_run ls --host storeforge "$snapshot" /backups /media)" ||
  die "could not read snapshot $snapshot (check BACKUP_* in .env and the snapshot id: $0 --list)"
if [[ -z "$dump_name" ]]; then
  log "looking for the newest dump in snapshot $snapshot"
  dump_name="$(sed -n 's#^/backups/\(storeforge-[0-9]\{8\}T[0-9]\{6\}Z\.dump\)$#\1#p' <<<"$listing" | sort | tail -n 1)"
  [[ -n "$dump_name" ]] || die "no storeforge-*.dump found in snapshot $snapshot"
fi
grep -qx "/backups/$dump_name" <<<"$listing" || die "$dump_name is not in snapshot $snapshot"
grep -qx "/media" <<<"$listing" || die "snapshot $snapshot has no /media folder"
manifest_name="${dump_name%.dump}.manifest"
manifest=""
if grep -qx "/backups/$manifest_name" <<<"$listing"; then
  manifest="$(restic_run dump --host storeforge "$snapshot" "/backups/$manifest_name")"
else
  log "no manifest for $dump_name (made before manifests existed); the report will have no counts to compare"
fi
made_at="$(sed -n 's/^created_at=//p' <<<"$manifest")"

# shellcheck disable=SC2016 # POSTGRES_DB expands inside the container
db_name="$(dc exec -T postgres sh -c 'printf %s "$POSTGRES_DB"')"
[[ "$db_name" =~ ^[a-z_][a-z0-9_]{0,40}$ ]] || die "unexpected database name: '$db_name'"
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
old_db="${db_name}_pre_restore_${timestamp}"
incoming=".restore-incoming-${timestamp}"
aside=".pre-restore-${timestamp}"

cat >&2 <<EOF

  Restore database '$db_name' and the uploaded files from snapshot '$snapshot',
  file '$dump_name' (made ${made_at:-at an unknown time}).
  api and worker stop during the restore. Orders and uploads since that backup are
  replaced. The current database is kept as '$old_db' and the current files as
  '$aside' on the media volume; neither is deleted.

EOF
if [[ "${STOREFORGE_RESTORE_YES:-}" != "1" ]]; then
  read -r -p "Type RESTORE to continue: " answer
  [[ "$answer" == "RESTORE" ]] || die "cancelled"
fi

started="$(date +%s)"
log "copying the uploaded files from the snapshot into a staging folder"
# The archive's paths start with media/; --strip-components drops that.
# shellcheck disable=SC2016 # expands inside the container
if ! restic_run dump --host storeforge --archive tar "$snapshot" /media |
  media_run 'set -eu; mkdir "/media/$1"; tar -x --numeric-owner -p --strip-components=1 -C "/media/$1" -f -' sh "$incoming"; then
  # shellcheck disable=SC2016
  media_run 'rm -rf "/media/$1"' sh "$incoming" || true
  die "could not copy the uploaded files from the snapshot; nothing was changed"
fi

log "stopping api and worker"
dc stop api worker

renamed=0
restart_services() {
  log "starting api and worker"
  dc up -d --wait --wait-timeout 180 api worker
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
  # shellcheck disable=SC2016
  media_run 'rm -rf "/media/$1"' sh "$incoming" || log "could not remove the staged files in /media/$incoming"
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

log "swapping in the restored files (current files kept in /media/$aside)"
# Moves every top-level entry except restore folders; mv within one volume is a rename.
# shellcheck disable=SC2016 # expands inside the container
media_run '
  set -eu
  incoming="/media/$1"
  aside="/media/$2"
  mkdir "$aside"
  find /media -mindepth 1 -maxdepth 1 ! -name ".restore-incoming-*" ! -name ".pre-restore-*" \
    -exec mv -t "$aside" -- {} +
  find "$incoming" -mindepth 1 -maxdepth 1 -exec mv -t /media -- {} +
  rmdir "$incoming"
' sh "$incoming" "$aside" ||
  die "the database is restored but swapping the files failed. api and worker are stopped. Staged files: /media/$incoming, previous files: /media/$aside on the media volume. Move them by hand, then 'docker compose up -d'."

log "running migrations"
if ! dc --profile tools run --rm migrate; then
  die "migrations failed. The restored '$db_name' is in place, the previous database is '$old_db', and api and worker are stopped. Fix the cause, run 'docker compose run --rm migrate', then 'docker compose up -d'."
fi

restart_services
elapsed=$(($(date +%s) - started))

# Counts in the restored database, as the superuser (sees every store's rows). Same
# keys as the manifest backup.sh writes.
restored="$(psql_admin -d "$db_name" --no-align --tuples-only <<'SQL'
SELECT concat_ws(E'\n',
  'stores='          || (SELECT count(*) FROM app.organization),
  'staff_accounts='  || (SELECT count(*) FROM app."user"),
  'products='        || (SELECT count(*) FROM app.product),
  'variants='        || (SELECT count(*) FROM app.product_variant),
  'product_images='  || (SELECT count(*) FROM app.product_image),
  'customers='       || (SELECT count(*) FROM app.customer),
  'orders='          || (SELECT count(*) FROM app."order"),
  'order_lines='     || (SELECT count(*) FROM app.order_line),
  'payments='        || (SELECT count(*) FROM app.payment),
  'audit_entries='   || (SELECT count(*) FROM app.audit_log),
  'latest_order_at=' || coalesce((SELECT to_char(max(created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM app."order"), 'none')
);
SQL
)"
# shellcheck disable=SC2016
files="$(media_run 'find /media -type f ! -path "/media/.pre-restore-*" ! -path "/media/.restore-incoming-*" | wc -l')"

mismatches=0
{
  echo
  echo "Restore report"
  echo "  snapshot          $snapshot"
  echo "  dump              $dump_name"
  sed -n 's/^created_at=/  backup made       /p; s/^release=/  made by release   /p' <<<"$manifest"
  echo "  restore took      ${elapsed}s"
  echo "  uploaded files    $(tr -d '[:space:]' <<<"$files")"
  printf '  %-17s %-22s %s\n' "" "restored" "in the manifest"
  while IFS='=' read -r key value; do
    [[ -n "$key" ]] || continue
    expected="$(sed -n "s/^${key}=//p" <<<"$manifest")"
    mark=""
    if [[ -n "$manifest" && "$value" != "$expected" ]]; then
      mark="  <-- differs"
      mismatches=$((mismatches + 1))
    fi
    printf '  %-17s %-22s %s%s\n' "$key" "$value" "${expected:--}" "$mark"
  done <<<"$restored"
  echo
} >&2

log "done. When the shop works, remove the old copies yourself:"
log "  docker compose exec -u postgres postgres dropdb '$old_db'"
log "  docker compose --profile backup run --rm media-files 'rm -rf /media/$aside'"
running_services="$(dc ps --status running --services || true)"
if ! grep -qx caddy <<<"$running_services"; then
  log "caddy and web are not running (new server?): start them with 'docker compose up -d'"
fi
if [[ "$mismatches" -gt 0 ]]; then
  log "WARNING: $mismatches count(s) differ from the manifest; check the report above"
  exit 3
fi
