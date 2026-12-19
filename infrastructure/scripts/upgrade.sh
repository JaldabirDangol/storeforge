#!/usr/bin/env bash
# storeforge: move an install to a newer release (roadmap task 32).
#
# Run the NEW release's copy and give it the folder of the running install:
#
#   tar -xzf storeforge-<new>.tar.gz
#   ./storeforge-<new>/scripts/upgrade.sh /opt/storeforge
#
# It checks the versions and settings, pulls the new images, takes a backup, copies the
# new release's files over the install (compose/.env and caddy/sites/*.caddy are kept),
# sets IMAGE_TAG, runs the migrations and restarts the stack. The install folder keeps
# its path, so cron entries stay valid. The replaced files are saved under
# <install>/previous/<old version>/. If the migrations fail, the old files and IMAGE_TAG
# are put back; the running services have not been touched at that point.
#
# Options:
#   --yes          do not ask for confirmation
#   --skip-backup  do not back up first (only if you have just done it another way)
#   --no-pull      use images already on this server
#
# Testing only: COMPOSE_EXTRA_FILE names one more compose file to layer on top.
#
# Exit codes: 0 done, 1 failed, 2 usage error.

set -euo pipefail

usage() {
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0" >&2
  exit 2
}
say() { printf '\n==> %s\n' "$*"; }
die() {
  printf 'upgrade: %s\n' "$*" >&2
  exit 1
}

install_dir="" assume_yes=0 skip_backup=0 no_pull=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h | --help) usage ;;
    --yes | -y) assume_yes=1 ;;
    --skip-backup) skip_backup=1 ;;
    --no-pull) no_pull=1 ;;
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

semver_re='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'
new="$(<"$pkg/VERSION")"
old="$(env_get IMAGE_TAG)"
[[ "$new" =~ $semver_re ]] || die "unexpected version in $pkg/VERSION: '$new'"
[[ "$old" =~ $semver_re ]] || die "IMAGE_TAG in $env_file is not a release version: '$old'"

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
# The same version is allowed, so that an interrupted upgrade can be run again.
if older "$new" "$old"; then
  die "$new is older than the installed $old; to go back, see docs/deployment/upgrades.md, 'Rolling back'"
fi
if [[ -f "$pkg/MIN_UPGRADE_FROM" ]]; then
  minimum="$(<"$pkg/MIN_UPGRADE_FROM")"
  if older "${old%%-*}" "$minimum"; then
    die "$new can only be installed over $minimum or later; upgrade to $minimum first"
  fi
fi

extra=()
if [[ -n "${COMPOSE_EXTRA_FILE:-}" ]]; then extra=(-f "$COMPOSE_EXTRA_FILE"); fi
dc() { docker compose --project-directory "$install_dir/compose" -f "$install_dir/compose/compose.yml" "${extra[@]}" "$@"; }
dc_new() {
  IMAGE_TAG="$new" docker compose --project-directory "$pkg/compose" --env-file "$env_file" \
    -f "$pkg/compose/compose.yml" "${extra[@]}" "$@"
}

say "Upgrading $install_dir from $old to $new"
dc_new config --quiet || die "the new release needs a setting that is not in $env_file (see above); add it and run again"
if [[ -f "$pkg/compose/.env.example" ]]; then
  added="$(comm -23 <(sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/\1/p' "$pkg/compose/.env.example" | sort -u) \
    <(sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/\1/p' "$env_file" | sort -u))"
  if [[ -n "$added" ]]; then
    printf 'Settings in the new .env.example that your .env does not have (defaults apply):\n%s\n' "$added"
  fi
fi

if [[ "$assume_yes" -eq 0 ]]; then
  [[ -t 0 ]] || die "not a terminal; pass --yes to go on"
  read -r -p "Have you read the release notes, and go on? [y/N] " go
  [[ "$go" =~ ^[Yy] ]] || die "stopped; nothing was changed"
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

if [[ "$skip_backup" -eq 0 ]]; then
  say "Backing up"
  "$install_dir/scripts/backup.sh" || die "the backup failed, so nothing was changed"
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
  for part in compose/.env.example VERSION MIN_UPGRADE_FROM CHANGELOG.md README.md; do
    if [[ -f "$from/$part" ]]; then cp "$from/$part" "$to/$part"; fi
  done
}

# Kept from an earlier, interrupted run: it holds the real previous files.
if [[ "$old" != "$new" && ! -d "$saved" ]]; then copy_release "$install_dir" "$saved"; fi

say "Installing the $new files"
copy_release "$pkg" "$install_dir"
set_image_tag "$new"

say "Applying database migrations"
dc up -d --wait --wait-timeout 120 postgres
if ! dc run --rm migrate; then
  if [[ "$old" != "$new" ]]; then
    copy_release "$saved" "$install_dir"
    set_image_tag "$old"
  fi
  die "the migrations failed and were rolled back by the database. $old is still installed and running."
fi

say "Restarting the stack"
failed="The migrations are applied but the stack is not healthy. Check 'docker compose logs', or go back to $old: docs/deployment/upgrades.md, 'Rolling back'."
dc up -d --remove-orphans --wait --wait-timeout 240 || die "$failed"
# Caddy reads its mounted files only on start.
dc up -d --no-deps --force-recreate --wait --wait-timeout 120 caddy || die "$failed"
dc exec -T api node -e "fetch('http://127.0.0.1:3000/api/v1/health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" ||
  die "$failed"

say "storeforge is now on $new"
echo "  The files of $old are in $saved"
