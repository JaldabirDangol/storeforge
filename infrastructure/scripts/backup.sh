#!/usr/bin/env bash
# storeforge nightly backup (architecture section 11, "Backups and restore").
#
#   1. pg_dump -Fc of the database as app_backup (read-only role), written to the
#      `backups` volume as storeforge-<UTC timestamp>.dump. The dump is written to a
#      .partial file, checked with pg_restore --list, then renamed. Next to it,
#      storeforge-<UTC timestamp>.manifest records the release, the dump's size and
#      SHA-256, and row counts of the key tables taken from the same database snapshot
#      as the dump; restore.sh compares the restored database with it.
#   2. Local dumps and manifests older than BACKUP_LOCAL_KEEP_DAYS (default 3) are deleted.
#   3. restic copies the backups volume and the media volume (uploaded product images
#      and invoices) to the off-site repository BACKUP_REPOSITORY, encrypted with
#      BACKUP_PASSWORD.
#   4. restic keeps 14 daily and 8 weekly snapshots and prunes the rest.
#
# Usage (on the server, from any directory):
#   infrastructure/scripts/backup.sh            run a backup
#   infrastructure/scripts/backup.sh --init     create the restic repository (once)
#   infrastructure/scripts/backup.sh --check    verify the restic repository
#
# Cron example (02:30 every night, log kept by the system):
#   30 2 * * *  /opt/storeforge/scripts/backup.sh >>/var/log/storeforge-backup.log 2>&1
#
# Settings come from the .env next to compose.yml (read by docker compose, not by
# this script). Override the compose file with STOREFORGE_COMPOSE_FILE.
#
# A backup counts as working only after a restore from it has succeeded: run
# restore.sh on a scratch server monthly, run restore-drill.sh after changing this
# script, and log each drill in docs/operations/restore-log.md.

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
compose_file="${STOREFORGE_COMPOSE_FILE:-$script_dir/../compose/compose.yml}"

log() { printf '%s backup: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() {
  log "ERROR: $*"
  exit 1
}

[[ -f "$compose_file" ]] || die "compose file not found: $compose_file"

compose_files=(-f "$compose_file")
# Testing only (restore-drill.sh, smoke-test-production.sh): one more compose file layered on top.
if [[ -n "${COMPOSE_EXTRA_FILE:-}" ]]; then compose_files+=(-f "$COMPOSE_EXTRA_FILE"); fi
dc() { docker compose "${compose_files[@]}" --profile backup "$@"; }
# restic runs in its own container; the image's entrypoint is the restic binary.
restic_run() { dc run --rm -T restic "$@"; }

usage() {
  sed -n '2,/^$/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

case "${1:-}" in
  '') ;;
  --init)
    log "creating the restic repository (fails safely if it already exists)"
    restic_run init
    exit 0
    ;;
  --check)
    restic_run check
    exit 0
    ;;
  -h | --help)
    usage
    exit 0
    ;;
  *) die "unknown argument: $1 (see --help)" ;;
esac

# The repository must exist already: creating it here could hide a wrong
# BACKUP_REPOSITORY or BACKUP_PASSWORD behind a fresh, empty repository.
if ! restic_run cat config >/dev/null 2>&1; then
  die "restic repository not reachable or not initialised; check BACKUP_* in .env, then run: $0 --init"
fi

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
dump_name="storeforge-${timestamp}.dump"

