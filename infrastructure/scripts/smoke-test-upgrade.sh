#!/usr/bin/env bash
# storeforge: end-to-end check of an upgrade on one machine (roadmap task 32).
#
# Packages two release folders the way the release workflow does (0.0.1 on the old images,
# 0.0.2 on the new ones), installs 0.0.1 with install.sh, puts data in (the first owner sets
# a password, the shop has its name), then runs 0.0.2's upgrade.sh on that install
# (upgrade.sh <install folder>, no off-site backup set up, so it takes a local dump) and
# checks that:
#   - the migrate job ran on start and the database has every migration of the new image,
#   - the data survived (row counts, the shop's name, the owner can still sign in),
#   - the containers run the new images, the .env kept its secrets, the old files were
#     saved under previous/, and a pre-upgrade dump was taken,
#   - going back as docs/deployment/upgrades.md says works and the old migrate job
#     leaves the newer database alone, and going forward again works,
#   - upgrade.sh refuses to go backwards (exit 3) and a version below upgrade_from,
#   - the pre-upgrade dump restores with the steps in docs/deployment/upgrades.md.
# Caddy uses its local CA, as in smoke-test-production.sh.
#
# Usage, from anywhere in a repository checkout:
#   infrastructure/scripts/smoke-test-upgrade.sh [--keep] <old-api-image> <new-api-image> [web-image]
#     old-api-image  the api image of the version you upgrade from, for example one built
#                    from the last release tag:
#                      git worktree add /tmp/old v0.1.0
#                      docker build -f /tmp/old/infrastructure/docker/Dockerfile.api -t storeforge-api:old /tmp/old
#     new-api-image  the api image to upgrade to (this checkout)
#     web-image      default storeforge-web:local; used for both versions
#     --keep         leave the stack running (docker compose -p storeforge-upgrade ...)
#
# Needs: docker with compose v2, curl, openssl, ports 80 and 443 free on this machine (or set
# SMOKE_HTTP_PORT and SMOKE_HTTPS_PORT to other ports).
# Exit codes: 0 every check passed, 1 a check failed, 2 usage error.

set -euo pipefail

keep=0
if [[ "${1:-}" == "--keep" ]]; then
  keep=1
  shift
