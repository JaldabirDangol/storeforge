#!/usr/bin/env bash
# storeforge: first install on a fresh server (roadmap task 30).
#
# Writes compose/.env with generated passwords and secrets, checks DNS, gets the images,
# starts PostgreSQL, runs the migrations, starts the whole stack behind Caddy (automatic
# HTTPS) and creates the business and its first owner. It prints a one-time link (valid
# 1 hour) where the owner sets a password; no password is typed on the server.
#
# Run it from the release folder (storeforge-<version>/scripts) or a repository checkout
# (infrastructure/scripts). It asks for what it needs; every answer can also be a flag:
#   ./install.sh [--admin-host admin.example.com] [--store-host shop.example.com]
#                [--acme-email you@example.com]
#                [--smtp-host smtp.example.com] [--smtp-port 587] [--smtp-user USER]
#                [--smtp-from "Shop <no-reply@example.com>"]
#                [--owner-email owner@example.com] [--owner-name "Owner Name"]
#                [--business "Shop Name"] [--currency NPR] [--timezone Asia/Kathmandu]
#                [--sms sparrow] [--sparrow-from SENDER]
#                [--khalti-mode test|live] [--esewa-product-code CODE] [--esewa-mode test|live]
#                [--sentry-dsn URL] [--sentry-environment NAME]
#                [--build | --no-pull] [--skip-dns-check] [--yes]
#   SMTP_PASSWORD is read from the environment or asked for (hidden), never taken as a flag,
#   so it does not end up in the shell history or the process list.
#   Text messages, online payments and error monitoring are optional and off when left blank.
#   Their secrets are read from the environment (SPARROW_SMS_TOKEN, KHALTI_SECRET_KEY,
#   ESEWA_SECRET_KEY) or asked for hidden, never taken as flags. Without a terminal, give
#   them as flags and environment variables, or leave them out. Later changes: edit .env
#   and run `docker compose up -d`.
#   --build           build the images from this checkout (compose.build.yml) instead of
#                     pulling released ones; repository checkouts only.
#   --no-pull         use images already on this server (for example from `docker load`).
#   --skip-dns-check  do not stop when the hosts do not resolve to this server yet.
#   --yes             do not ask before starting (needs every value as a flag or in .env).
#
# Running it again is safe: an existing .env is kept as it is (nothing is regenerated), the
# stack is brought up to date, and the first-owner step is skipped once the business exists.
#
# Testing only: COMPOSE_EXTRA_FILE names one more compose file to layer on top
# (smoke-test-production.sh uses it to give Caddy locally issued certificates).
#
# Exit codes: 0 done, 1 failed, 2 usage error.

set -euo pipefail

usage() {
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0" >&2
  exit 2
}
say() { printf '\n==> %s\n' "$*"; }
warn() { printf 'install: warning: %s\n' "$*" >&2; }
die() {
  printf 'install: %s\n' "$*" >&2
  exit 1
}

# ---------------------------------------------------------------------------
# Arguments
# ---------------------------------------------------------------------------
admin_host="" store_host="" acme_email=""
smtp_host="" smtp_port="" smtp_user="" smtp_from=""
owner_email="" owner_name="" business="" currency="" timezone=""
sms="" sparrow_from="" khalti_mode="" esewa_code="" esewa_mode="" sentry_dsn="" sentry_env=""
build=0 no_pull=0 skip_dns=0 assume_yes=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h | --help) usage ;;
    --build) build=1 ;;
    --no-pull) no_pull=1 ;;
    --skip-dns-check) skip_dns=1 ;;
    --yes | -y) assume_yes=1 ;;
    --admin-host | --store-host | --acme-email | --smtp-host | --smtp-port | --smtp-user | \
      --smtp-from | --sms | --sparrow-from | --khalti-mode | --esewa-product-code | --esewa-mode | \
      --sentry-dsn | --sentry-environment | --owner-email | --owner-name | --business | --currency | --timezone)
      [[ $# -ge 2 ]] || {
        echo "install: $1 needs a value" >&2
        exit 2
      }
      value="$2"
      case "$1" in
        --admin-host) admin_host="$value" ;;
        --store-host) store_host="$value" ;;
        --acme-email) acme_email="$value" ;;
        --smtp-host) smtp_host="$value" ;;
        --smtp-port) smtp_port="$value" ;;
        --smtp-user) smtp_user="$value" ;;
        --smtp-from) smtp_from="$value" ;;
        --sms) sms="$value" ;;
        --sparrow-from) sparrow_from="$value" ;;
        --khalti-mode) khalti_mode="$value" ;;
        --esewa-product-code) esewa_code="$value" ;;
        --esewa-mode) esewa_mode="$value" ;;
        --sentry-dsn) sentry_dsn="$value" ;;
        --sentry-environment) sentry_env="$value" ;;
        --owner-email) owner_email="$value" ;;
        --owner-name) owner_name="$value" ;;
        --business) business="$value" ;;
        --currency) currency="$value" ;;
        --timezone) timezone="$value" ;;
      esac
      shift
      ;;
    *)
      echo "install: unknown option '$1'" >&2
      usage
      ;;
  esac
  shift
