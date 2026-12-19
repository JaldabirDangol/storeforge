#!/usr/bin/env bash
# storeforge: end-to-end check of the production install on one machine (roadmap task 30).
#
# Packages a release folder exactly as the release workflow does, runs install.sh from it
# non-interactively against locally built images, then checks the running stack through
# Caddy: HTTPS on both hosts, the routing rules, on-demand TLS refusing unknown hosts, the
# first owner's one-time link, setting the password and signing in, and a second install.sh
# run that must change nothing. Caddy uses its local CA here instead of Let's Encrypt (no
# public DNS); that is the only difference from a real server.
#
# Usage, from anywhere in a repository checkout:
#   infrastructure/scripts/smoke-test-production.sh [--keep] [api-image] [web-image]
#     api-image, web-image  default storeforge-api:local and storeforge-web:local, built with
#       docker build -f infrastructure/docker/Dockerfile.api -t storeforge-api:local .
#       docker build -f infrastructure/docker/Dockerfile.web -t storeforge-web:local .
#     --keep  leave the stack running afterwards (docker compose -p storeforge-smoke ...)
#
# It then upgrades the install with upgrade.sh to a second package whose api image has
# one extra migration, rolls back, checks that a failing migration leaves the old release
# in place, and checks no data was lost.
#
# It then drills backup and restore against a restic repository in a temporary folder:
# back up, destroy the database and uploads volumes (a lost server), restore, and compare.
#
# Needs: docker with compose v2, curl, ports 80 and 443 free on this machine (or set
# SMOKE_HTTP_PORT and SMOKE_HTTPS_PORT to other ports).
# Exit codes: 0 every check passed, 1 a check failed, 2 usage error.

set -euo pipefail

keep=0
if [[ "${1:-}" == "--keep" ]]; then
  keep=1
  shift
