#!/usr/bin/env bash
# storeforge: create the first dashboard administrator (the business owner).
#
# Runs the api image's CLI against the running stack. It creates the business, the owner and
# the owner's membership in one transaction, then prints a one-time link (valid 1 hour) on the
# admin host where the owner sets a password. In a single-store install it runs once.
#
# Usage, from infrastructure/compose (where compose.yml and .env live):
#   ../scripts/create-admin.sh --email owner@example.com --name "Owner Name" --business "Shop Name" \
#     [--slug shop-name] [--currency NPR] [--timezone Asia/Kathmandu]
#
# Exit codes: 0 done, 1 failed, 2 usage error (passed through from the CLI).

set -euo pipefail

if [[ $# -eq 0 || "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//' >&2
  exit 2
fi

compose_dir="${COMPOSE_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../compose" && pwd)}"

exec docker compose --project-directory "$compose_dir" -f "$compose_dir/compose.yml" \
  run --rm --no-deps api node dist/cli.js create-admin "$@"