done

# ---------------------------------------------------------------------------
# Where things are
# ---------------------------------------------------------------------------
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
compose_dir="${COMPOSE_DIR:-$(cd -- "$script_dir/../compose" && pwd)}"
env_file="$compose_dir/.env"
if [[ -f "$compose_dir/.env.example" ]]; then
  env_template="$compose_dir/.env.example" # release folder
elif [[ -f "$compose_dir/../../.env.example" ]]; then
  env_template="$(cd -- "$compose_dir/../.." && pwd)/.env.example" # repository checkout
else
  die "cannot find .env.example next to compose.yml or at the repository root"
fi

compose_files=(-f "$compose_dir/compose.yml")
if [[ "$build" -eq 1 ]]; then
  [[ -f "$compose_dir/compose.build.yml" && -f "$compose_dir/../docker/Dockerfile.api" ]] ||
    die "--build needs a repository checkout (compose.build.yml and the Dockerfiles)"
  compose_files+=(-f "$compose_dir/compose.build.yml")
fi
if [[ "$build" -eq 1 && "$no_pull" -eq 1 ]]; then die "--build and --no-pull do not go together"; fi
if [[ -n "${COMPOSE_EXTRA_FILE:-}" ]]; then compose_files+=(-f "$COMPOSE_EXTRA_FILE"); fi
dc() { docker compose --project-directory "$compose_dir" "${compose_files[@]}" "$@"; }

interactive=0
if [[ -t 0 && "$assume_yes" -eq 0 ]]; then interactive=1; fi

# ---------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------
command -v docker >/dev/null || die "docker is not installed (see docs/deployment/self-hosting.md, step 2)"
docker compose version >/dev/null 2>&1 || die "the Docker Compose v2 plugin is missing (docker compose version)"
docker info >/dev/null 2>&1 || die "cannot talk to the Docker daemon: is it running, and is this user in the docker group?"
command -v openssl >/dev/null || die "openssl is needed to generate passwords (apt install openssl)"

# ---------------------------------------------------------------------------
# Helpers for .env
# ---------------------------------------------------------------------------
# Reads NAME from .env as written (no variable expansion), without surrounding quotes.
env_get() {
  local line
  line="$(grep -m1 "^$1=" "$env_file" 2>/dev/null || true)"
  line="${line#*=}"
  line="${line#\"}"
  line="${line%\"}"
  printf '%s' "$line"
}

