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
# Needs: docker with compose v2, curl, ports 80 and 443 free on this machine.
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

work="$(mktemp -d)"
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
    dc --profile '*' down -v --remove-orphans >/dev/null 2>&1 || true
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
  worker:
    environment:
      # No real mail server in this test; nothing is sent during the checks.
      SMTP_REQUIRE_TLS: 'false'
EOF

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
resolve=(--resolve "$admin_host:443:127.0.0.1" --resolve "$store_host:443:127.0.0.1"
  --resolve "unknown.storeforge.test:443:127.0.0.1")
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
expect 308 "plain HTTP redirects to HTTPS" --resolve "$admin_host:80:127.0.0.1" "http://$admin_host/admin"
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

if [[ "$failures" -gt 0 ]]; then
  echo "smoke-test-production: $failures check(s) failed" >&2
  dc logs --tail 40 >&2 || true
  exit 1
fi
echo "smoke-test-production: every check passed"
