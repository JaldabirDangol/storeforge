#!/usr/bin/env bash
# storeforge: restore drill on one machine (roadmap task 31). A backup counts as working
# only after a restore from it has succeeded; this script proves the whole path.
#
# It installs a release folder with install.sh exactly as smoke-test-production.sh does
# (local images, Caddy's local certificate authority), puts real data in through the
# HTTP api (a product with an image, stock, a delivery zone and a cash-on-delivery
# order), backs it up with backup.sh to an S3-compatible "off-site" server that runs in
# its own container on this machine (rclone serve s3; nothing leaves the machine), and
# then restores it twice:
#
#   A. In place: after the backup, a second order and a second image are added, then
#      restore.sh puts the shop back to the backup. The later order and image must be
#      gone, the earlier ones back, and the replaced database and files kept aside.
#   B. Disaster recovery: every volume of the stack is deleted (database, uploaded
#      files, local dumps, certificates), as if the server were lost. Only the .env
#      (the owner's password-manager copy) and the off-site repository remain. postgres
#      is started on empty storage, restore.sh restores the latest snapshot, and the
#      whole stack comes back.
#
# After each restore it checks over HTTPS, through Caddy: health, the owner can sign in
# with the password set before the backup, the order opens in the dashboard api, the
# product opens on the storefront, its image file is byte for byte the one uploaded,
# every uploaded file on disk matches its checksum from before the backup, and the
# restored row counts equal the backup's manifest (restore.sh exits 3 otherwise).
#
# Usage, from anywhere in a repository checkout:
#   infrastructure/scripts/restore-drill.sh [--keep] [api-image] [web-image]
#     api-image, web-image  default storeforge-api:local and storeforge-web:local, built with
#       docker build -f infrastructure/docker/Dockerfile.api -t storeforge-api:local .
#       docker build -f infrastructure/docker/Dockerfile.web -t storeforge-web:local .
#     --keep  leave the stack and the off-site container running afterwards
#
# Needs: docker with compose v2, curl, jq, openssl, ports 80 and 443 free on this machine
# (or set SMOKE_HTTP_PORT and SMOKE_HTTPS_PORT to other ports).
# Record each run in docs/operations/restore-log.md.
# Exit codes: 0 every check passed, 1 a check failed, 2 usage error.

# `check && pass ... || fail ...` is used on purpose: pass only prints and cannot fail.
# shellcheck disable=SC2015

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
for tool in docker curl jq openssl; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "restore-drill: $tool is required" >&2
    exit 2
  }
done
api_image="${1:-storeforge-api:local}"
web_image="${2:-storeforge-web:local}"

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck source=infrastructure/scripts/smoke-test-lib.sh
source "$repo_root/infrastructure/scripts/smoke-test-lib.sh"
version=0.0.0-drill
owner=local
admin_host=admin.storeforge.test
store_host=shop.storeforge.test
owner_email=owner@storeforge.test
# Made at run time so no password-shaped value sits in the repository.
password="Drill-$(openssl rand -hex 12)"
s3_key="drill$(openssl rand -hex 6)"
s3_secret="$(openssl rand -hex 20)"
offsite_net=storeforge-drill-offsite
offsite_name=storeforge-drill-offsite-s3
offsite_volume=storeforge-drill-offsite-data

work="$(mktemp -d)"
export COMPOSE_PROJECT_NAME=storeforge-drill
http_port="${SMOKE_HTTP_PORT:-80}"
https_port="${SMOKE_HTTPS_PORT:-443}"
failures=0
pass() { printf '  PASS  %s\n' "$*"; }
fail() {
  printf '  FAIL  %s\n' "$*" >&2
  failures=$((failures + 1))
}
step() { printf '\n==> %s\n' "$*"; }
now() { date +%s; }

dir="$work/storeforge-$version"
export COMPOSE_EXTRA_FILE="$work/drill.yml"
dc() { docker compose --project-directory "$dir/compose" -f "$dir/compose/compose.yml" -f "$COMPOSE_EXTRA_FILE" "$@"; }
cleanup() {
  if [[ "$keep" -eq 0 ]]; then
    if [[ -f "$COMPOSE_EXTRA_FILE" ]]; then dc --profile '*' down -v --remove-orphans >/dev/null 2>&1 || true; fi
    docker rm -f "$offsite_name" >/dev/null 2>&1 || true
    docker volume rm "$offsite_volume" >/dev/null 2>&1 || true
    docker network rm "$offsite_net" >/dev/null 2>&1 || true
    rm -rf "$work"
  else
    echo "Kept: release folder $dir; stop with: docker compose -p $COMPOSE_PROJECT_NAME --profile '*' down -v;" \
      "docker rm -f $offsite_name; docker volume rm $offsite_volume; docker network rm $offsite_net"
  fi
}
trap cleanup EXIT

