#!/usr/bin/env bash
# storeforge: move an install to a new release (roadmap task 32).
#
# Run it from the NEW release folder, the one you just downloaded and unpacked:
#   storeforge-<new>/scripts/upgrade.sh --from ~/storeforge-<old>
#
# What it does, stopping at the first problem:
#   1. Reads the new release's VERSION and RELEASE-NOTES.md, and the version you run now
#      (IMAGE_TAG in the old .env). Refuses when your version is older than the oldest one
#      the notes allow upgrading from ("upgrade_from"), and refuses to go backwards.
#   2. Shows the notes' "Before you upgrade" and "Settings (.env)" sections and asks to go on.
#   3. Copies the old compose/.env (and any enabled caddy/sites/*.caddy) into the new folder,
#      sets IMAGE_TAG to the new version and adds any setting the new .env.example has that
#      yours lacks. A new setting that needs a value of yours stops the upgrade until you
#      fill it in; run the script again afterwards. The old folder is not changed.
#   4. Takes a backup: scripts/backup.sh when off-site backups are set up (BACKUP_REPOSITORY),
#      otherwise a database dump kept on this server in the backups volume.
#   5. Pulls the new images and prints the database migrations they will apply.
#   6. Starts the new release: `docker compose up` runs the migrate job first, then replaces
#      api, worker, web and caddy, and waits until they are healthy. If a migration fails,
#      the old containers keep running.
#   7. Prints how to go back.
#
# Options:
#   --from DIR      the release folder you run now (or its compose/ folder). Not needed when
#                   the new folder already has compose/.env (running the script again).
#   --yes           do not ask (for scripts; the version checks still apply).
#   --skip-backup   do not take a backup first. Only when you have just taken one yourself.
#   --no-pull       use images already on this server (for example from `docker load`).
#   --allow-version-skip
#                   upgrade even though your version is older than "upgrade_from". Only on
#                   the advice of the release notes; the steps for the skipped versions are yours.
#
# Testing only: COMPOSE_EXTRA_FILE names one more compose file to layer on top
# (smoke-test-upgrade.sh uses it, as with install.sh).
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
stop() {
  printf 'upgrade: %s\n' "$*" >&2
  exit 3
}

from="" assume_yes=0 skip_backup=0 no_pull=0 allow_skip=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h | --help) usage ;;
    --from)
      [[ $# -ge 2 ]] || {
        echo "upgrade: --from needs a folder" >&2
        exit 2
      }
      from="$2"
      shift
      ;;
    --yes | -y) assume_yes=1 ;;
    --skip-backup) skip_backup=1 ;;
    --no-pull) no_pull=1 ;;
    --allow-version-skip) allow_skip=1 ;;
    *)
      echo "upgrade: unknown option '$1'" >&2
      usage
      ;;
  esac
  shift
done

# ---------------------------------------------------------------------------
# Where things are
# ---------------------------------------------------------------------------
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
release_dir="$(cd -- "$script_dir/.." && pwd)"
compose_dir="$release_dir/compose"
env_file="$compose_dir/.env"
notes="$release_dir/RELEASE-NOTES.md"
[[ -f "$release_dir/VERSION" && -f "$compose_dir/compose.yml" ]] ||
  die "run this from an unpacked release folder (storeforge-<version>/scripts/upgrade.sh); in a repository checkout, see docs/deployment/upgrades.md"
[[ -f "$notes" ]] || die "$notes is missing; this release folder is incomplete"
new_version="$(tr -d '[:space:]' <"$release_dir/VERSION")"

compose_files=(-f "$compose_dir/compose.yml")
if [[ -n "${COMPOSE_EXTRA_FILE:-}" ]]; then compose_files+=(-f "$COMPOSE_EXTRA_FILE"); fi
dc() { docker compose --project-directory "$compose_dir" "${compose_files[@]}" "$@"; }

