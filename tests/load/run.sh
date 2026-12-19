#!/usr/bin/env bash
# Runs the k6 load steps against the stack from stack.sh.
#   tests/load/run.sh [out-dir]
# STEPS (default "10 50 100 250"), RAMP (2m) and HOLD (10m) shape the run.
set -euo pipefail

here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
work="${PERF_WORK:-${TMPDIR:-/tmp}/storeforge-perf}"
out="${1:-$work/k6}"
mkdir -p "$out"
# shellcheck disable=SC1091
source "$work/session.env"
db() { docker compose -p storeforge-perf exec -T -u postgres postgres psql -q -At -d storeforge -c "$1"; }

# Every virtual user shares one address, so the per-address limits would answer 429 to nearly
# all carts and orders. Clearing their counters stands in for many shoppers' addresses.
(while true; do db 'delete from app.rate_limit' >/dev/null 2>&1 || true; sleep 2; done) &
reset=$!
trap 'kill "$reset" 2>/dev/null || true' EXIT

failed=0
for vus in ${STEPS:-10 50 100 250}; do
  echo "== $vus virtual users"
  (while true; do
    docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' | grep '^storeforge-perf-' || true
    db "select 'db ' || count(*) filter (where state = 'active') || ' active ' || count(*) || ' total' from pg_stat_activity where datname = 'storeforge'"
    sleep 5
  done) >"$out/stats-$vus.txt" 2>&1 &
  stats=$!
  docker run --rm -i --network host --cpuset-cpus "${K6_CPUS:-2-$(($(nproc) - 1))}" \
    -e VUS="$vus" -e RAMP="${RAMP:-2m}" -e HOLD="${HOLD:-10m}" -e PERF_ADMIN_COOKIE \
    grafana/k6:1.3.0 run --quiet - <"$here/shop.k6.js" >"$out/k6-$vus.txt" 2>&1 || failed=1
  kill "$stats"
  grep -E 'http_req|checks|✓|✗|p\(95\)|level=(error|warn)' "$out/k6-$vus.txt" | head -60
done
exit "$failed"
