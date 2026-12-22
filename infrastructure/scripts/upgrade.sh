#!/usr/bin/env bash
# storeforge: move an install to a newer release (roadmap task 32).
#
# Run the NEW release's copy and give it the folder of the running install:
#
#   tar -xzf storeforge-<new>.tar.gz
#   ./storeforge-<new>/scripts/upgrade.sh /opt/storeforge
#
# What it does, stopping at the first problem:
#   1. Reads the new release's VERSION and RELEASE-NOTES.md and the version you run now
#      (IMAGE_TAG in the install's .env). Refuses to go backwards, and refuses when your
#      version is older than the oldest one the notes allow upgrading from ("upgrade_from",
#      also written to MIN_UPGRADE_FROM).
#   2. Checks that the new release's compose file renders with your .env (a required new
#      setting stops it), shows the notes' "Before you upgrade" and "Settings (.env)"
#      sections and asks to go on. A new setting that needs a value of yours (a
#      placeholder in .env.example) stops the upgrade until you have filled it in.
#   3. Pulls the new images and prints the database migrations they will apply
#      (migrate --status); a migration that cannot be applied stops it, nothing changed.
#   4. Takes a backup: scripts/backup.sh when off-site backups are set up
#      (BACKUP_REPOSITORY), otherwise a database dump kept on this server in the backups
#      volume. A failed backup stops the upgrade.
#   5. Saves the install's release files to <install>/previous/<old version>/, copies the
#      new release's files over the install (compose/.env and caddy/sites/*.caddy are
#      kept), adds new settings with their defaults to .env and sets IMAGE_TAG. The install
#      folder keeps its path, so cron entries stay valid.
#   6. Runs the migrations. If they fail, the old files and IMAGE_TAG are put back; the
#      running services have not been touched at that point.
#   7. Restarts the stack, waits until it is healthy and checks that the api is ready.
#   8. Prints how to go back.
#
# Options:
#   --yes          do not ask for confirmation (the version checks still apply)
#   --skip-backup  do not back up first (only if you have just done it another way)
#   --no-pull      use images already on this server (for example from `docker load`)
#   --allow-version-skip
#                  upgrade even though your version is older than "upgrade_from" (or
#                  IMAGE_TAG is not a release version). Only on the advice of the release
#                  notes; the steps for the skipped versions are yours.
#
# Testing only: COMPOSE_EXTRA_FILE names one more compose file to layer on top.
#
# Exit codes: 0 done, 1 failed, 2 usage error, 3 stopped before changing anything.
# See docs/deployment/upgrades.md.

set -euo pipefail

usage() {
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0" >&2
  exit 2
}
say() { printf '\n==> %s\n' "$*"; }
warn() { printf 'upgrade: warning: %s\n' "$*" >&2; }
die() {
  printf 'upgrade: %s\n' "$*" >&2
  exit 1
}
# Refused before anything was changed.
stop() {
  printf 'upgrade: %s\n' "$*" >&2
  exit 3
}

install_dir="" assume_yes=0 skip_backup=0 no_pull=0 allow_skip=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h | --help) usage ;;
    --yes | -y) assume_yes=1 ;;
    --skip-backup) skip_backup=1 ;;
    --no-pull) no_pull=1 ;;
    --allow-version-skip) allow_skip=1 ;;
    -*) usage ;;
    *)
      [[ -z "$install_dir" ]] || usage
      install_dir="$1"
      ;;
  esac
  shift
done
[[ -n "$install_dir" ]] || usage

pkg="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
[[ -f "$pkg/VERSION" && -f "$pkg/compose/compose.yml" ]] ||
  die "run the upgrade.sh inside an unpacked release folder (this one has no VERSION file)"
notes="$pkg/RELEASE-NOTES.md"
[[ -f "$notes" ]] || die "$notes is missing; this release folder is incomplete"
command -v docker >/dev/null || die "docker is not installed"
docker compose version >/dev/null 2>&1 || die "the Docker Compose v2 plugin is missing"
docker info >/dev/null 2>&1 || die "cannot talk to the Docker daemon: is it running, and is this user in the docker group?"
[[ -d "$install_dir" ]] || die "no such folder: $install_dir"
install_dir="$(cd -- "$install_dir" && pwd)"
[[ "$install_dir" != "$pkg" ]] || die "give the folder of the running install, not the new release folder"
env_file="$install_dir/compose/.env"
[[ -f "$env_file" && -f "$install_dir/compose/compose.yml" ]] ||
  die "$install_dir is not an install made from a release (no compose/.env)"