interactive=0
if [[ -t 0 && "$assume_yes" -eq 0 ]]; then interactive=1; fi
confirm() {
  if [[ "$interactive" -eq 0 ]]; then
    [[ "$assume_yes" -eq 1 ]] || stop "$1 Pass --yes to go on without a terminal."
    return
  fi
  local go
  read -r -p "$1 [y/N] " go
  [[ "$go" =~ ^[Yy] ]] || stop "stopped; nothing was changed"
}

command -v docker >/dev/null || die "docker is not installed"
docker compose version >/dev/null 2>&1 || die "the Docker Compose v2 plugin is missing"
docker info >/dev/null 2>&1 || die "cannot talk to the Docker daemon: is it running, and is this user in the docker group?"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
# NAME's value in an env file as written (no expansion), without surrounding quotes.
env_get() {
  local file="$1" name="$2" line
  line="$(grep -m1 "^$name=" "$file" 2>/dev/null || true)"
  line="${line#*=}"
  line="${line#\"}"
  line="${line%\"}"
  printf '%s' "$line"
}

# Replaces NAME=... in .env (keeping its mode, 600), or appends it.
env_set() {
  local name="$1" value="$2" tmp
  tmp="$(mktemp "$env_file.XXXXXX")"
  NAME="$name" VALUE="$value" awk '
    BEGIN { done = 0 }
    index($0, ENVIRON["NAME"] "=") == 1 && !done { print ENVIRON["NAME"] "=" ENVIRON["VALUE"]; done = 1; next }
    { print }
    END { if (!done) print ENVIRON["NAME"] "=" ENVIRON["VALUE"] }
  ' "$env_file" >"$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$env_file"
}