# Two 64x64 PNGs (different colours) to upload as product images.
png_a='iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAT0lEQVR42u3PQQkAAAgEsItjHGMbywi+hcEKLNP1WgQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQELgt3+gEt40cuyQAAAABJRU5ErkJggg=='
png_b='iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAT0lEQVR42u3PQQkAAAgEsItjRCMaywi+hcEKLNXzWgQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQELgv/q4FLyDX8mgAAAABJRU5ErkJggg=='
base64 -d <<<"$png_a" >"$work/a.png"
base64 -d <<<"$png_b" >"$work/b.png"

step "Packaging a release folder ($version)"
smoke_skeleton "$work"
smoke_package "$work" "$version" "$owner" any additive all
for image in api web; do
  src="$api_image"
  [[ "$image" == web ]] && src="$web_image"
  docker tag "$src" "ghcr.io/$owner/storeforge-$image:$version"
done

step "Starting the off-site S3 server (a container on this machine, not a real account)"
docker network create "$offsite_net" >/dev/null
docker volume create "$offsite_volume" >/dev/null
docker run -d --name "$offsite_name" --network "$offsite_net" --network-alias offsite-s3 \
  -v "$offsite_volume:/data" --entrypoint sh rclone/rclone:1.71 -c \
  "mkdir -p /data/storeforge-backups && exec rclone serve s3 --addr :8080 --auth-key '$s3_key,$s3_secret' /data" \
  >/dev/null

# Caddy's local CA instead of Let's Encrypt; restic also joins the off-site network.
cp -R "$dir/caddy" "$work/caddy-drill"
awk '{ print } /^\{$/ && !done { print "\tlocal_certs\n\tskip_install_trust"; done = 1 }' \
  "$dir/caddy/Caddyfile" >"$work/caddy-drill/Caddyfile"
cat >"$COMPOSE_EXTRA_FILE" <<EOF
services:
  caddy:
    volumes:
      - $work/caddy-drill:/etc/caddy:ro
    ports: !override
      - '$http_port:80'
      - '$https_port:443'
  worker:
    environment:
      # No real mail server in this drill; order emails fail to send and that is fine.
      SMTP_REQUIRE_TLS: 'false'
  restic:
    networks: [internal, offsite]
networks:
  offsite:
    external: true
    name: $offsite_net
EOF

step "Installing with install.sh"
"$dir/scripts/install.sh" --yes --no-pull --skip-dns-check \
  --admin-host "$admin_host" --store-host "$store_host" --acme-email ops@storeforge.test \
  --smtp-host mail.storeforge.test --smtp-port 587 --smtp-user - \
  --smtp-from "Drill Shop <no-reply@storeforge.test>" \
  --owner-email "$owner_email" --owner-name "Drill Owner" --business "Drill Shop" \
  </dev/null >"$work/install.log" 2>&1 || {
  cat "$work/install.log" >&2
  exit 1
}
link="$(grep -m1 -oE 'https://[^ ]+/api/v1/auth/reset-password/[^ ]+' "$work/install.log" || true)"
[[ -n "$link" ]] || {
  echo "restore-drill: install.sh printed no one-time link" >&2
  exit 1
}

env_file="$dir/compose/.env"
set_env() { sed -i "s#^$1=.*#$1=$2#" "$env_file"; }
set_env BACKUP_REPOSITORY "s3:http://offsite-s3:8080/storeforge-backups/storeforge"
set_env BACKUP_S3_ACCESS_KEY "$s3_key"
set_env BACKUP_S3_SECRET_KEY "$s3_secret"
set_env BACKUP_S3_REGION "us-east-1"

