#!/usr/bin/env bash
# storeforge: end-to-end check of an upgrade on one machine (roadmap task 32).
#
# Packages two release folders the way the release workflow does (0.0.1 on the old images,
# 0.0.2 on the new ones), installs 0.0.1 with install.sh, puts data in (the first owner sets
# a password, the shop has its name), then runs 0.0.2's upgrade.sh --from the 0.0.1 folder
# and checks that:
#   - the migrate job ran on start and the database has every migration of the new image,
#   - the data survived (row counts, the shop's name, the owner can still sign in),
#   - the containers run the new images, the old folder was not touched, a dump was taken,
#   - going back (`docker compose up -d` in the old folder) works and the old migrate job
#     treats the newer database as up to date, and going forward again works,
#   - upgrade.sh refuses to go backwards,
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
# Needs: docker with compose v2, curl, openssl, ports 80 and 443 free on this machine.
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
owner=local
old_version=0.0.1
new_version=0.0.2
admin_host=admin.storeforge.test
store_host=shop.storeforge.test
owner_email=owner@storeforge.test
password="Upgrade-$(openssl rand -hex 12)"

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
dco() { docker compose --project-directory "$old_dir/compose" -f "$old_dir/compose/compose.yml" -f "$work/smoke.yml" "$@"; }
dcn() { docker compose --project-directory "$new_dir/compose" -f "$new_dir/compose/compose.yml" -f "$work/smoke.yml" "$@"; }
cleanup() {
  if [[ "$keep" -eq 0 && -f "$work/smoke.yml" ]]; then
    dcn --profile '*' down -v --remove-orphans >/dev/null 2>&1 || true
    rm -rf "$work"
  elif [[ "$keep" -eq 1 ]]; then
    echo "Kept: $work; stop with: docker compose -p $COMPOSE_PROJECT_NAME down -v"
  fi
}
trap cleanup EXIT