env_get() {
  local line
  line="$(grep -m1 "^$1=" "$env_file" || true)"
  line="${line#*=}"
  line="${line#\"}"
  printf '%s' "${line%\"}"
}
set_image_tag() {
  local tmp
  tmp="$(mktemp "$env_file.XXXXXX")"
  awk -v tag="$1" '/^IMAGE_TAG=/ { print "IMAGE_TAG=" tag; next } { print }' "$env_file" >"$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$env_file"
}

# Off-site backups count as set up when BACKUP_REPOSITORY is filled in with something other
# than .env.example's placeholder (and, for S3, the keys are not placeholders either).
offsite_configured() {
  local repo
  repo="$(env_get BACKUP_REPOSITORY)"
  [[ -n "$repo" && "$repo" != *example.com* ]] || return 1
  if [[ "$repo" == s3:* && "$(env_get BACKUP_S3_ACCESS_KEY)" == change-me ]]; then return 1; fi
  return 0
}

# Front matter value from RELEASE-NOTES.md (the block between the first two --- lines).
note_get() {
  awk -v key="$1" '
    NR == 1 && $0 == "---" { inside = 1; next }
    inside && $0 == "---" { exit }
    inside && index($0, key ":") == 1 { sub(/^[^:]*:[ \t]*/, ""); sub(/[ \t]+#.*$/, ""); print; exit }
  ' "$notes"
}

# The body of one "## " section of RELEASE-NOTES.md.
note_section() {
  awk -v want="## $1" '
    $0 == want { on = 1; next }
    on && /^## / { exit }
    on { print }
  ' "$notes" | sed '/./,$!d'
}

semver_re='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'
new="$(<"$pkg/VERSION")"
old="$(env_get IMAGE_TAG)"
upgrade_from="$(note_get upgrade_from)"
migrations_kind="$(note_get migrations)"
[[ "$new" =~ $semver_re ]] || die "unexpected version in $pkg/VERSION: '$new'"
[[ -n "$upgrade_from" && -n "$migrations_kind" ]] ||
  die "RELEASE-NOTES.md has no upgrade_from or migrations line; this release folder is damaged"
case "$migrations_kind" in
  none | additive | not-additive) ;;
  *) die "RELEASE-NOTES.md: unknown migrations value '$migrations_kind'" ;;
esac
# The packaged MIN_UPGRADE_FROM file holds the same value ('any' is written as 0.0.0).
if [[ "$upgrade_from" == any ]]; then upgrade_from=0.0.0; fi