fi
if [[ "${1:-}" == "-h" || "${1:-}" == "--help" || $# -lt 2 || $# -gt 3 ]]; then
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0" >&2
  exit 2
fi
old_api="$1"
new_api="$2"
web_image="${3:-storeforge-web:local}"

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck source=infrastructure/scripts/smoke-test-lib.sh
source "$repo_root/infrastructure/scripts/smoke-test-lib.sh"
owner=local
old_version=0.0.1
new_version=0.0.2
admin_host=admin.storeforge.test
store_host=shop.storeforge.test
owner_email=owner@storeforge.test
password="Upgrade-$(openssl rand -hex 12)"
http_port="${SMOKE_HTTP_PORT:-80}"
https_port="${SMOKE_HTTPS_PORT:-443}"

work="$(mktemp -d)"
export COMPOSE_PROJECT_NAME=storeforge-upgrade
failures=0
pass() { printf '  PASS  %s\n' "$*"; }
fail() {
  printf '  FAIL  %s\n' "$*" >&2
  failures=$((failures + 1))
}

old_dir="$work/storeforge-$old_version"
new_dir="$work/storeforge-$new_version"
# The install folder is old_dir throughout: upgrade.sh puts the new files into it.
dc() { docker compose --project-directory "$old_dir/compose" -f "$old_dir/compose/compose.yml" -f "$work/smoke.yml" "$@"; }
upgrade() { COMPOSE_EXTRA_FILE="$work/smoke.yml" "$new_dir/scripts/upgrade.sh" "$old_dir" --yes --no-pull "$@"; }
cleanup() {
  if [[ "$keep" -eq 0 && -f "$work/smoke.yml" ]]; then
    dc --profile '*' down -v --remove-orphans >/dev/null 2>&1 || true
    rm -rf "$work"
  elif [[ "$keep" -eq 1 ]]; then
    echo "Kept: $work; stop with: docker compose -p $COMPOSE_PROJECT_NAME down -v"
  fi
}
trap cleanup EXIT

# ---------------------------------------------------------------------------
# Two release folders. package-release.sh needs release notes for each version; smoke_package
# runs it on a copy of the files it reads, with notes written for these two test versions.
# ---------------------------------------------------------------------------
echo "==> Packaging $old_version and $new_version"
smoke_skeleton "$work"
smoke_package "$work" "$old_version" "$owner" any additive all
smoke_package "$work" "$new_version" "$owner" "$old_version" none
docker tag "$old_api" "ghcr.io/$owner/storeforge-api:$old_version"
docker tag "$new_api" "ghcr.io/$owner/storeforge-api:$new_version"
docker tag "$web_image" "ghcr.io/$owner/storeforge-web:$old_version"
docker tag "$web_image" "ghcr.io/$owner/storeforge-web:$new_version"

cp -R "$old_dir/caddy" "$work/caddy-smoke"
awk '{ print } /^\{$/ && !done { print "\tlocal_certs\n\tskip_install_trust"; done = 1 }' \
  "$old_dir/caddy/Caddyfile" >"$work/caddy-smoke/Caddyfile"
cat >"$work/smoke.yml" <<EOF
services:
  caddy:
    volumes:
      - $work/caddy-smoke:/etc/caddy:ro
    ports: !override
      - '$http_port:80'
      - '$https_port:443'
  worker:
    environment:
      SMTP_REQUIRE_TLS: 'false'
EOF

# ---------------------------------------------------------------------------
# Install the old version and give it data
# ---------------------------------------------------------------------------
echo "==> Installing $old_version"
COMPOSE_EXTRA_FILE="$work/smoke.yml" "$old_dir/scripts/install.sh" --yes --no-pull --skip-dns-check \
  --admin-host "$admin_host" --store-host "$store_host" --acme-email ops@storeforge.test \
  --smtp-host mail.storeforge.test --smtp-port 587 --smtp-user - \
  --smtp-from "Upgrade Shop <no-reply@storeforge.test>" \
  --owner-email "$owner_email" --owner-name "Upgrade Owner" --business "Upgrade Shop" \
  </dev/null >"$work/install.log" 2>&1 || {
  cat "$work/install.log" >&2
  echo "smoke-test-upgrade: install of $old_version failed" >&2
  exit 1
}

resolve=(--connect-to "$admin_host:443:127.0.0.1:$https_port" --connect-to "$store_host:443:127.0.0.1:$https_port")
dc exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$work/root.crt"
req() { curl --noproxy '*' -sS -o "$work/body" -w '%{http_code}' --cacert "$work/root.crt" "${resolve[@]}" "$@"; }
sign_in() {
  curl --noproxy '*' -sS -o /dev/null -D - --cacert "$work/root.crt" "${resolve[@]}" -X POST \
    -H 'content-type: application/json' -H "origin: https://$admin_host" \
    "https://$admin_host/api/v1/auth/sign-in/email" \
    --data "{\"email\":\"$owner_email\",\"password\":\"$password\"}" | grep -ci '^set-cookie: __Host-staff_session=' || true
}
counts() {
  dc exec -T -u postgres postgres psql -d storeforge -Atc \
    "select (select count(*) from app.organization), (select count(*) from app.member),
            (select count(*) from app.account), (select count(*) from app.audit_log),
            (select name from app.organization limit 1)"
}

link="$(grep -m1 -oE 'https://[^ ]+/api/v1/auth/reset-password/[^ ]+' "$work/install.log" || true)"
callback="$(curl --noproxy '*' -sS -o /dev/null -w '%{redirect_url}' --cacert "$work/root.crt" "${resolve[@]}" "$link" || true)"
token="${callback##*token=}"
code="$(req -X POST -H 'content-type: application/json' -H "origin: https://$admin_host" \
  "https://$admin_host/api/v1/auth/reset-password" --data "{\"token\":\"$token\",\"newPassword\":\"$password\"}" || echo 000)"
[[ "$code" == 200 && "$(sign_in)" -ge 1 ]] || {
  echo "smoke-test-upgrade: could not set the owner's password on $old_version (HTTP $code)" >&2
  exit 1
}
before="$(counts)"
env_without_tag() { grep -v '^IMAGE_TAG=' "$old_dir/compose/.env" | sha256sum; }
old_env_sum="$(env_without_tag)"
echo "  $old_version is running with data: $before"

# ---------------------------------------------------------------------------
# Upgrade
# ---------------------------------------------------------------------------
echo "==> Running $new_version's upgrade.sh on the $old_version install"
if upgrade </dev/null >"$work/upgrade.log" 2>&1; then
  pass "upgrade.sh finished"
else
  fail "upgrade.sh failed; its output:"
  cat "$work/upgrade.log" >&2
fi

echo "==> Checks"
if [[ "$(grep '^IMAGE_TAG=' "$old_dir/compose/.env")" == "IMAGE_TAG=$new_version" ]]; then
  pass ".env runs $new_version"
else
  fail ".env: $(grep '^IMAGE_TAG=' "$old_dir/compose/.env" || echo 'no IMAGE_TAG')"
fi
mode="$(stat -c %a "$old_dir/compose/.env")"
if [[ "$mode" == 600 ]]; then pass ".env is mode 600"; else fail ".env is mode $mode"; fi
if [[ "$(env_without_tag)" == "$old_env_sum" ]]; then pass ".env kept every other line"; else fail ".env changed besides IMAGE_TAG"; fi
if [[ "$(<"$old_dir/VERSION")" == "$new_version" && "$(<"$old_dir/previous/$old_version/VERSION")" == "$old_version" ]]; then
  pass "install has the new files, the old ones are in previous/$old_version"
else
  fail "install files not replaced or not saved"
fi
if grep -q 'database changes\|up to date\|migration(s) to apply' "$work/upgrade.log"; then
  pass "upgrade.sh printed the migration plan"
else
  fail "no migration plan in the upgrade output"
fi
running="$(docker inspect --format '{{.Config.Image}}' "$(dc ps -q api)" 2>/dev/null || true)"
if [[ "$running" == "ghcr.io/$owner/storeforge-api:$new_version" ]]; then
  pass "api runs the new image"
else
  fail "api runs '$running'"
fi
migrate_exit="$(docker inspect --format '{{.State.ExitCode}}' "$(dc ps -a -q migrate)" 2>/dev/null || echo none)"
if [[ "$migrate_exit" == 0 ]]; then pass "migrate job ran on start and exited 0"; else fail "migrate job exit: $migrate_exit"; fi
expected="$(docker run --rm --entrypoint node "ghcr.io/$owner/storeforge-api:$new_version" -p \
  "JSON.parse(require('fs').readFileSync('/app/packages/db/migrations/meta/_journal.json')).entries.length")"
applied="$(dc exec -T -u postgres postgres psql -d storeforge -Atc 'select count(*) from drizzle.__drizzle_migrations')"
if [[ "$applied" == "$expected" ]]; then
  pass "database has all $expected migrations of the new image"
else
  fail "database has $applied migrations, the new image has $expected"
fi
if grep -q 'database is up to date' <<<"$(dc run --rm migrate node dist/migrate.js --status 2>&1)"; then
  pass "migrate --status: up to date"
else
  fail "migrate --status does not say up to date"
fi
after="$(counts)"
if [[ "$after" == "$before" ]]; then pass "data survived ($after)"; else fail "data before '$before', after '$after'"; fi
code="$(req "https://$store_host/" || echo 000)"
if [[ "$code" == 200 ]] && grep -q 'Upgrade Shop' "$work/body"; then
  pass "shop serves its name over HTTPS"
else
  fail "shop page: HTTP $code"
fi
if [[ "$(sign_in)" -ge 1 ]]; then pass "owner signs in with the password set before the upgrade"; else fail "owner cannot sign in after the upgrade"; fi
dumps="$(dc --profile backup run --rm -T --entrypoint sh backup -c "ls /backups" 2>/dev/null || true)"
if grep -q "before-$new_version.dump" <<<"$dumps"; then pass "pre-upgrade dump taken"; else fail "no pre-upgrade dump in the backups volume ($dumps)"; fi

echo "==> Going back to $old_version, then forward again"
# The steps of docs/deployment/upgrades.md, "Rolling back".
cp -Rp "$old_dir/previous/$old_version/." "$old_dir/"
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$old_version/" "$old_dir/compose/.env"
if dc up -d --remove-orphans --wait --wait-timeout 240 >"$work/rollback.log" 2>&1 &&
  [[ "$(req "https://$admin_host/api/v1/health/ready" || echo 000)" == 200 ]]; then
  pass "rollback: $old_version serves again"
else
  fail "rollback failed"
  cat "$work/rollback.log" >&2
fi
migrate_log="$(dc logs migrate 2>&1 || true)"
applied_back="$(dc exec -T -u postgres postgres psql -d storeforge -Atc 'select count(*) from drizzle.__drizzle_migrations')"
rollback_exit="$(docker inspect --format '{{.State.ExitCode}}' "$(dc ps -a -q migrate)" 2>/dev/null || echo none)"
if [[ "$rollback_exit" == 0 && "$applied_back" == "$expected" ]]; then
  if grep -q 'does not know' <<<"$migrate_log"; then
    pass "rollback: old migrate job saw the newer database, warned and changed nothing"
  else
    # Images built before the plan check exist only in old releases; drizzle alone also finds nothing to do.
    pass "rollback: old migrate job exited 0 and changed nothing"
  fi
else
  fail "rollback: migrate exit $rollback_exit, $applied_back migrations (expected $expected)"
  printf '%s\n' "$migrate_log" >&2
fi
if [[ "$(counts)" == "$before" ]]; then pass "rollback: data intact"; else fail "rollback: data changed"; fi
if upgrade --skip-backup </dev/null >"$work/upgrade2.log" 2>&1 && [[ "$(sign_in)" -ge 1 ]]; then
  pass "upgrade.sh run again brings $new_version back"
else
  fail "second upgrade.sh run failed"
  cat "$work/upgrade2.log" >&2
fi
# A fresh copy of the old release folder, as someone would unpack it to go back.
mkdir -p "$work/again"
tar -xzf "$work/out/storeforge-$old_version.tar.gz" -C "$work/again"
set +e
COMPOSE_EXTRA_FILE="$work/smoke.yml" "$work/again/storeforge-$old_version/scripts/upgrade.sh" "$old_dir" --yes --no-pull \
  </dev/null >"$work/downgrade.log" 2>&1
status=$?
set -e
if [[ "$status" == 3 ]] && grep -q 'Rolling back' "$work/downgrade.log"; then
  pass "upgrade.sh refuses to go backwards"
else
  fail "downgrade attempt: exit $status"
  cat "$work/downgrade.log" >&2
fi
# A release that needs a newer starting point than the install has.
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=0.0.0/" "$old_dir/compose/.env"
set +e
upgrade </dev/null >"$work/skip.log" 2>&1
status=$?
set -e
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$new_version/" "$old_dir/compose/.env"
if [[ "$status" == 3 && "$(grep -c "can only be installed over $old_version" "$work/skip.log")" -ge 1 ]]; then
  pass "upgrade.sh refuses a version below upgrade_from"
else
  fail "upgrade_from check: exit $status"
  cat "$work/skip.log" >&2
fi

# The steps in docs/deployment/upgrades.md, "Restoring the pre-upgrade dump", run from the
# install folder with the old files back in place: the database goes back to what it was.
echo "==> Restoring the pre-upgrade dump on $old_version"
cp -Rp "$old_dir/previous/$old_version/." "$old_dir/"
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$old_version/" "$old_dir/compose/.env"
dump="$(grep -m1 -oE "storeforge-[0-9TZ]+-before-$new_version\.dump" <<<"$dumps" || true)"
old_expected="$(docker run --rm --entrypoint node "ghcr.io/$owner/storeforge-api:$old_version" -p \
  "JSON.parse(require('fs').readFileSync('/app/packages/db/migrations/meta/_journal.json')).entries.length")"
if [[ -n "$dump" ]] &&
  dc stop api worker web caddy >"$work/restore.log" 2>&1 &&
  dc exec -T -u postgres postgres psql -v ON_ERROR_STOP=1 \
    -c 'ALTER DATABASE storeforge RENAME TO storeforge_before_restore' >>"$work/restore.log" 2>&1 &&
  dc --profile backup run --rm -T --entrypoint cat backup "/backups/$dump" 2>>"$work/restore.log" |
  dc exec -T -u postgres postgres pg_restore --create --exit-on-error -d postgres >>"$work/restore.log" 2>&1 &&
  dc up -d --remove-orphans --wait --wait-timeout 240 >>"$work/restore.log" 2>&1; then
  restored="$(dc exec -T -u postgres postgres psql -d storeforge -Atc 'select count(*) from drizzle.__drizzle_migrations')"
  if [[ "$restored" == "$old_expected" && "$(counts)" == "$before" && "$(sign_in)" -ge 1 ]]; then
    pass "pre-upgrade dump restored: $old_expected migrations, data and sign-in as before the upgrade"
  else
    fail "after the restore: $restored migrations (expected $old_expected), data '$(counts)'"
  fi
else
  fail "restoring the pre-upgrade dump failed${dump:+ ($dump)}"
  cat "$work/restore.log" >&2
fi

if [[ "$failures" -gt 0 ]]; then
  echo "smoke-test-upgrade: $failures check(s) failed" >&2
  dc logs --tail 40 >&2 || true
  exit 1
fi
echo "smoke-test-upgrade: every check passed"