# --- HTTP helpers --------------------------------------------------------------------------
resolve=(--connect-to "$admin_host:443:127.0.0.1:$https_port" --connect-to "$store_host:443:127.0.0.1:$https_port")
fetch_ca() { dc exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$work/root.crt"; }
# api <jar> <origin-host> <method> <path> [curl args...]: prints the body, saves the code.
api() {
  local jar="$1" host="$2" method="$3" path="$4"
  shift 4
  curl --noproxy '*' -sS --cacert "$work/root.crt" "${resolve[@]}" -b "$jar" -c "$jar" \
    -H "origin: https://$host" -X "$method" -o "$work/body" -w '%{http_code}' \
    "https://$host/api/v1$path" "$@" >"$work/code" || echo 000 >"$work/code"
  cat "$work/body"
}
code() { cat "$work/code"; }
json() { api "$1" "$2" "$3" "$4" -H 'content-type: application/json' --data "$5" "${@:6}"; }
# must <label> <status regex>: the last api call answered with a matching status.
must() {
  local label="$1" want="$2"
  if [[ "$(code)" =~ ^($want)$ ]]; then pass "$label"; else
    fail "$label: HTTP $(code) $(head -c 300 "$work/body")"
  fi
}
# stop_if_failed <what>: setup steps build on each other, so stop at the first failure.
stop_if_failed() {
  if [[ "$failures" -gt 0 ]]; then
    echo "restore-drill: $1 failed; stopping" >&2
    exit 1
  fi
}
sha_of_url() {
  curl --noproxy '*' -sS --fail --cacert "$work/root.crt" "${resolve[@]}" "$1" | sha256sum | cut -d ' ' -f 1
}
media_sums() {
  # shellcheck disable=SC2016 # expands inside the container
  dc --profile backup run --rm -T media-files \
    'cd /media && find . -type f ! -path "./.pre-restore-*" ! -path "./.restore-incoming-*" -print0 | sort -z | xargs -0 -r sha256sum' 2>/dev/null
}
sign_in() {
  local jar="$1"
  rm -f "$jar"
  json "$jar" "$admin_host" POST /auth/sign-in/email \
    "{\"email\":\"$owner_email\",\"password\":\"$password\"}" >/dev/null
  [[ "$(code)" == 200 ]] || return 1
  # The dashboard does not pick the active business by itself yet; do it through the api.
  local org
  org="$(api "$jar" "$admin_host" GET /auth/organization/list | jq -r '.[0].id')"
  json "$jar" "$admin_host" POST /auth/organization/set-active "{\"organizationId\":\"$org\"}" >/dev/null
  [[ "$(code)" == 200 ]]
}
# place_order <jar>: guest cash-on-delivery checkout of 1 x the drill product; prints "id number".
place_order() {
  local jar="$1" quote rate total
  rm -f "$jar"
  json "$jar" "$store_host" POST /store/cart '{}' >/dev/null
  json "$jar" "$store_host" POST /store/cart/items "{\"variantId\":\"$variant_id\",\"quantity\":1}" >/dev/null
  quote="$(json "$jar" "$store_host" POST /store/checkout/quote '{"province":"Bagmati","district":"Kathmandu"}')"
  rate="$(jq -r '.deliveryOptions[0].rateId' <<<"$quote")"
  quote="$(json "$jar" "$store_host" POST /store/checkout/quote \
    "{\"province\":\"Bagmati\",\"district\":\"Kathmandu\",\"rateId\":\"$rate\"}")"
  total="$(jq -r '.total.amount' <<<"$quote")"
  json "$jar" "$store_host" POST /store/checkout "$(jq -nc --arg rate "$rate" --argjson total "$total" '{
    email: "drill.shopper@storeforge.test", name: "Drill Shopper", phone: "+977 9800000000",
    province: "Bagmati", district: "Kathmandu", municipality: "Kathmandu Metropolitan City",
    street: "Drill Marg 1", rateId: $rate, paymentMethod: "cod", expectedTotal: $total }')" \
    -H "idempotency-key: $(openssl rand -hex 16)" | jq -r '"\(.orderId) \(.number)"'
}
upload_image() {
  api "$admin_jar" "$admin_host" POST "/admin/products/$product_id/images" -F "file=@$1;type=image/png"
}
image_url() { jq -r '"/store/media/\(.assetKey)/w\(.files[0].width).\(.files[0].format)"' <<<"$1"; }
order_count_in() {
  dc exec -T -u postgres postgres psql --no-psqlrc -At -d "$1" -c 'SELECT count(*) FROM app."order"'
}

step "Putting data in through the api"
fetch_ca
admin_jar="$work/admin.jar"
token="${link##*/reset-password/}"
token="${token%%\?*}"
json "$admin_jar" "$admin_host" POST /auth/reset-password \
  "{\"token\":\"$token\",\"newPassword\":\"$password\"}" >/dev/null
must "owner sets a password from the one-time link" 200
sign_in "$admin_jar" && pass "owner signs in" || fail "owner sign-in"
currency="$(api "$admin_jar" "$admin_host" GET /admin/settings | jq -r '.currency // "NPR"')"
slug="drill-mug-$(openssl rand -hex 3)"
product="$(json "$admin_jar" "$admin_host" POST /admin/products "$(jq -nc --arg slug "$slug" --arg c "$currency" '{
  title: "Drill Mug", slug: $slug, description: "A mug for the restore drill.",
  variants: [{ sku: ("DRILL-" + ($slug | ascii_upcase)), price: { amount: 150000, currency: $c } }] }')")"
