#!/usr/bin/env bash
# Builds the deployment package that each GitHub release ships (roadmap task 30).
# The release workflow (.github/workflows/release.yml) runs it on the tagged commit;
# it also runs on a laptop to check a package before tagging. See
# docs/deployment/self-hosting.md step 3 and docs/deployment/upgrades.md.
#
# Usage: infrastructure/scripts/package-release.sh <version> <image-owner> <out-dir>
#   version      release version without the leading v, for example 0.1.0 or 1.2.3-rc.1
#   image-owner  lowercase GitHub owner of the images: ghcr.io/<owner>/storeforge-api
#   out-dir      folder for the output (created if missing)
#
# Writes:
#   <out-dir>/storeforge-<version>.tar.gz
#   <out-dir>/SHA256SUMS   check with: cd <out-dir> && sha256sum -c SHA256SUMS
#
# The tarball unpacks to one folder, laid out so the relative paths in compose.yml
# (../caddy, ./postgres-init, DB_SQL_DIR=./db-sql) work unchanged:
#   storeforge-<version>/
#     VERSION, MIN_UPGRADE_FROM, README.md, RELEASE-NOTES.md, CHANGELOG.md
#     compose/compose.yml, compose/.env.example, compose/postgres-init/, compose/db-sql/
#     caddy/Caddyfile, caddy/snippets/, caddy/sites/*.example
#     scripts/*.sh   (all but package-release.sh, check-compose-credentials.sh,
#                    check-release-notes.sh, restore-drill.sh and the smoke-test-*.sh
#                    scripts, which need a repository checkout)
#
# RELEASE-NOTES.md is docs/releases/<version>.md, front matter included (upgrade_from
# says which installs can upgrade straight to this release). Packaging stops unless
# check-release-notes.sh passes on it, including that it lists every migration no
# earlier release listed. See docs/releases/README.md.
#
# compose/.env.example is the repository's .env.example with IMAGE_OWNER, IMAGE_TAG
# and DB_SQL_DIR filled in for this release. If any of those lines has moved or been
# renamed, packaging stops instead of shipping a file that points at the wrong images.
#
# The archive is reproducible for the same inputs: sorted names, owner 0, fixed
# mtime (SOURCE_DATE_EPOCH, default 0), normalised modes, gzip without a timestamp.
# Needs GNU tar (gtar on macOS) and sha256sum or shasum.

set -euo pipefail