# Off-site backups count as set up when BACKUP_REPOSITORY is filled in with something other
# than .env.example's placeholder (and, for S3, the keys are not placeholders either).
offsite_configured() {
  local repo
  repo="$(env_get "$env_file" BACKUP_REPOSITORY)"
  [[ -n "$repo" && "$repo" != *example.com* ]] || return 1
  if [[ "$repo" == s3:* && "$(env_get "$env_file" BACKUP_S3_ACCESS_KEY)" == change-me ]]; then return 1; fi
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

semver_re='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$'
# semver_cmp A B prints -1, 0 or 1. Pre-releases sort before their release; two pre-releases
# of the same version compare as plain strings, which is enough for rc.1 < rc.2.
semver_cmp() {
  local a="$1" b="$2" i x y
  local -a pa pb
  IFS=. read -r -a pa <<<"${a%%-*}"
  IFS=. read -r -a pb <<<"${b%%-*}"
  for i in 0 1 2; do
    x="${pa[$i]}" y="${pb[$i]}"
    if ((10#$x < 10#$y)); then
      echo -1
      return
    elif ((10#$x > 10#$y)); then
      echo 1
      return
    fi
  done
  local ra="" rb=""
  [[ "$a" == *-* ]] && ra="${a#*-}"
  [[ "$b" == *-* ]] && rb="${b#*-}"
  if [[ "$ra" == "$rb" ]]; then
    echo 0
  elif [[ -z "$ra" ]]; then
    echo 1
  elif [[ -z "$rb" ]]; then
    echo -1
  elif [[ "$ra" < "$rb" ]]; then
    echo -1
  else
    echo 1
  fi
}

# ---------------------------------------------------------------------------
# 1. Which install, which versions
# ---------------------------------------------------------------------------
old_compose=""
if [[ -f "$env_file" ]]; then
  if [[ -n "$from" ]]; then
    warn "$env_file already exists (an earlier run copied it); using it and ignoring --from"
  fi
  source_env="$env_file"
else
  [[ -n "$from" ]] || die "say which install to upgrade: --from <the release folder you run now>"
  [[ -d "$from" ]] || die "--from: '$from' is not a folder"
  from="$(cd -- "$from" && pwd)"
  if [[ -f "$from/compose/.env" ]]; then
    old_compose="$from/compose"
  elif [[ -f "$from/.env" && -f "$from/compose.yml" ]]; then
    old_compose="$from"
  else
    die "--from: no compose/.env under '$from'"
  fi
  [[ "$old_compose" != "$compose_dir" ]] || die "--from points at this release folder"
  source_env="$old_compose/.env"
fi

current_version="$(env_get "$source_env" IMAGE_TAG)"
upgrade_from="$(note_get upgrade_from)"
migrations_kind="$(note_get migrations)"
[[ "$new_version" =~ $semver_re ]] || die "VERSION '$new_version' is not a version number"
[[ -n "$upgrade_from" && -n "$migrations_kind" ]] ||
  die "RELEASE-NOTES.md has no upgrade_from or migrations line; this release folder is damaged"

say "Upgrading storeforge from ${current_version:-unknown} to $new_version"
if [[ "$current_version" =~ $semver_re ]]; then
  case "$(semver_cmp "$current_version" "$new_version")" in
    1) stop "you run $current_version, which is newer than $new_version. Going back is a rollback: see docs/deployment/upgrades.md, 'Rolling back'." ;;
    0) echo "This install already runs $new_version; the steps below bring it up to date again." ;;
  esac
  if [[ "$upgrade_from" != any && "$(semver_cmp "$current_version" "$upgrade_from")" == -1 ]]; then
    if [[ "$allow_skip" -eq 1 ]]; then
      warn "$new_version supports upgrading from $upgrade_from or later; you run $current_version. Going on (--allow-version-skip)."
    else
      stop "$new_version can only be upgraded to from $upgrade_from or later, and you run $current_version. Upgrade to $upgrade_from first (read its release notes), then to $new_version."
    fi
  fi
else
  # A source build (IMAGE_TAG=local) or a hand-set tag: nothing to compare against.
  warn "IMAGE_TAG '$current_version' is not a release version, so the version checks are skipped"
  if [[ "$allow_skip" -eq 0 ]]; then
    stop "pass --allow-version-skip to upgrade from '$current_version' to $new_version anyway"
  fi
fi

# ---------------------------------------------------------------------------
# 2. What the release notes ask of you
# ---------------------------------------------------------------------------
say "Release notes: before you upgrade"
note_section "Before you upgrade"
say "Release notes: settings (.env)"
note_section "Settings (.env)"
echo
case "$migrations_kind" in
  none) echo "Database: this release has no database changes." ;;
  additive) echo "Database: this release adds to the schema only, so going back to $current_version stays possible." ;;
  not-additive)
    echo "Database: this release has database changes that are NOT additive. Going back to"
    echo "$current_version afterwards means restoring the backup taken below, which loses"
    echo "orders placed after the upgrade."
    ;;
  *) die "RELEASE-NOTES.md: unknown migrations value '$migrations_kind'" ;;
esac
echo "Full notes: $notes"
confirm "Upgrade to $new_version now?"