fi
if [[ "${1:-}" == "-h" || "${1:-}" == "--help" || $# -gt 2 ]]; then
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0" >&2
  exit 2
fi
api_image="${1:-storeforge-api:local}"
web_image="${2:-storeforge-web:local}"

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
version=0.0.0-smoke
owner=local
admin_host=admin.storeforge.test
store_host=shop.storeforge.test
owner_email=owner@storeforge.test
# Made at run time so no password-shaped value sits in the repository.
password="Smoke-$(openssl rand -hex 12)"

http_port="${SMOKE_HTTP_PORT:-80}"
https_port="${SMOKE_HTTPS_PORT:-443}"
work="$(mktemp -d)"
made_images=()
export COMPOSE_PROJECT_NAME=storeforge-smoke
failures=0
pass() { printf '  PASS  %s\n' "$*"; }
fail() {
  printf '  FAIL  %s\n' "$*" >&2
  failures=$((failures + 1))
}

dir="$work/storeforge-$version"
dc() { docker compose --project-directory "$dir/compose" -f "$dir/compose/compose.yml" -f "$work/smoke.yml" "$@"; }
cleanup() {
  if [[ "$keep" -eq 0 && -f "$work/smoke.yml" ]]; then
    # restic writes the repository as root, so a container has to remove it.
    dc run --rm -T --no-deps --entrypoint sh restic -c 'rm -rf /repo/*' >/dev/null 2>&1 || true
    dc --profile '*' down -v --remove-orphans >/dev/null 2>&1 || true
    if [[ ${#made_images[@]} -gt 0 ]]; then docker image rm "${made_images[@]}" >/dev/null 2>&1 || true; fi
    rm -rf "$work"
  elif [[ "$keep" -eq 1 ]]; then
    echo "Kept: release folder $dir; stop with: docker compose -p $COMPOSE_PROJECT_NAME down -v"
  fi
}
trap cleanup EXIT

echo "==> Packaging a release folder ($version)"
"$repo_root/infrastructure/scripts/package-release.sh" "$version" "$owner" "$work/out" >/dev/null
tar -xzf "$work/out/storeforge-$version.tar.gz" -C "$work"
for image in api web; do
  src="$api_image"
  [[ "$image" == web ]] && src="$web_image"
  docker tag "$src" "ghcr.io/$owner/storeforge-$image:$version"
done

# Caddy's local CA instead of Let's Encrypt; everything else in the Caddyfile is unchanged.
cp -R "$dir/caddy" "$work/caddy-smoke"
awk '{ print } /^\{$/ && !done { print "\tlocal_certs\n\tskip_install_trust"; done = 1 }' \
  "$dir/caddy/Caddyfile" >"$work/caddy-smoke/Caddyfile"
grep -q '^	local_certs' "$work/caddy-smoke/Caddyfile" || {
  echo "smoke: could not find the Caddyfile's global block" >&2
  exit 1
}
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
      # No real mail server in this test; nothing is sent during the checks.
      SMTP_REQUIRE_TLS: 'false'
  restic:
    volumes:
      - $work/repo:/repo
  restore-media:
    volumes:
      - $work/repo:/repo
EOF
mkdir "$work/repo"

echo "==> Running install.sh from the release folder"
COMPOSE_EXTRA_FILE="$work/smoke.yml" "$dir/scripts/install.sh" --yes --no-pull --skip-dns-check \
  --admin-host "$admin_host" --store-host "$store_host" --acme-email ops@storeforge.test \
  --smtp-host mail.storeforge.test --smtp-port 587 --smtp-user - \
  --smtp-from "Smoke Shop <no-reply@storeforge.test>" \
  --owner-email "$owner_email" --owner-name "Smoke Owner" --business "Smoke Shop" \
  </dev/null | tee "$work/install.log"

link="$(grep -m1 -oE 'https://[^ ]+/api/v1/auth/reset-password/[^ ]+' "$work/install.log" || true)"

echo "==> Checks"
dc exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$work/root.crt"
resolve=(--connect-to "$admin_host:443:127.0.0.1:$https_port"
  --connect-to "$store_host:443:127.0.0.1:$https_port"
  --connect-to "unknown.storeforge.test:443:127.0.0.1:$https_port")
req() { curl --noproxy '*' -sS -o "$work/body" -w '%{http_code} %{redirect_url}' --cacert "$work/root.crt" "${resolve[@]}" "$@"; }
expect() {
  local want="$1" label="$2"
  shift 2
  local got
  got="$(req "$@" 2>/dev/null || echo "000")"
  if [[ "$got" == "$want"* ]]; then pass "$label ($got)"; else fail "$label: wanted $want, got $got"; fi
}

expect 200 "dashboard host: health/ready over HTTPS" "https://$admin_host/api/v1/health/ready"
expect "302 https://$admin_host/admin" "dashboard host: / opens /admin" "https://$admin_host/"
expect 200 "dashboard host: sign-in page" "https://$admin_host/admin/sign-in"
expect 404 "dashboard host: store api not served" "https://$admin_host/api/v1/store/products"
expect 404 "dashboard host: /internal blocked" "https://$admin_host/internal/tls/ask?domain=$store_host"
expect 200 "shop host: storefront over HTTPS (on-demand certificate)" "https://$store_host/"
if grep -q 'Smoke Shop' "$work/body"; then pass "shop host shows the new store's name"; else fail "shop page does not show the store's name"; fi
expect 404 "shop host: dashboard pages not served" "https://$store_host/admin/sign-in"
expect 404 "shop host: admin api not served" "https://$store_host/api/v1/admin/orders"
expect 404 "shop host: auth api not served" "https://$store_host/api/v1/auth/get-session"
expect 308 "plain HTTP redirects to HTTPS" --connect-to "$admin_host:80:127.0.0.1:$http_port" "http://$admin_host/admin"
hsts="$(curl --noproxy '*' -sS -o /dev/null -D - --cacert "$work/root.crt" "${resolve[@]}" "https://$store_host/" | grep -i '^strict-transport-security' || true)"
if [[ -n "$hsts" ]]; then pass "HSTS header present"; else fail "HSTS header missing"; fi
if curl --noproxy '*' -sS -o /dev/null --max-time 10 --cacert "$work/root.crt" "${resolve[@]}" "https://unknown.storeforge.test/" 2>/dev/null; then
  fail "unknown host got a certificate (on-demand TLS ask should refuse it)"
else
  pass "unknown host gets no certificate"
fi
published="$(dc ps --format '{{.Service}} {{.Publishers}}' | grep -v '^caddy ' | grep -E '0\.0\.0\.0|::' || true)"
if [[ -z "$published" ]]; then pass "only caddy publishes ports"; else fail "ports published by: $published"; fi

# First owner: the one-time link -> set-password page -> new password -> sign-in.
if [[ -z "$link" ]]; then
  fail "install.sh printed no one-time link"
else
  pass "install.sh printed a one-time link on the dashboard host"
  got="$(req "$link")"
  callback="${got#* }"
  if [[ "$got" == 302* && "$callback" == "https://$admin_host/admin/reset-password?token="* ]]; then
    pass "one-time link opens the set-password page"
  else
    fail "one-time link: wanted 302 to /admin/reset-password, got $got"
  fi
  expect 200 "set-password page loads" "$callback"
  token="${callback##*token=}"
  expect 200 "owner sets a password" -X POST -H 'content-type: application/json' \
    -H "origin: https://$admin_host" "https://$admin_host/api/v1/auth/reset-password" \
    --data "{\"token\":\"$token\",\"newPassword\":\"$password\"}"
  cookies="$(curl --noproxy '*' -sS -o /dev/null -D - --cacert "$work/root.crt" "${resolve[@]}" -X POST \
    -H 'content-type: application/json' -H "origin: https://$admin_host" \
    "https://$admin_host/api/v1/auth/sign-in/email" \
    --data "{\"email\":\"$owner_email\",\"password\":\"$password\"}" | grep -i '^set-cookie' || true)"
  if grep -qi '__Host-staff_session=.*secure' <<<"$cookies"; then
    pass "owner signs in and gets a __Host- session cookie"
  else
    fail "owner sign-in: no __Host-staff_session cookie ($cookies)"
  fi
fi

echo "==> Running install.sh a second time (must keep .env and skip the first owner)"
before="$(sha256sum "$dir/compose/.env")"
if COMPOSE_EXTRA_FILE="$work/smoke.yml" "$dir/scripts/install.sh" --yes --no-pull --skip-dns-check \
  </dev/null >"$work/install2.log" 2>&1 &&
  grep -q 'already has its business' "$work/install2.log" &&
  [[ "$(sha256sum "$dir/compose/.env")" == "$before" ]]; then
  pass "second run kept .env and skipped the first owner"
else
  fail "second run: see output below"
  cat "$work/install2.log" >&2
fi
mode="$(stat -c %a "$dir/compose/.env")"
if [[ "$mode" == 600 ]]; then pass ".env is mode 600"; else fail ".env is mode $mode"; fi

sed -i 's|^BACKUP_REPOSITORY=.*|BACKUP_REPOSITORY=/repo|' "$dir/compose/.env"
# shellcheck disable=SC2016 # the script expands inside the container, not here
db() { dc exec -T -u postgres postgres sh -c 'psql -v ON_ERROR_STOP=1 -At -d "$POSTGRES_DB" -c "$1"' sh "$1"; }
# Row count and content checksum of every table in the app schema.
fingerprint() {
  local table
  for table in $(db "select quote_ident(tablename) from pg_tables where schemaname = 'app' order by 1"); do
    printf '%s %s\n' "$table" "$(db "select count(*) || ' ' || md5(coalesce(string_agg(t::text, ',' order by t::text), '')) from app.$table t")"
  done
}
media() { dc run --rm -T --no-deps --entrypoint sh api -c "$1"; }
operator() {
  COMPOSE_EXTRA_FILE="$work/smoke.yml" STOREFORGE_COMPOSE_FILE="$dir/compose/compose.yml" \
    STOREFORGE_RESTORE_YES=1 "$dir/scripts/$1" "${@:2}"
}


echo "==> Upgrade drill"
operator backup.sh --init || fail "restic init"
curl --noproxy '*' -sS -o /dev/null -c "$work/jar" --cacert "$work/root.crt" "${resolve[@]}" -X POST \
  -H 'content-type: application/json' -H "origin: https://$admin_host" \
  "https://$admin_host/api/v1/auth/sign-in/email" \
  --data "{\"email\":\"$owner_email\",\"password\":\"$password\"}"
expect 201 "a product is added before the upgrade" -b "$work/jar" -X POST \
  -H 'content-type: application/json' -H "origin: https://$admin_host" \
  "https://$admin_host/api/v1/admin/products" \
  --data '{"title":"Drill product","variants":[{"price":{"amount":1000,"currency":"NPR"}}]}'

# Tables the running services write to on their own are left out of the comparison.
kept() { fingerprint | grep -vE '^(session|rate_limit|outbox|audit_log|idempotency_key) '; }
probe() { db "select coalesce(obj_description('app.organization'::regclass), 'none')"; }

# A release package and images for a later version; its api image carries one more migration.
next_release() { # version migration-sql
  local v="$1" ctx="$work/image-$1"
  "$repo_root/infrastructure/scripts/package-release.sh" "$v" "$owner" "$work/out" >/dev/null
  tar -xzf "$work/out/storeforge-$v.tar.gz" -C "$work"
  mkdir -p "$ctx"
  printf '%s\n' "$2" >"$ctx/probe.sql"
  # Each probe is dated after the one before, or drizzle would skip it as already applied.
  local digits="${v%%-*}"
  local when=$((4102444800000 + 10#${digits//./}))
  cat >"$ctx/Dockerfile" <<EOF
FROM ghcr.io/$owner/storeforge-api:$version
USER root
COPY probe.sql /app/packages/db/migrations/9999_probe.sql
RUN node -e "const f='/app/packages/db/migrations/meta/_journal.json',fs=require('fs'),j=JSON.parse(fs.readFileSync(f));j.entries.push({idx:j.entries.length,version:'7',when:$when,tag:'9999_probe',breakpoints:true});fs.writeFileSync(f,JSON.stringify(j))"
USER node
EOF
  docker build -q -t "ghcr.io/$owner/storeforge-api:$v" "$ctx" >/dev/null
  docker tag "ghcr.io/$owner/storeforge-web:$version" "ghcr.io/$owner/storeforge-web:$v"
  made_images+=("ghcr.io/$owner/storeforge-api:$v" "ghcr.io/$owner/storeforge-web:$v")
}
upgrade() { COMPOSE_EXTRA_FILE="$work/smoke.yml" "$work/storeforge-$1/scripts/upgrade.sh" "$dir" --yes --no-pull; }
tag_is() { grep -qx "IMAGE_TAG=$1" "$dir/compose/.env"; }

kept >"$work/before-upgrade.txt"
next_release 0.1.1-smoke "COMMENT ON TABLE app.organization IS 'upgraded';"
if upgrade 0.1.1-smoke; then pass "upgrade.sh finished"; else fail "upgrade.sh"; fi
if tag_is 0.1.1-smoke && [[ "$(probe)" == upgraded ]]; then
  pass "new version installed and its migration applied"
else
  fail "upgrade did not apply (probe: $(probe))"
fi
if diff "$work/before-upgrade.txt" <(kept); then pass "no data lost in the upgrade"; else fail "data changed in the upgrade"; fi
expect 200 "shop answers after the upgrade" "https://$store_host/"

next_release 0.1.2-smoke 'SELECT this_column_does_not_exist;'
if upgrade 0.1.2-smoke >"$work/bad-upgrade.log" 2>&1; then
  fail "upgrade.sh succeeded with a broken migration"
elif tag_is 0.1.1-smoke && [[ "$(<"$dir/VERSION")" == 0.1.1-smoke ]]; then
  pass "a failing migration leaves the previous release in place"
else
  fail "a failing migration left the install changed"
  cat "$work/bad-upgrade.log" >&2
fi
expect 200 "dashboard host still ready after the failed upgrade" "https://$admin_host/api/v1/health/ready"

# Roll back as docs/deployment/upgrades.md says.
cp -Rp "$dir/previous/$version/." "$dir/"
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$version/" "$dir/compose/.env"
if dc up -d --wait --wait-timeout 240 >/dev/null 2>&1; then pass "rolled back to the previous release"; else fail "rollback: stack unhealthy"; fi
expect 200 "dashboard host ready on the previous release" "https://$admin_host/api/v1/health/ready"
if upgrade 0.1.1-smoke >"$work/again.log" 2>&1; then pass "upgrade works again after a rollback"; else fail "second upgrade"; cat "$work/again.log" >&2; fi

echo "==> Backup and restore drill"
# shellcheck disable=SC2016 # MEDIA_DIR expands inside the container
if media 'echo drill-file > "$MEDIA_DIR/drill.txt"'; then
  pass "uploads still writable after a backup of an empty media folder"
else
  fail "the api can no longer write uploads"
fi
if operator backup.sh && operator backup.sh --check; then
  pass "backup ran and the repository verifies"
else
  fail "backup"
fi
# api and worker may write (sessions, outbox), so stop them around each comparison.
dc stop api worker >/dev/null 2>&1
fingerprint >"$work/before.txt"
# Start over as on a new server: empty database (roles come from the init script), no uploads.
dc --profile '*' down --remove-orphans >/dev/null 2>&1
docker volume rm "${COMPOSE_PROJECT_NAME}_pgdata" "${COMPOSE_PROJECT_NAME}_media" >/dev/null
dc up -d --wait --wait-timeout 120 postgres >/dev/null 2>&1
if operator restore.sh latest; then pass "restore.sh finished"; else fail "restore.sh"; fi
dc stop api worker >/dev/null 2>&1
fingerprint >"$work/after.txt"
if [[ -s "$work/before.txt" ]] && diff "$work/before.txt" "$work/after.txt"; then
  pass "every table has the same rows and checksum after restore"
else
  fail "restored data differs"
fi
# shellcheck disable=SC2016
if [[ "$(media 'cat "$MEDIA_DIR/drill.txt"')" == drill-file ]]; then pass "uploaded file restored"; else fail "uploaded file not restored"; fi
if dc up -d --wait --wait-timeout 240 >/dev/null 2>&1; then pass "the whole stack is healthy on the restored data"; else fail "stack unhealthy after restore"; fi
expect 200 "dashboard host: health/ready after restore" "https://$admin_host/api/v1/health/ready"
expect 200 "owner signs in after restore" -X POST -H 'content-type: application/json' \
  -H "origin: https://$admin_host" "https://$admin_host/api/v1/auth/sign-in/email" \
  --data "{\"email\":\"$owner_email\",\"password\":\"$password\"}"

if [[ "$failures" -gt 0 ]]; then
  echo "smoke-test-production: $failures check(s) failed" >&2
  dc logs --tail 40 >&2 || true
  exit 1
fi
echo "smoke-test-production: every check passed"