# True when version $1 is older than $2. A pre-release is older than its final release.
older() {
  local a="${1%%-*}" b="${2%%-*}"
  if [[ "$a" != "$b" ]]; then
    [[ "$(printf '%s\n%s\n' "$a" "$b" | sort -V | head -n 1)" == "$a" ]]
  elif [[ "$1" == *-* && "$2" != *-* ]]; then
    return 0
  elif [[ "$1" == *-* && "$2" == *-* && "$1" != "$2" ]]; then
    [[ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -n 1)" == "$1" ]]
  else
    return 1
  fi
}

say "Upgrading $install_dir from ${old:-unknown} to $new"
if [[ "$old" =~ $semver_re ]]; then
  # The same version is allowed, so that an interrupted upgrade can be run again.
  if older "$new" "$old"; then
    stop "$new is older than the installed $old; to go back, see docs/deployment/upgrades.md, 'Rolling back'"
  fi
  if older "${old%%-*}" "$upgrade_from"; then
    if [[ "$allow_skip" -eq 1 ]]; then
      warn "$new supports upgrading from $upgrade_from or later; you run $old. Going on (--allow-version-skip)."
    else
      stop "$new can only be installed over $upgrade_from or later, and you run $old. Upgrade to $upgrade_from first (read its release notes), then to $new."
    fi
  fi
else
  # A source build (IMAGE_TAG=local) or a hand-set tag: nothing to compare against.
  warn "IMAGE_TAG '$old' is not a release version, so the version checks are skipped"
  [[ "$allow_skip" -eq 1 ]] || stop "pass --allow-version-skip to upgrade from '$old' to $new anyway"
fi

extra=()
if [[ -n "${COMPOSE_EXTRA_FILE:-}" ]]; then extra=(-f "$COMPOSE_EXTRA_FILE"); fi
dc() { docker compose --project-directory "$install_dir/compose" -f "$install_dir/compose/compose.yml" "${extra[@]}" "$@"; }
dc_new() {
  IMAGE_TAG="$new" docker compose --project-directory "$pkg/compose" --env-file "$env_file" \
    -f "$pkg/compose/compose.yml" "${extra[@]}" "$@"
}

dc_new config --quiet || stop "the new release needs a setting that is not in $env_file (see above); add it and run again"

# Settings the new .env.example has and this .env lacks. They are added with their
# defaults once the upgrade is confirmed; one that holds a placeholder needs your value.
added=() needs_value=()
if [[ -f "$pkg/compose/.env.example" ]]; then
  while IFS= read -r line; do
    name="${line%%=*}"
    if ! grep -q "^$name=" "$env_file"; then
      added+=("$line")
      if [[ "${line#*=}" == *change-me* || "${line#*=}" == *example.com* ]]; then
        needs_value+=("$name")
      fi
    fi
  done < <(grep -E '^[A-Z][A-Z0-9_]*=' "$pkg/compose/.env.example")
fi
if [[ ${#needs_value[@]} -gt 0 ]]; then
  stop "fill in ${needs_value[*]} in $env_file (see the release notes and .env.example), then run this script again"
fi

say "Release notes: before you upgrade"
note_section "Before you upgrade"
say "Release notes: settings (.env)"
note_section "Settings (.env)"
if [[ ${#added[@]} -gt 0 ]]; then
  printf 'Settings in the new .env.example that your .env does not have (added with their defaults):\n'
  printf '  %s\n' "${added[@]%%=*}"
fi
echo
case "$migrations_kind" in
  none) echo "Database: this release has no database changes." ;;
  additive) echo "Database: this release adds to the schema only, so going back to $old stays possible." ;;
  not-additive)
    echo "Database: this release has database changes that are NOT additive. Going back to"
    echo "$old afterwards means restoring the backup taken below, which loses"
    echo "orders placed after the upgrade."
    ;;
esac
echo "Full notes: $notes"

if [[ "$assume_yes" -eq 0 ]]; then
  [[ -t 0 ]] || stop "not a terminal; pass --yes to go on"
  read -r -p "Have you read the release notes, and go on? [y/N] " go
  [[ "$go" =~ ^[Yy] ]] || stop "stopped; nothing was changed"
fi

if [[ "$no_pull" -eq 1 ]]; then
  for image in api web; do
    docker image inspect "ghcr.io/$(env_get IMAGE_OWNER)/storeforge-$image:$new" >/dev/null 2>&1 ||
      die "image storeforge-$image:$new is not on this server"
  done
else
  say "Pulling the new images"
  dc_new pull --quiet
fi

say "Database changes"
dc up -d --wait --wait-timeout 120 postgres
dc_new run --rm --no-deps migrate node dist/migrate.js --status ||
  die "the new release cannot migrate this database (see above). Nothing was changed; $old still runs. Report this with the output above."

backup_note=""
if [[ "$skip_backup" -eq 1 ]]; then
  warn "no backup taken (--skip-backup)"
elif offsite_configured; then
  say "Backing up (off-site, scripts/backup.sh)"
  "$install_dir/scripts/backup.sh" ||
    die "the backup failed, so nothing was changed. Fix it (see the output above) or pass --skip-backup after taking one yourself."
  backup_note="the off-site backup taken just now (scripts/restore.sh latest)"
else
  say "Backing up (database dump on this server; off-site backups are not set up)"
  dump_name="storeforge-$(date -u +%Y%m%dT%H%M%SZ)-before-$new.dump"
  # pg_dump runs in the backup container as app_backup, as backup.sh does. $1 is the file name.
  # shellcheck disable=SC2016 # expands inside the container
  dc --profile backup run --rm -T backup '
    set -eu
    : "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL is not set in .env}"
    partial="/backups/.$1.partial"
    pg_dump --format=custom --create --no-password --file="$partial" --dbname="$BACKUP_DATABASE_URL"
    pg_restore --list "$partial" >/dev/null
    mv "$partial" "/backups/$1"
  ' sh "$dump_name" ||
    die "the database dump failed, so nothing was changed. Fix the cause or pass --skip-backup after taking a backup yourself."
  echo "Wrote $dump_name to the backups volume. It stays on this server only and is removed"
  echo "after BACKUP_LOCAL_KEEP_DAYS (default 3) by the nightly backup."
  backup_note="the dump $dump_name (docs/deployment/upgrades.md, 'Restoring the pre-upgrade dump')"
fi

# The files a release owns. compose/.env and caddy/sites/*.caddy are never touched.
saved="$install_dir/previous/$old"
copy_release() { # from to
  local from="$1" to="$2" part
  mkdir -p "$to/compose" "$to/caddy" "$to/scripts"
  cp "$from/compose/compose.yml" "$to/compose/compose.yml"
  for part in compose/postgres-init compose/db-sql caddy/snippets scripts; do
    if [[ -d "$from/$part" ]]; then
      mkdir -p "$to/$part"
      cp -Rp "$from/$part/." "$to/$part/"
    fi
  done
  cp "$from/caddy/Caddyfile" "$to/caddy/Caddyfile"
  if [[ -d "$from/caddy/sites" ]]; then
    mkdir -p "$to/caddy/sites"
    find "$from/caddy/sites" -name '*.example' -exec cp {} "$to/caddy/sites/" \;
  fi
  for part in compose/.env.example VERSION MIN_UPGRADE_FROM RELEASE-NOTES.md CHANGELOG.md README.md; do
    if [[ -f "$from/$part" ]]; then cp "$from/$part" "$to/$part"; fi
  done
}

# Kept from an earlier, interrupted run: it holds the real previous files.
if [[ "$old" != "$new" && ! -d "$saved" ]]; then copy_release "$install_dir" "$saved"; fi

say "Installing the $new files"
copy_release "$pkg" "$install_dir"
if [[ ${#added[@]} -gt 0 ]]; then
  # A .env without a final newline must not get the first new setting glued to its last line.
  if [[ -n "$(tail -c 1 "$env_file")" ]]; then echo >>"$env_file"; fi
  printf '%s\n' "${added[@]}" >>"$env_file"
  echo "Added new settings with their default values: ${added[*]%%=*}"
fi
set_image_tag "$new"

say "Applying database migrations"
if ! dc run --rm migrate; then
  if [[ "$old" != "$new" ]]; then
    copy_release "$saved" "$install_dir"
    set_image_tag "$old"
  fi
  die "the migrations failed and were rolled back by the database. $old is still installed and running."
fi

say "Restarting the stack"
failed="The migrations are applied but the stack is not healthy (see above). Check 'docker compose logs', or go back to $old: docs/deployment/upgrades.md, 'Rolling back'."
if ! dc up -d --remove-orphans --wait --wait-timeout 240; then
  dc ps -a >&2 || true
  dc logs --tail 60 migrate api >&2 || true
  die "$failed"
fi
# Caddy reads its mounted files only on start.
dc up -d --no-deps --force-recreate --wait --wait-timeout 120 caddy || die "$failed"
dc exec -T api node -e "fetch('http://127.0.0.1:3000/api/v1/health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" ||
  die "$failed"

say "storeforge is now on $new"
echo "  The files of $old are in $saved"
echo
echo "To go back to $old:"
if [[ "$migrations_kind" == not-additive ]]; then
  echo "  restore ${backup_note:-a backup taken before the upgrade}, then start $old (docs/deployment/upgrades.md, 'Rolling back')."
else
  echo "  copy $saved over $install_dir, set IMAGE_TAG=$old in $env_file, then 'docker compose up -d --wait'"
  echo "  (docs/deployment/upgrades.md, 'Rolling back')."
fi
if [[ -n "$backup_note" ]]; then
  echo "If data was damaged, restore $backup_note."
fi