# ---------------------------------------------------------------------------
# Two release folders. package-release.sh needs release notes for each version, so it runs
# on a copy of the files it reads, with notes written for these two test versions.
# ---------------------------------------------------------------------------
echo "==> Packaging $old_version and $new_version"
skel="$work/repo"
mkdir -p "$skel/packages/db" "$skel/docs/releases"
cp -R "$repo_root/infrastructure" "$skel/"
cp -R "$repo_root/packages/db/sql" "$repo_root/packages/db/migrations" "$skel/packages/db/"
cp "$repo_root/.env.example" "$skel/"
tags="$(sed -n 's/.*"tag": *"\([^"]*\)".*/\1/p' "$repo_root/packages/db/migrations/meta/_journal.json")"
notes() {
  local version="$1" from="$2" kind="$3" list="$4"
  {
    printf -- '---\nversion: %s\ndate: 2026-01-01\nupgrade_from: %s\nmigrations: %s\n---\n\n' "$version" "$from" "$kind"
    printf '## Before you upgrade\n\nNothing (upgrade smoke test).\n\n## Settings (.env)\n\nNone.\n\n'
    printf '## Database changes\n\n%s\n\n' "$list"
    printf "## What's new\n\nSmoke test release.\n\n## Fixes\n\nNone.\n"
  } >"$skel/docs/releases/$version.md"
}
# shellcheck disable=SC2016,SC2086 # literal backticks; one bullet per tag
notes "$old_version" any additive "$(printf -- '- `%s`: test\n' $tags)"
notes "$new_version" "$old_version" none "None."
for v in "$old_version" "$new_version"; do
  "$skel/infrastructure/scripts/package-release.sh" "$v" "$owner" "$work/out" >/dev/null
  tar -xzf "$work/out/storeforge-$v.tar.gz" -C "$work"
done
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

resolve=(--resolve "$admin_host:443:127.0.0.1" --resolve "$store_host:443:127.0.0.1")
dco exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$work/root.crt"
req() { curl --noproxy '*' -sS -o "$work/body" -w '%{http_code}' --cacert "$work/root.crt" "${resolve[@]}" "$@"; }
sign_in() {
  curl --noproxy '*' -sS -o /dev/null -D - --cacert "$work/root.crt" "${resolve[@]}" -X POST \
    -H 'content-type: application/json' -H "origin: https://$admin_host" \
    "https://$admin_host/api/v1/auth/sign-in/email" \
    --data "{\"email\":\"$owner_email\",\"password\":\"$password\"}" | grep -ci '^set-cookie: __Host-staff_session=' || true
}
counts() {
  dco exec -T -u postgres postgres psql -d storeforge -Atc \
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
old_env_sum="$(sha256sum "$old_dir/compose/.env")"
echo "  $old_version is running with data: $before"

# ---------------------------------------------------------------------------
# Upgrade
# ---------------------------------------------------------------------------
echo "==> Running $new_version's upgrade.sh --from the $old_version folder"
if COMPOSE_EXTRA_FILE="$work/smoke.yml" "$new_dir/scripts/upgrade.sh" --from "$old_dir" --yes --no-pull \
  </dev/null >"$work/upgrade.log" 2>&1; then
  pass "upgrade.sh finished"
else
  fail "upgrade.sh failed; its output:"
  cat "$work/upgrade.log" >&2
fi

echo "==> Checks"
if [[ "$(grep '^IMAGE_TAG=' "$new_dir/compose/.env")" == "IMAGE_TAG=$new_version" ]]; then
  pass "new .env runs $new_version"
else
  fail "new .env: $(grep '^IMAGE_TAG=' "$new_dir/compose/.env" || echo 'no IMAGE_TAG')"
fi
mode="$(stat -c %a "$new_dir/compose/.env")"
if [[ "$mode" == 600 ]]; then pass "new .env is mode 600"; else fail "new .env is mode $mode"; fi
if [[ "$(sha256sum "$old_dir/compose/.env")" == "$old_env_sum" ]]; then
  pass "old folder's .env unchanged"
else
  fail "old folder's .env changed"
fi
running="$(docker inspect --format '{{.Config.Image}}' "$(dcn ps -q api)" 2>/dev/null || true)"
if [[ "$running" == "ghcr.io/$owner/storeforge-api:$new_version" ]]; then
  pass "api runs the new image"
else
  fail "api runs '$running'"
fi
migrate_exit="$(docker inspect --format '{{.State.ExitCode}}' "$(dcn ps -a -q migrate)" 2>/dev/null || echo none)"
if [[ "$migrate_exit" == 0 ]]; then pass "migrate job ran on start and exited 0"; else fail "migrate job exit: $migrate_exit"; fi
expected="$(docker run --rm --entrypoint node "ghcr.io/$owner/storeforge-api:$new_version" -p \
  "JSON.parse(require('fs').readFileSync('/app/packages/db/migrations/meta/_journal.json')).entries.length")"
applied="$(dcn exec -T -u postgres postgres psql -d storeforge -Atc 'select count(*) from drizzle.__drizzle_migrations')"
if [[ "$applied" == "$expected" ]]; then
  pass "database has all $expected migrations of the new image"
else
  fail "database has $applied migrations, the new image has $expected"
fi
if grep -q 'database is up to date' <<<"$(dcn run --rm migrate node dist/migrate.js --status 2>&1)"; then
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
dumps="$(dcn --profile backup run --rm -T --entrypoint sh backup -c "ls /backups" 2>/dev/null || true)"
if grep -q "before-$new_version.dump" <<<"$dumps"; then pass "pre-upgrade dump taken"; else fail "no pre-upgrade dump in the backups volume ($dumps)"; fi

echo "==> Going back to $old_version, then forward again"
if dco up -d --remove-orphans --wait --wait-timeout 240 >"$work/rollback.log" 2>&1 &&
  [[ "$(req "https://$admin_host/api/v1/health/ready" || echo 000)" == 200 ]]; then
  pass "rollback: $old_version serves again"
else
  fail "rollback failed"
  cat "$work/rollback.log" >&2
fi
migrate_log="$(dco logs migrate 2>&1 || true)"
applied_back="$(dco exec -T -u postgres postgres psql -d storeforge -Atc 'select count(*) from drizzle.__drizzle_migrations')"
rollback_exit="$(docker inspect --format '{{.State.ExitCode}}' "$(dco ps -a -q migrate)" 2>/dev/null || echo none)"
if [[ "$rollback_exit" == 0 && "$applied_back" == "$expected" ]]; then
  if grep -q 'does not know' <<<"$migrate_log"; then
    pass "rollback: old migrate job saw the newer database, warned and changed nothing"
  else
    # Images built before task 32 have no plan check; drizzle alone also finds nothing to do.
    pass "rollback: old migrate job exited 0 and changed nothing"
  fi
else
  fail "rollback: migrate exit $rollback_exit, $applied_back migrations (expected $expected)"
  printf '%s\n' "$migrate_log" >&2
fi
if [[ "$(counts)" == "$before" ]]; then pass "rollback: data intact"; else fail "rollback: data changed"; fi
if COMPOSE_EXTRA_FILE="$work/smoke.yml" "$new_dir/scripts/upgrade.sh" --yes --no-pull --skip-backup \
  </dev/null >"$work/upgrade2.log" 2>&1 && [[ "$(sign_in)" -ge 1 ]]; then
  pass "upgrade.sh run again in the new folder brings $new_version back"
else
  fail "second upgrade.sh run failed"
  cat "$work/upgrade2.log" >&2
fi
# A fresh copy of the old release folder, as someone would unpack it to go back.
mkdir -p "$work/again"
tar -xzf "$work/out/storeforge-$old_version.tar.gz" -C "$work/again"
set +e
COMPOSE_EXTRA_FILE="$work/smoke.yml" "$work/again/storeforge-$old_version/scripts/upgrade.sh" --from "$new_dir" --yes --no-pull \
  </dev/null >"$work/downgrade.log" 2>&1
status=$?
set -e
if [[ "$status" == 3 ]] && grep -q 'rollback' "$work/downgrade.log"; then
  pass "upgrade.sh refuses to go backwards"
else
  fail "downgrade attempt: exit $status"
  cat "$work/downgrade.log" >&2
fi

# The steps in docs/deployment/upgrades.md, "Restoring the pre-upgrade dump", run from the
# old folder: the database goes back to what it was before the upgrade.
echo "==> Restoring the pre-upgrade dump on $old_version"
dump="$(grep -m1 -oE "storeforge-[0-9TZ]+-before-$new_version\.dump" <<<"$dumps" || true)"
old_expected="$(docker run --rm --entrypoint node "ghcr.io/$owner/storeforge-api:$old_version" -p \
  "JSON.parse(require('fs').readFileSync('/app/packages/db/migrations/meta/_journal.json')).entries.length")"
if [[ -n "$dump" ]] &&
  dco stop api worker web caddy >"$work/restore.log" 2>&1 &&
  dco exec -T -u postgres postgres psql -v ON_ERROR_STOP=1 \
    -c 'ALTER DATABASE storeforge RENAME TO storeforge_before_restore' >>"$work/restore.log" 2>&1 &&
  dco --profile backup run --rm -T --entrypoint cat backup "/backups/$dump" 2>>"$work/restore.log" |
  dco exec -T -u postgres postgres pg_restore --create --exit-on-error -d postgres >>"$work/restore.log" 2>&1 &&
  dco up -d --remove-orphans --wait --wait-timeout 240 >>"$work/restore.log" 2>&1; then
  restored="$(dco exec -T -u postgres postgres psql -d storeforge -Atc 'select count(*) from drizzle.__drizzle_migrations')"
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
  dcn logs --tail 40 >&2 || true
  exit 1
fi
echo "smoke-test-upgrade: every check passed"