# Replaces NAME=... in .env, or appends it. awk reads the value from the environment, so no
# character in it is treated as a pattern. Values are double-quoted when they hold spaces.
env_set() {
  local name="$1" value="$2"
  if [[ "$value" == *[\"\$\\\`]* || "$value" == *$'\n'* ]]; then
    die "$name must not contain quotes, \$, backslashes, backticks or line breaks"
  fi
  if [[ "$value" == *[[:space:]\<\>\#]* ]]; then value="\"$value\""; fi
  local tmp
  tmp="$(mktemp "$env_file.XXXXXX")"
  NAME="$name" VALUE="$value" awk '
    BEGIN { done = 0 }
    index($0, ENVIRON["NAME"] "=") == 1 && !done { print ENVIRON["NAME"] "=" ENVIRON["VALUE"]; done = 1; next }
    { print }
    END { if (!done) print ENVIRON["NAME"] "=" ENVIRON["VALUE"] }
  ' "$env_file" >"$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$env_file"
}

# ask VAR "Question" [default] [hidden]: keeps VAR if already set, else asks (interactive)
# or fails with the flag to use.
ask() {
  local var="$1" question="$2" default="${3:-}" hidden="${4:-}" answer=""
  if [[ -n "${!var}" ]]; then return; fi
  if [[ "$interactive" -eq 0 ]]; then
    if [[ -n "$default" ]]; then
      printf -v "$var" '%s' "$default"
      return
    fi
    die "missing value for $question (pass it as a flag; see --help)"
  fi
  while [[ -z "$answer" ]]; do
    if [[ -n "$hidden" ]]; then
      read -r -s -p "$question: " answer
      echo
    elif [[ -n "$default" ]]; then
      read -r -p "$question [$default]: " answer
      answer="${answer:-$default}"
    else
      read -r -p "$question: " answer
    fi
  done
  printf -v "$var" '%s' "$answer"
}

# ask_optional VAR "Question" [hidden]: like ask, but a blank answer is fine and means "off".
ask_optional() {
  local var="$1" question="$2" hidden="${3:-}" answer=""
  if [[ -n "${!var}" || "$interactive" -eq 0 ]]; then return; fi
  if [[ -n "$hidden" ]]; then
    read -r -s -p "$question (Enter to skip): " answer
    echo
  else
    read -r -p "$question (Enter to skip): " answer
  fi
  printf -v "$var" '%s' "$answer"
}

host_re='^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
email_re='^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
check_host() { [[ "$2" =~ $host_re ]] || die "$1 '$2' is not a host name like shop.example.com (lower case, no https://, no port)"; }
check_email() { [[ "$2" =~ $email_re ]] || die "$1 '$2' is not an email address"; }

# ---------------------------------------------------------------------------
# 1. Settings (.env)
# ---------------------------------------------------------------------------
if [[ -f "$env_file" ]]; then
  say "Using the existing $env_file (nothing in it is changed)"
  for name in ADMIN_HOST STORE_HOST ACME_EMAIL; do
    [[ -n "$(env_get "$name")" ]] || die "$name is empty in $env_file"
  done
  if grep -qE '^(POSTGRES_PASSWORD|APP_[A-Z]+_PASSWORD|BETTER_AUTH_SECRET|SMTP_HOST)=("?)change-me' "$env_file" ||
    grep -qE '^ACME_EMAIL=("?)owner@example\.com' "$env_file"; then
    die "$env_file still has placeholder values; fill them in, or move it away and run this script again"
  fi
  admin_host="$(env_get ADMIN_HOST)"
  store_host="$(env_get STORE_HOST)"
  if [[ "$build" -eq 1 ]]; then
    [[ "$(env_get IMAGE_OWNER)" == local && "$(env_get IMAGE_TAG)" == local ]] ||
      die "--build expects IMAGE_OWNER=local and IMAGE_TAG=local in $env_file"
  fi
else
  say "Settings"
  ask admin_host "Dashboard host (for example admin.example.com)"
  check_host "dashboard host" "$admin_host"
  ask store_host "Shop host (for example shop.example.com or example.com)"
  check_host "shop host" "$store_host"
  [[ "$admin_host" != "$store_host" ]] || die "the dashboard and the shop need different hosts"
  ask acme_email "Email for Let's Encrypt (certificate notices)"
  check_email "Let's Encrypt email" "$acme_email"
  echo "Outgoing email (order confirmations, sign-in codes, staff invitations):"
  ask smtp_host "SMTP host (for example smtp.example.com)"
  ask smtp_port "SMTP port (465 for TLS, 587 for STARTTLS)" 587
  [[ "$smtp_port" =~ ^[0-9]{1,5}$ ]] || die "SMTP port '$smtp_port' is not a number"
  ask smtp_user "SMTP user name (- for a server without login)" -
  if [[ "$smtp_user" == "-" ]]; then smtp_user=""; fi
  smtp_password="${SMTP_PASSWORD:-}"
  if [[ -n "$smtp_user" ]]; then ask smtp_password "SMTP password (hidden)" "" hidden; fi
  ask smtp_from "Sender shown on emails (for example Shop Name <no-reply@example.com>)"

  # Optional integrations: each is off unless all of its values are given.
  sparrow_token="${SPARROW_SMS_TOKEN:-}" khalti_key="${KHALTI_SECRET_KEY:-}" esewa_key="${ESEWA_SECRET_KEY:-}"
  if [[ "$interactive" -eq 1 ]]; then
    echo
    echo "Optional extras. Press Enter to skip any of them; add them later in $env_file."
    if [[ -z "$sms" && -z "$sparrow_token" ]]; then
      read -r -p "Text messages (phone sign-in, order texts) with Sparrow SMS? [y/N] " yn
      if [[ "$yn" =~ ^[Yy] ]]; then sms=sparrow; fi
    fi
    if [[ "$sms" == "sparrow" || -n "$sparrow_token" ]]; then
      sms=sparrow
      ask_optional sparrow_token "Sparrow SMS token (hidden)" hidden
      ask_optional sparrow_from "Sparrow SMS sender identity"
    fi
    ask_optional khalti_key "Khalti secret key (hidden)" hidden
    if [[ -n "$khalti_key" ]]; then ask khalti_mode "Khalti mode (test or live)" test; fi
    ask_optional esewa_code "eSewa merchant (product) code"
    if [[ -n "$esewa_code" ]]; then
      ask_optional esewa_key "eSewa secret key (hidden)" hidden
      ask esewa_mode "eSewa mode (test or live)" test
    fi
    ask_optional sentry_dsn "Sentry (or GlitchTip) DSN for error monitoring"
  fi
  for pair in "khalti_mode:$khalti_mode" "esewa_mode:$esewa_mode"; do
    [[ -z "${pair#*:}" || "${pair#*:}" == test || "${pair#*:}" == live ]] ||
      die "${pair%%:*} must be test or live"
  done
  [[ -z "$sms" || "$sms" == sparrow ]] || die "--sms must be sparrow (the only text provider supported)"
  if [[ "$sms" == sparrow && ( -z "$sparrow_token" || -z "$sparrow_from" ) ]]; then
    warn "Sparrow SMS needs a token and a sender identity: text messages stay off"
    sms="" sparrow_token="" sparrow_from=""
  fi
  if [[ -n "$khalti_key" && -z "$khalti_mode" ]]; then khalti_mode=test; fi
  if [[ -n "$esewa_code" && ( -z "$esewa_key" || -z "$esewa_mode" ) ]]; then
    warn "eSewa needs a product code, a secret key and a mode: eSewa stays off"
    esewa_code="" esewa_key="" esewa_mode=""
  fi
  if [[ -n "$sentry_dsn" && ! "$sentry_dsn" =~ ^https?:// ]]; then die "the Sentry DSN must be an https:// URL"; fi

  umask 077
  cp "$env_template" "$env_file"
  chmod 600 "$env_file"
  gen() { openssl rand -hex 32; }
  env_set ADMIN_HOST "$admin_host"
  env_set STORE_HOST "$store_host"
  env_set ACME_EMAIL "$acme_email"
  env_set DEPLOYMENT_MODE single
  for name in POSTGRES_PASSWORD APP_MIGRATE_PASSWORD APP_USER_PASSWORD APP_WORKER_PASSWORD \
    APP_BACKUP_PASSWORD BETTER_AUTH_SECRET BACKUP_PASSWORD; do
    env_set "$name" "$(gen)"
  done
  env_set SMTP_HOST "$smtp_host"
  env_set SMTP_PORT "$smtp_port"
  env_set SMTP_USER "$smtp_user"
  env_set SMTP_PASSWORD "${smtp_password:-}"
  env_set SMTP_FROM "$smtp_from"
  # Blank stays blank (the template's empty values), which switches the feature off.
  if [[ "$sms" == sparrow ]]; then
    env_set SMS_DRIVER sparrow
    env_set SPARROW_SMS_TOKEN "$sparrow_token"
    env_set SPARROW_SMS_FROM "$sparrow_from"
  fi
  if [[ -n "$khalti_key" ]]; then
    env_set KHALTI_SECRET_KEY "$khalti_key"
    env_set KHALTI_MODE "$khalti_mode"
  fi
  if [[ -n "$esewa_code" ]]; then
    env_set ESEWA_PRODUCT_CODE "$esewa_code"
    env_set ESEWA_SECRET_KEY "$esewa_key"
    env_set ESEWA_MODE "$esewa_mode"
  fi
  if [[ -n "$sentry_dsn" ]]; then
    env_set SENTRY_DSN "$sentry_dsn"
    if [[ -n "$sentry_env" ]]; then env_set SENTRY_ENVIRONMENT "$sentry_env"; fi
  fi
  if [[ "$build" -eq 1 ]]; then
    env_set IMAGE_OWNER local
    env_set IMAGE_TAG local
  elif [[ "$no_pull" -eq 0 && "$(env_get IMAGE_OWNER)" == "your-github-org" ]]; then
    die "IMAGE_OWNER is still a placeholder in .env.example: use a release folder, or pass --build in a checkout"
  fi
  echo "Wrote $env_file (readable only by you). It holds every password; keep a copy of"
  echo "BACKUP_PASSWORD outside this server, or backups cannot be restored."
fi

# ---------------------------------------------------------------------------
# 2. DNS: both hosts must reach this server before Caddy can get certificates
# ---------------------------------------------------------------------------
say "Checking DNS for $admin_host and $store_host"
local_addrs=" $(hostname -I 2>/dev/null || true) "
public_addr="$(curl -fsS --max-time 5 https://ifconfig.me 2>/dev/null || true)"
if [[ -n "$public_addr" ]]; then local_addrs+="$public_addr "; fi
dns_ok=1
for host in "$admin_host" "$store_host"; do
  addrs="$(getent ahosts "$host" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' || true)"
  if [[ -z "$addrs" ]]; then
    warn "$host does not resolve yet"
    dns_ok=0
    continue
  fi
  match=0
  for a in $addrs; do
    if [[ "$local_addrs" == *" $a "* ]]; then match=1; fi
  done
  if [[ "$match" -eq 1 ]]; then
    echo "  $host -> $addrs(this server)"
  else
    warn "$host points to $addrs, which is not this server ($local_addrs)"
    dns_ok=0
  fi
done
if [[ "$dns_ok" -eq 0 ]]; then
  if [[ "$skip_dns" -eq 1 ]]; then
    warn "going on anyway (--skip-dns-check); HTTPS starts working once DNS points here"
  else
    die "point both hosts at this server (A/AAAA records, DNS only if behind Cloudflare), wait for DNS, then run this again. Use --skip-dns-check to go on now."
  fi
fi

if [[ "$interactive" -eq 1 ]]; then
  read -r -p "Start storeforge on this server now? [Y/n] " go
  [[ -z "$go" || "$go" =~ ^[Yy] ]] || die "stopped before starting anything; run again when ready"
fi

# ---------------------------------------------------------------------------
# 3. Images, database, migrations, stack
# ---------------------------------------------------------------------------
if [[ "$build" -eq 1 ]]; then
  say "Building the images from this checkout (several minutes)"
  dc build api web
elif [[ "$no_pull" -eq 1 ]]; then
  say "Using the images already on this server"
  image_owner="$(env_get IMAGE_OWNER)" image_tag="$(env_get IMAGE_TAG)"
  for image in api web; do
    docker image inspect "ghcr.io/$image_owner/storeforge-$image:$image_tag" >/dev/null 2>&1 ||
      die "image ghcr.io/$image_owner/storeforge-$image:$image_tag is not on this server"
  done
else
  say "Pulling the images"
  dc pull --quiet
fi

say "Starting PostgreSQL"
dc up -d --wait --wait-timeout 120 postgres

say "Applying database migrations"
dc run --rm migrate

say "Starting the stack (caddy, web, api, worker)"
dc up -d --remove-orphans --wait --wait-timeout 240
dc ps

# ---------------------------------------------------------------------------
# 4. First owner
# ---------------------------------------------------------------------------
say "First owner"
owner_link=""
# Peer authentication: psql runs as the postgres OS user inside the container.
existing="$(dc exec -T -u postgres postgres psql -d "$(env_get POSTGRES_DB)" -Atc \
  'select count(*) from app.organization' 2>/dev/null || echo "?")"
if [[ "$existing" =~ ^[1-9] ]]; then
  echo "This install already has its business; skipping."
else
  ask owner_email "Owner's email (signs in to the dashboard)"
  check_email "owner email" "$owner_email"
  ask owner_name "Owner's name"
  ask business "Shop name"
  args=(--email "$owner_email" --name "$owner_name" --business "$business")
  if [[ -n "$currency" ]]; then args+=(--currency "$currency"); fi
  if [[ -n "$timezone" ]]; then args+=(--timezone "$timezone"); fi
  if ! out="$(COMPOSE_DIR="$compose_dir" "$script_dir/create-admin.sh" "${args[@]}" 2>&1)"; then
    printf '%s\n' "$out" >&2
    die "creating the first owner failed; fix the cause above and run this script again"
  fi
  printf '%s\n' "$out" | grep -v '^https://' || true
  owner_link="$(grep -m1 '^https://' <<<"$out" || true)"
fi

# ---------------------------------------------------------------------------
# Done
# ---------------------------------------------------------------------------
say "storeforge is running"
echo "  Dashboard: https://$admin_host/admin"
echo "  Shop:      https://$store_host"
if [[ -n "$owner_link" ]]; then
  echo
  echo "Give the owner this one-time link to set a password (expires in 1 hour):"
  echo "  $owner_link"
  echo "If it expires, use 'Forgot password' on the dashboard sign-in page."
fi
echo
echo "The first visit to each host can take a few seconds while Caddy gets its certificate."
echo "Online payments (Khalti, eSewa) are switched on per provider in the dashboard under"
echo "Settings, once their keys are in $env_file; text messages and error monitoring work"
echo "as soon as their values are set."
echo "Before taking real orders, set up off-site backups: fill in the BACKUP_* values in"
echo "$env_file and follow docs/deployment/backup-and-restore.md."