log "dumping the database to ${dump_name}"
# Runs inside the backup container. $1 is the file name; BACKUP_DATABASE_URL,
# BACKUP_LOCAL_KEEP_DAYS and STOREFORGE_VERSION come from that container's environment.
#
# The manifest's row counts and the dump come from the same moment: a psql session
# opens a read-only REPEATABLE READ transaction, exports its snapshot, counts rows in
# it, and pg_dump reads the same snapshot (--snapshot). A restore drill can then
# require the restored counts to equal the manifest exactly. app_backup may hold two
# connections (000_roles.sql), which is what this uses.
# shellcheck disable=SC2016 # the script expands inside the container, not here
dc run --rm -T backup '
  set -eu
  name="$1"
  : "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL is not set in .env}"
  partial="/backups/.${name}.partial"
  manifest_partial="/backups/.${name%.dump}.manifest.partial"
  work="$(mktemp -d)"
  mkfifo "$work/ctl"
  psql --no-psqlrc --quiet --no-align --tuples-only -v ON_ERROR_STOP=1 \
    --dbname="$BACKUP_DATABASE_URL" <"$work/ctl" >"$work/psql.out" 2>&1 &
  psql_pid=$!
  exec 3>"$work/ctl"
  wait_file() {
    i=0
    while [ ! -s "$1" ]; do
      if ! kill -0 "$psql_pid" 2>/dev/null || [ "$i" -ge 600 ]; then
        cat "$work/psql.out" >&2
        echo "the counting session failed or timed out" >&2
        exit 1
      fi
      i=$((i + 1))
      sleep 0.1
    done
  }
  cat >&3 <<SQL
BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY;
SELECT pg_export_snapshot() \g $work/snapshot
SELECT concat_ws(E'\''\n'\'',
  '\''stores='\''          || (SELECT count(*) FROM app.organization),
  '\''staff_accounts='\''  || (SELECT count(*) FROM app."user"),
  '\''products='\''        || (SELECT count(*) FROM app.product),
  '\''variants='\''        || (SELECT count(*) FROM app.product_variant),
  '\''product_images='\''  || (SELECT count(*) FROM app.product_image),
  '\''customers='\''       || (SELECT count(*) FROM app.customer),
  '\''orders='\''          || (SELECT count(*) FROM app."order"),
  '\''order_lines='\''     || (SELECT count(*) FROM app.order_line),
  '\''payments='\''        || (SELECT count(*) FROM app.payment),
  '\''audit_entries='\''   || (SELECT count(*) FROM app.audit_log),
  '\''latest_order_at='\'' || coalesce((SELECT to_char(max(created_at) AT TIME ZONE '\''UTC'\'', '\''YYYY-MM-DD"T"HH24:MI:SS"Z"'\'') FROM app."order"), '\''none'\''),
  '\''server_version='\''  || current_setting('\''server_version'\'')
) \g $work/counts
SQL
  wait_file "$work/snapshot"
  wait_file "$work/counts"
  pg_dump --format=custom --create --no-password --snapshot="$(cat "$work/snapshot")" \
    --file="$partial" --dbname="$BACKUP_DATABASE_URL"
  echo "COMMIT;" >&3
  exec 3>&-
  wait "$psql_pid"
  pg_restore --list "$partial" >/dev/null
  {
    echo "dump=${name}"
    echo "created_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "release=${STOREFORGE_VERSION:-unknown}"
    echo "dump_bytes=$(wc -c <"$partial" | tr -d " ")"
    echo "dump_sha256=$(sha256sum "$partial" | cut -d " " -f 1)"
    cat "$work/counts"
  } >"$manifest_partial"
  mv "$partial" "/backups/${name}"
  mv "$manifest_partial" "/backups/${name%.dump}.manifest"
  rm -rf "$work"
  keep="${BACKUP_LOCAL_KEEP_DAYS:-3}"
  case "$keep" in "" | *[!0-9]*) echo "BACKUP_LOCAL_KEEP_DAYS must be a whole number" >&2; exit 1 ;; esac
  find /backups -maxdepth 1 -type f \( -name "storeforge-*.dump" -o -name "storeforge-*.manifest" \) -mtime "+${keep}" -print -delete
  find /backups -maxdepth 1 -type f -name ".storeforge-*.partial" -mmin +720 -print -delete
' sh "$dump_name"

log "copying to the off-site restic repository"
restic_run backup --host storeforge --tag storeforge --tag nightly /backups /media

log "applying retention: 14 daily, 8 weekly"
restic_run forget --host storeforge --tag storeforge --keep-daily 14 --keep-weekly 8 --prune

log "done: ${dump_name}"