# ---------------------------------------------------------------------------
# 3. Settings
# ---------------------------------------------------------------------------
say "Settings"
if [[ -n "$old_compose" ]]; then
  umask 077
  cp -p "$source_env" "$env_file"
  chmod 600 "$env_file"
  echo "Copied $source_env"
  shopt -s nullglob
  for site in "$old_compose"/../caddy/sites/*.caddy; do
    cp -p "$site" "$release_dir/caddy/sites/"
    echo "Copied the enabled Caddy site $(basename -- "$site")"
  done
  shopt -u nullglob
fi

# Settings the new .env.example has and this .env lacks.
example="$compose_dir/.env.example"
added=() needs_value=()
if [[ -f "$example" ]]; then
  while IFS= read -r line; do
    name="${line%%=*}"
    if ! grep -q "^$name=" "$env_file"; then
      printf '%s\n' "$line" >>"$env_file"
      added+=("$name")
      if [[ "${line#*=}" == *change-me* || "${line#*=}" == *example.com* ]]; then
        needs_value+=("$name")
      fi
    fi
  done < <(grep -E '^[A-Z][A-Z0-9_]*=' "$example")
fi
if [[ ${#added[@]} -gt 0 ]]; then
  echo "Added new settings with their default values: ${added[*]}"
fi
if [[ ${#needs_value[@]} -gt 0 ]]; then
  stop "fill in ${needs_value[*]} in $env_file (see the release notes and .env.example), then run this script again"
fi
# A release folder's .env.example sets DB_SQL_DIR; keep the copied .env pointing at this folder's copy.
if [[ -d "$compose_dir/db-sql" ]]; then env_set DB_SQL_DIR ./db-sql; fi
old_tag="$current_version"
env_set IMAGE_TAG "$new_version"
echo "IMAGE_TAG: $old_tag -> $new_version"

# ---------------------------------------------------------------------------
# 4. Backup
# ---------------------------------------------------------------------------
backup_note=""
if [[ "$skip_backup" -eq 1 ]]; then
  warn "no backup taken (--skip-backup)"
elif offsite_configured; then
  say "Backup (off-site, scripts/backup.sh)"
  STOREFORGE_COMPOSE_FILE="$compose_dir/compose.yml" "$script_dir/backup.sh" ||
    die "the backup failed, so nothing was upgraded. Fix it (see the output above) or pass --skip-backup after taking one yourself."
  backup_note="the off-site backup taken just now (scripts/restore.sh latest)"
else
  say "Backup (database dump on this server; off-site backups are not set up)"
  dump_name="storeforge-$(date -u +%Y%m%dT%H%M%SZ)-before-$new_version.dump"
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
    die "the database dump failed, so nothing was upgraded. Fix the cause or pass --skip-backup after taking a backup yourself."
  echo "Wrote $dump_name to the backups volume. It stays on this server only and is removed"
  echo "after BACKUP_LOCAL_KEEP_DAYS (default 3) by the nightly backup."
  backup_note="the dump $dump_name (docs/deployment/upgrades.md, 'Restoring the pre-upgrade dump')"
fi

# ---------------------------------------------------------------------------
# 5. Images and what they will change
# ---------------------------------------------------------------------------
if [[ "$no_pull" -eq 1 ]]; then
  say "Using the images already on this server"
  owner="$(env_get "$env_file" IMAGE_OWNER)"
  for image in api web; do
    docker image inspect "ghcr.io/$owner/storeforge-$image:$new_version" >/dev/null 2>&1 ||
      die "image ghcr.io/$owner/storeforge-$image:$new_version is not on this server"
  done
else
  say "Pulling the $new_version images"
  dc pull --quiet
fi

say "Database changes"
dc run --rm --no-deps migrate node dist/migrate.js --status ||
  die "the new release cannot migrate this database (see above). Nothing was changed; the old version still runs. Report this with the output above."

# ---------------------------------------------------------------------------
# 6. Start the new release
# ---------------------------------------------------------------------------
say "Starting $new_version (migrations first, then the services)"
if ! dc up -d --remove-orphans --wait --wait-timeout 300; then
  dc ps -a >&2 || true
  dc logs --tail 60 migrate api >&2 || true
  die "$new_version did not start cleanly (see above). If migrate failed, the old containers are still serving. To go back, see docs/deployment/upgrades.md, 'Rolling back'."
fi
dc ps

# ---------------------------------------------------------------------------
# 7. Done
# ---------------------------------------------------------------------------
say "storeforge $new_version is running"
echo "Run everything from $compose_dir from now on (docker compose, scripts/backup.sh in cron)."
if [[ -n "$old_compose" ]]; then
  echo "The old folder $(dirname -- "$old_compose") is unchanged; keep it until you are sure."
fi
echo
echo "To go back to $old_tag:"
if [[ "$migrations_kind" == not-additive ]]; then
  echo "  restore ${backup_note:-a backup taken before the upgrade}, then start $old_tag."
elif [[ -n "$old_compose" ]]; then
  echo "  cd $old_compose && docker compose up -d --remove-orphans"
else
  echo "  set IMAGE_TAG=$old_tag in $env_file, then: docker compose up -d --remove-orphans"
fi
if [[ -n "$backup_note" ]]; then
  echo "If data was damaged, restore $backup_note."
fi
