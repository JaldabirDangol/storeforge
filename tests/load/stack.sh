#!/usr/bin/env bash
# A production-like stack with realistic data, for Lighthouse and k6 (roadmap task 34).
#
#   tests/load/stack.sh up     install from a release folder, seed, upload images
#   tests/load/stack.sh down   remove the stack, its volumes and its work folder
#
# Needs images storeforge-api:perf and storeforge-web:perf (or PERF_API_IMAGE, PERF_WEB_IMAGE),
# docker compose, curl, python3 and openssl. Listens on 127.0.0.1:28080 and :28443.
# PERF_CPUS (default "0,1") pins the stack to two cores, the baseline customer VPS.
set -euo pipefail

repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
work="${PERF_WORK:-${TMPDIR:-/tmp}/storeforge-perf}"
version=0.0.0-perf
dir="$work/storeforge-$version"
export COMPOSE_PROJECT_NAME=storeforge-perf
cpus="${PERF_CPUS:-0,1}"
admin=admin.storeforge.test
shop=shop.storeforge.test
email=owner@storeforge.test

dc() { docker compose --project-directory "$dir/compose" -f "$dir/compose/compose.yml" -f "$work/perf.yml" "$@"; }

if [[ "${1:-}" == down ]]; then
  [[ -f "$work/perf.yml" ]] || { echo "stack.sh: nothing to remove at $work" >&2; exit 0; }
  dc --profile '*' down -v --remove-orphans
  docker rmi "ghcr.io/local/storeforge-api:$version" "ghcr.io/local/storeforge-web:$version" >/dev/null
  rm -rf "$work"
  exit 0
fi
[[ "${1:-}" == up ]] || { echo "usage: $0 up|down" >&2; exit 2; }

mkdir -p "$work"
"$repo/infrastructure/scripts/package-release.sh" "$version" local "$work/out" >/dev/null
tar -xzf "$work/out/storeforge-$version.tar.gz" -C "$work"
docker tag "${PERF_API_IMAGE:-storeforge-api:perf}" "ghcr.io/local/storeforge-api:$version"
docker tag "${PERF_WEB_IMAGE:-storeforge-web:perf}" "ghcr.io/local/storeforge-web:$version"
cp -R "$dir/caddy" "$work/caddy"
awk '{ print } /^\{$/ && !done { print "\tlocal_certs\n\tskip_install_trust"; done = 1 }' \
  "$dir/caddy/Caddyfile" >"$work/caddy/Caddyfile"
cat >"$work/perf.yml" <<EOF
services:
  caddy:
    cpuset: '$cpus'
    volumes: ['$work/caddy:/etc/caddy:ro']
    ports: !override ['127.0.0.1:28080:80', '127.0.0.1:28443:443']
  web: { cpuset: '$cpus' }
  api: { cpuset: '$cpus' }
  postgres: { cpuset: '$cpus' }
  worker:
    cpuset: '$cpus'
    environment: { SMTP_REQUIRE_TLS: 'false' }
EOF

COMPOSE_EXTRA_FILE="$work/perf.yml" "$dir/scripts/install.sh" --yes --no-pull --skip-dns-check \
  --admin-host "$admin" --store-host "$shop" --acme-email ops@storeforge.test \
  --smtp-host mail.storeforge.test --smtp-port 587 --smtp-user - \
  --smtp-from "Perf Shop <no-reply@storeforge.test>" \
  --owner-email "$email" --owner-name "Perf Owner" --business "Perf Shop" </dev/null >"$work/install.log" 2>&1 ||
  { tail -30 "$work/install.log" >&2; exit 1; }

req() {
  curl --noproxy '*' -ksS --fail-with-body --connect-to "$admin:443:127.0.0.1:28443" \
    --connect-to "$shop:443:127.0.0.1:28443" "$@"
}
psql_db() { dc exec -T -u postgres postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -d "$POSTGRES_DB" "$@"' sh "$@"; }

echo "seeding"
psql_db <"$repo/tests/load/seed-perf.sql"

password="Perf-$(openssl rand -hex 12)"
link="$(grep -m1 -oE 'https://[^ ]+/api/v1/auth/reset-password/[^ ]+' "$work/install.log")"
callback="$(req -o /dev/null -w '%{redirect_url}' "$link")"
req -o /dev/null -H 'content-type: application/json' -H "origin: https://$admin" \
  "https://$admin/api/v1/auth/reset-password" \
  --data "{\"token\":\"${callback##*token=}\",\"newPassword\":\"$password\"}"
req -o /dev/null -c "$work/admin.jar" -H 'content-type: application/json' -H "origin: https://$admin" \
  "https://$admin/api/v1/auth/sign-in/email" --data "{\"email\":\"$email\",\"password\":\"$password\"}"

# Real uploads for the products the measured pages show, so they go through the real resizing.
echo "uploading images"
python3 -I "$repo/tests/load/photo.py" "$work/photo.png"
ids="$(psql_db -At -c "select id from (select id from app.product order by published_at desc limit 24) newest
  union select id from (select p.id from app.product p join app.product_category pc on pc.product_id = p.id
    join app.category c on c.id = pc.category_id and c.slug = 'category-1'
    order by p.published_at desc limit 24) first_category")"
for id in $ids; do
  req -o /dev/null -b "$work/admin.jar" -H "origin: https://$admin" \
    -F "file=@$work/photo.png;type=image/png" "https://$admin/api/v1/admin/products/$id/images"
done

# A shopper cart with two lines, for the cart and checkout pages.
for v in $(psql_db -At -c "select v.id from app.product_variant v join app.product p on p.id = v.product_id
  order by p.published_at desc, v.position limit 2"); do
  req -o /dev/null -c "$work/cart.jar" -b "$work/cart.jar" -H 'content-type: application/json' \
    -H "origin: https://$shop" "https://$shop/api/v1/store/cart/items" --data "{\"variantId\":\"$v\"}"
done
psql_db -c 'delete from app.rate_limit' -c 'vacuum analyze'

cookies() { awk -F'\t' '/__Host-/ { printf "%s=%s; ", $6, $7 }' "$1"; }
umask 077
{
  printf 'export PERF_ADMIN_COOKIE=%q\n' "$(cookies "$work/admin.jar")"
  printf 'export PERF_CART_COOKIE=%q\n' "$(cookies "$work/cart.jar")"
} >"$work/session.env"
echo "ready: https://$shop and https://$admin on 127.0.0.1:28443; sessions in $work/session.env"
