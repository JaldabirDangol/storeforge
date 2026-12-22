#!/usr/bin/env bash
# Checks that each secret in compose.yml reaches only the containers that need it
# (architecture Issue 2: the worker and backup credentials exist only in their own
# service). CI runs it; run it locally after editing compose.yml.
#
# Usage: infrastructure/scripts/check-compose-credentials.sh
# Needs: docker compose (no daemon needed for `config`) and jq.
#
# How: every secret gets a distinct marker value from the environment (which
# overrides .env.example), the whole file is rendered with every profile, and
# each marker must appear only in the services on its allow list.

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/../.." && pwd)"
compose_file="$repo_root/infrastructure/compose/compose.yml"
env_file="$repo_root/.env.example"

# marker variable -> services allowed to see its value (space separated)
declare -A allowed=(
  [POSTGRES_PASSWORD]="postgres"
  [APP_USER_PASSWORD]="postgres api"
  [APP_WORKER_PASSWORD]="postgres worker"
  [APP_MIGRATE_PASSWORD]="postgres migrate"
  [APP_BACKUP_PASSWORD]="postgres backup"
  [BETTER_AUTH_SECRET]="api"
  [SMTP_PASSWORD]="worker"
  [SPARROW_SMS_TOKEN]="worker"
  [EXPO_ACCESS_TOKEN]="worker"
  [BACKUP_PASSWORD]="restic restore-media"
  [BACKUP_S3_SECRET_KEY]="restic restore-media"
)

for name in "${!allowed[@]}"; do
  export "$name=marker-${name,,}"
done

rendered="$(docker compose -f "$compose_file" --env-file "$env_file" --profile '*' config --format json)"

failures=0
while IFS= read -r service; do
  service_json="$(jq -c --arg s "$service" '.services[$s]' <<<"$rendered")"
  for name in "${!allowed[@]}"; do
    marker="marker-${name,,}"
    if [[ "$service_json" == *"$marker"* ]] && [[ " ${allowed[$name]} " != *" $service "* ]]; then
      echo "FAIL: $name reaches service '$service' (allowed: ${allowed[$name]})" >&2
      failures=$((failures + 1))
    fi
  done
done < <(jq -r '.services | keys[]' <<<"$rendered")

# web renders pages and must hold no database URL at all.
if jq -e '.services.web.environment | keys[] | select(test("DATABASE"))' <<<"$rendered" >/dev/null; then
  echo "FAIL: web has a DATABASE variable" >&2
  failures=$((failures + 1))
fi

# Only caddy publishes ports.
published="$(jq -r '.services | to_entries[] | select(.key != "caddy" and (.value.ports // [] | length) > 0) | .key' <<<"$rendered")"
if [[ -n "$published" ]]; then
  echo "FAIL: services other than caddy publish ports: $published" >&2
  failures=$((failures + 1))
fi

if [[ "$failures" -gt 0 ]]; then
  echo "check-compose-credentials: $failures problem(s)" >&2
  exit 1
fi
echo "check-compose-credentials: every secret stays in its own service; only caddy publishes ports."