if [[ $# -ne 3 ]]; then
  echo "usage: $0 <version> <image-owner> <out-dir>" >&2
  exit 64
fi
version="$1"
owner="$2"
out_dir="$3"

# Semantic version without the v and without +build metadata ('+' is not allowed in an
# image tag). Image tags are at most 128 characters.
semver_re='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$'
if [[ ! "$version" =~ $semver_re || ${#version} -gt 128 ]]; then
  echo "package-release: version must be semver without a leading v (0.1.0, 1.2.3-rc.1), got '$version'" >&2
  exit 64
fi
# Same rule as deploy.sh.
if [[ ! "$owner" =~ ^[a-z0-9][a-z0-9-]{0,38}$ ]]; then
  echo "package-release: image owner must be a lowercase GitHub owner name, got '$owner'" >&2
  exit 64
fi
epoch="${SOURCE_DATE_EPOCH:-0}"
if [[ ! "$epoch" =~ ^[0-9]+$ ]]; then
  echo "package-release: SOURCE_DATE_EPOCH must be a number of seconds, got '$epoch'" >&2
  exit 64
fi

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/../.." && pwd)"
infra="$repo_root/infrastructure"

if grep -q 'GNU tar' <<<"$(tar --version 2>/dev/null || true)"; then
  tar_cmd=tar
elif command -v gtar >/dev/null 2>&1; then
  tar_cmd=gtar
else
  echo "package-release: GNU tar is required (on macOS: brew install gnu-tar)" >&2
  exit 69
fi
if command -v sha256sum >/dev/null 2>&1; then
  sha_cmd=(sha256sum)
else
  sha_cmd=(shasum -a 256)
fi

notes="$repo_root/docs/releases/$version.md"
for path in "$infra/compose/compose.yml" "$infra/compose/postgres-init" \
  "$repo_root/packages/db/sql" "$repo_root/.env.example" \
  "$infra/caddy/Caddyfile" "$infra/caddy/snippets" "$infra/caddy/sites" "$notes" \
  "$repo_root/CHANGELOG.md"; do
  if [[ ! -e "$path" ]]; then
    echo "package-release: missing ${path#"$repo_root"/}" >&2
    exit 66
  fi
done

# The release notes must be complete before anything is built: format, version, and
# every migration since the last release listed.
if ! "$script_dir/check-release-notes.sh" "$notes" --version "$version"; then
  echo "package-release: fix docs/releases/$version.md first (docs/releases/README.md)" >&2
  exit 65
fi

name="storeforge-$version"
staging="$(mktemp -d)"
trap 'rm -rf -- "$staging"' EXIT
pkg="$staging/$name"
mkdir -p "$pkg/compose/db-sql" "$pkg/caddy/sites" "$pkg/scripts"

# compose/: compose.yml unchanged, the postgres init scripts, the role SQL.
cp -p "$infra/compose/compose.yml" "$pkg/compose/compose.yml"
cp -Rp "$infra/compose/postgres-init" "$pkg/compose/postgres-init"
shopt -s nullglob
sql_files=("$repo_root"/packages/db/sql/*.sql)
if [[ ${#sql_files[@]} -eq 0 ]]; then
  echo "package-release: no *.sql files in packages/db/sql" >&2
  exit 66
fi
cp -p "${sql_files[@]}" "$pkg/compose/db-sql/"

# compose/.env.example: each line to rewrite must appear exactly once.
env_src="$repo_root/.env.example"
require_line() {
  local pattern="$1" count
  count="$(grep -cE "$pattern" "$env_src" || true)"
  if [[ "$count" != 1 ]]; then
    echo "package-release: .env.example must have exactly one line matching '$pattern' (found $count)" >&2
    exit 65
  fi
}
require_line '^IMAGE_OWNER='
require_line '^IMAGE_TAG='
require_line '^# DB_SQL_DIR=\./db-sql$'
# version and owner are validated above, so they are safe inside the sed replacement.
sed -E \
  -e "s|^IMAGE_OWNER=.*|IMAGE_OWNER=$owner|" \
  -e "s|^IMAGE_TAG=.*|IMAGE_TAG=$version|" \
  -e 's|^# DB_SQL_DIR=\./db-sql$|DB_SQL_DIR=./db-sql|' \
  "$env_src" >"$pkg/compose/.env.example"
for expected in "IMAGE_OWNER=$owner" "IMAGE_TAG=$version" 'DB_SQL_DIR=./db-sql'; do
  if ! grep -qxF "$expected" "$pkg/compose/.env.example"; then
    echo "package-release: failed to write '$expected' into .env.example" >&2
    exit 70
  fi
done

# caddy/: production Caddyfile, snippets and the example sites. Caddyfile.dev and any
# site a developer enabled locally (sites/*.caddy) stay out.
cp -p "$infra/caddy/Caddyfile" "$pkg/caddy/Caddyfile"
cp -Rp "$infra/caddy/snippets" "$pkg/caddy/snippets"
site_examples=("$infra"/caddy/sites/*.example)
if [[ ${#site_examples[@]} -gt 0 ]]; then
  cp -p "${site_examples[@]}" "$pkg/caddy/sites/"
fi

# scripts/: every operator script; the packaging and CI-only checks stay out.
for script in "$infra"/scripts/*.sh; do
  case "$(basename -- "$script")" in
    package-release.sh | check-compose-credentials.sh | check-release-notes.sh | \
      smoke-test-*.sh | restore-drill.sh) continue ;;
  esac
  cp -p "$script" "$pkg/scripts/"
done
shopt -u nullglob

printf '%s\n' "$version" >"$pkg/VERSION"
# The oldest release that can upgrade straight to this one: the notes' upgrade_from
# ('any' means no minimum). upgrade.sh checks it. Raise it in the release notes when a
# release needs an intermediate step.
min_from="$(sed -n '2,/^---$/s/^upgrade_from:[[:space:]]*//p' "$notes" | head -n 1)"
[[ -n "$min_from" ]] || {
  echo "package-release: $notes has no upgrade_from" >&2
  exit 65
}
if [[ "$min_from" == any ]]; then min_from=0.0.0; fi
printf '%s\n' "$min_from" >"$pkg/MIN_UPGRADE_FROM"
cp -p "$notes" "$pkg/RELEASE-NOTES.md"
cp -p "$repo_root/CHANGELOG.md" "$pkg/CHANGELOG.md"
cat >"$pkg/README.md" <<EOF
# storeforge $version

Deployment package for running storeforge on your own server with Docker Compose.
The images are pulled from ghcr.io/$owner/storeforge-api and storeforge-web, tag $version.

Install:

    cd $name/scripts && ./install.sh

Read RELEASE-NOTES.md before upgrading. Upgrade an existing install: ./$name/scripts/upgrade.sh <install folder>

Full guide: docs/deployment/self-hosting.md in the storeforge repository.
EOF

# Nothing private or bulky may slip in from a working copy.
leaked="$(find "$pkg" \( -name node_modules -o -name .git -o -name '.env' -o -name '.env.*' \) \
  ! -name .env.example -print)"
if [[ -n "$leaked" ]]; then
  echo "package-release: refusing to package these paths:" >&2
  printf '  %s\n' "${leaked//$pkg\//}" >&2
  exit 70
fi

mkdir -p -- "$out_dir"
out_dir="$(cd -- "$out_dir" && pwd)"
tarball="$name.tar.gz"
"$tar_cmd" --sort=name --format=gnu --owner=0 --group=0 --numeric-owner \
  --mtime="@$epoch" --mode='u+rwX,go+rX,go-w' \
  -C "$staging" -cf - "$name" | gzip -n -9 >"$out_dir/$tarball"
(cd -- "$out_dir" && "${sha_cmd[@]}" "$tarball" >SHA256SUMS)

echo "package-release: wrote $out_dir/$tarball"
cat "$out_dir/SHA256SUMS"