must "create a product" "200|201"
product_id="$(jq -r '.id' <<<"$product")"
variant_id="$(jq -r '.variants[0].id' <<<"$product")"
image_a="$(upload_image "$work/a.png")"
must "upload a product image" "200|201"
url_a="$(image_url "$image_a")"
json "$admin_jar" "$admin_host" POST "/admin/inventory/variants/$variant_id/adjustments" \
  '{"quantity":20,"reason":"received","note":"restore drill"}' >/dev/null
must "set stock" "200|201"
api "$admin_jar" "$admin_host" POST "/admin/products/$product_id/publish" >/dev/null
must "publish the product" 200
json "$admin_jar" "$admin_host" POST /admin/shipping-zones "$(jq -nc --arg c "$currency" '{
  name: "Drill Kathmandu Valley", regions: ["Kathmandu", "Lalitpur", "Bhaktapur"], active: true,
  rates: [{ name: "Standard delivery", amount: { amount: 15000, currency: $c } }] }')" >/dev/null
must "create a delivery zone" "200|201"
read -r order1_id order1_number <<<"$(place_order "$work/shop1.jar")"
must "place a cash-on-delivery order ($order1_number)" "200|201"
sha_a="$(sha_of_url "https://$store_host/api/v1$url_a")"
[[ -n "$sha_a" ]] && pass "storefront serves the product image" || fail "storefront image"
media_sums >"$work/media-before.txt"
pass "uploaded files on disk before the backup: $(wc -l <"$work/media-before.txt")"
stop_if_failed "putting data in"

step "Backing up with backup.sh to the off-site server"
"$dir/scripts/backup.sh" --init >"$work/backup-init.log" 2>&1 && pass "backup.sh --init" ||
  fail "backup.sh --init: $(tail -5 "$work/backup-init.log")"
t0="$(now)"
if "$dir/scripts/backup.sh" >"$work/backup.log" 2>&1; then
  pass "backup.sh ($(($(now) - t0))s)"
else
  fail "backup.sh: $(tail -20 "$work/backup.log")"
fi
backup_done="$(now)"
snapshot="$(dc --profile backup run --rm -T restic snapshots --json --host storeforge latest | jq -r '.[0].short_id')"
dump="$(dc --profile backup run --rm -T restic ls --host storeforge latest /backups | grep -oE 'storeforge-[0-9TZ]+\.dump$' | tail -1)"
manifest="$(dc --profile backup run --rm -T restic dump --host storeforge latest "/backups/${dump%.dump}.manifest")"
grep -q '^orders=1$' <<<"$manifest" && pass "manifest in snapshot $snapshot counts 1 order" ||
  fail "manifest: $manifest"
grep -q '^product_images=1$' <<<"$manifest" && pass "manifest counts 1 product image" || fail "manifest images"
stop_if_failed "the backup"

step "Refusing a snapshot that does not exist (nothing may change)"
if STOREFORGE_RESTORE_YES=1 "$dir/scripts/restore.sh" deadbeef >"$work/restore-bad.log" 2>&1; then
  fail "restore.sh accepted an unknown snapshot"
else
  [[ "$(order_count_in storeforge)" == 1 ]] && pass "unknown snapshot refused, database untouched" ||
    fail "database changed after a refused restore"
fi

step "A. In-place restore: undo an order and an image added after the backup"
read -r order2_id order2_number <<<"$(place_order "$work/shop2.jar")"
must "place a second order after the backup ($order2_number)" "200|201"
image_b="$(upload_image "$work/b.png")"
must "upload a second image after the backup" "200|201"
url_b="$(image_url "$image_b")"
t0="$(now)"
if STOREFORGE_RESTORE_YES=1 "$dir/scripts/restore.sh" latest >"$work/restore-a.log" 2>&1; then
  restore_a=$(($(now) - t0))
  pass "restore.sh latest (${restore_a}s, counts equal the manifest)"
else
  fail "restore.sh (exit $?): $(tail -30 "$work/restore-a.log")"
fi
api "$admin_jar" "$admin_host" GET "/admin/orders/$order1_id" >/dev/null
must "order $order1_number is back" 200
api "$admin_jar" "$admin_host" GET "/admin/orders/$order2_id" >/dev/null
must "order $order2_number (after the backup) is gone" 404
[[ "$(api "$admin_jar" "$admin_host" GET "/admin/products/$product_id/images" | jq '.data | length')" == 1 ]] &&
  pass "the product has its 1 image again" || fail "image count after restore"
