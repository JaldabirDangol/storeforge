#!/usr/bin/env bash
# Deploys one image tag to this server. Runs ON the server, from the copy of the
# repository's infrastructure/ and packages/db/sql/ folders that the staging deploy
# workflow (.github/workflows/deploy-staging.yml) syncs there. See
# docs/deployment/staging.md.
#
# Usage: infrastructure/scripts/deploy.sh <image-owner> <image-tag>
#   image-owner  lowercase GitHub owner of the images: ghcr.io/<owner>/storeforge-api
#   image-tag    tag to run, for example sha-<commit>
#
# Needs: docker compose, infrastructure/compose/.env (filled in, chmod 600), and a
# `docker login ghcr.io` if the images are private (the workflow does that and logs
# out afterwards).
#
# Steps (docs/deployment/upgrades.md): write IMAGE_OWNER and IMAGE_TAG into .env,
# pull, run the migrations, start the new containers and wait until they are healthy.
# It stops at the first failure; the previous containers keep running until `up`.

set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <image-owner> <image-tag>" >&2
  exit 64
fi
owner="$1"
tag="$2"
if [[ ! "$owner" =~ ^[a-z0-9][a-z0-9-]{0,38}$ ]]; then
  echo "deploy: image owner must be a lowercase GitHub owner name, got '$owner'" >&2
  exit 64
fi
if [[ ! "$tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]]; then
  echo "deploy: '$tag' is not a valid image tag" >&2
  exit 64
fi

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
compose_dir="$(cd -- "$script_dir/../compose" && pwd)"
env_file="$compose_dir/.env"

if [[ ! -f "$env_file" ]]; then
  echo "deploy: $env_file is missing; create it from .env.example first" >&2
  exit 1
fi

# Replaces NAME=... in .env, or appends it. sed -i keeps the file's mode (600).
set_env() {
  local name="$1" value="$2"
  if grep -q "^${name}=" "$env_file"; then
    sed -i "s|^${name}=.*|${name}=${value}|" "$env_file"
  else
    printf '%s=%s\n' "$name" "$value" >>"$env_file"
  fi
}

set_env IMAGE_OWNER "$owner"
set_env IMAGE_TAG "$tag"

cd "$compose_dir"
echo "deploy: pulling ghcr.io/$owner/storeforge-{api,web}:$tag"
docker compose pull api web

echo "deploy: applying migrations"
docker compose run --rm migrate

echo "deploy: starting the new containers"
docker compose up -d --remove-orphans --wait --wait-timeout 180

docker compose ps
# Old image layers pile up on a small VPS; remove the ones no container uses.
docker image prune -f >/dev/null
echo "deploy: $tag is running"