[[ "$(sha_of_url "https://$store_host/api/v1$url_a")" == "$sha_a" ]] &&
  pass "the image file is byte for byte the uploaded one" || fail "image bytes differ after restore"
if curl --noproxy '*' -sS --fail -o /dev/null --cacert "$work/root.crt" "${resolve[@]}" "https://$store_host/api/v1$url_b" 2>/dev/null; then
  fail "the image added after the backup is still served"
else
  pass "the image added after the backup is not served"
fi
media_sums >"$work/media-after-a.txt"
cmp -s "$work/media-before.txt" "$work/media-after-a.txt" &&
  pass "every uploaded file matches its checksum from before the backup" || fail "uploaded files differ"
old_db="$(dc exec -T -u postgres postgres psql --no-psqlrc -At -d postgres \
  -c "SELECT datname FROM pg_database WHERE datname LIKE 'storeforge_pre_restore_%' ORDER BY 1 DESC LIMIT 1")"
[[ -n "$old_db" && "$(order_count_in "$old_db")" == 2 ]] &&
  pass "replaced database kept as $old_db with both orders" || fail "replaced database not kept"
# shellcheck disable=SC2016
aside_files="$(dc --profile backup run --rm -T media-files 'find /media/.pre-restore-* -type f | wc -l')"
[[ "$aside_files" -gt "$(wc -l <"$work/media-before.txt")" ]] &&
  pass "replaced files kept aside ($aside_files files)" || fail "replaced files not kept aside"

step "B. Disaster recovery: delete every volume, restore on empty storage"
dc --profile '*' down -v --remove-orphans >/dev/null 2>&1
left="$(docker volume ls -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")"
[[ -z "$left" ]] && pass "stack and all its volumes deleted (server lost)" || fail "volumes left: $left"
t0="$(now)"
dc up -d --wait postgres >/dev/null 2>&1 && pass "postgres started on empty storage" || fail "postgres start"
if STOREFORGE_RESTORE_YES=1 "$dir/scripts/restore.sh" latest >"$work/restore-b.log" 2>&1; then
  pass "restore.sh latest on the new server (counts equal the manifest)"
else
  fail "restore.sh (exit $?): $(tail -30 "$work/restore-b.log")"
fi
dc up -d --wait >/dev/null 2>&1 && pass "full stack started" || fail "full stack start"
restore_b=$(($(now) - t0))
fetch_ca
api "$admin_jar" "$admin_host" GET /health/ready >/dev/null
must "health/ready over HTTPS" 200
sign_in "$admin_jar" && pass "owner signs in with the password set before the backup" || fail "owner sign-in after restore"
order="$(api "$admin_jar" "$admin_host" GET "/admin/orders/$order1_id")"
must "order opens in the dashboard api" 200
[[ "$(jq -r '.number' <<<"$order")" == "$order1_number" ]] && pass "it is order $order1_number" ||
  fail "order number: $(jq -c '.number' <<<"$order")"
api "$work/shop3.jar" "$store_host" GET "/store/products/$slug" >/dev/null
must "product opens on the storefront" 200
[[ "$(sha_of_url "https://$store_host/api/v1$url_a")" == "$sha_a" ]] &&
  pass "its image file is byte for byte the uploaded one" || fail "image bytes differ after recovery"
media_sums >"$work/media-after-b.txt"
cmp -s "$work/media-before.txt" "$work/media-after-b.txt" &&
  pass "every uploaded file matches its checksum from before the backup" || fail "uploaded files differ"
read -r _ order3_number <<<"$(place_order "$work/shop4.jar")"
must "a new order can be placed after recovery ($order3_number)" "200|201"

echo
echo "Drill summary (for docs/operations/restore-log.md)"
echo "  date (UTC)             $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "  commit                 $(git -C "$repo_root" rev-parse --short HEAD 2>/dev/null || echo unknown)"
echo "  snapshot               $snapshot ($dump), $(($(now) - backup_done))s old at the end"
echo "  in-place restore       ${restore_a:-failed}s"
echo "  disaster recovery      ${restore_b}s (postgres start, restore, full stack up)"
echo "  manifest               $(grep -E '^(orders|products|product_images|customers)=' <<<"$manifest" | paste -sd ' ')"
echo "  uploaded files         $(wc -l <"$work/media-before.txt")"
echo "  failed checks          $failures"

if [[ "$failures" -gt 0 ]]; then
  echo "restore-drill: $failures check(s) failed" >&2
  for f in backup.log restore-a.log restore-b.log; do
    [[ -f "$work/$f" ]] && {
      echo "--- $f" >&2
      tail -40 "$work/$f" >&2
    }
  done
  exit 1
fi
echo "restore-drill: every check passed"
