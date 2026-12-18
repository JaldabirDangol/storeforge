#!/usr/bin/env bash
# storeforge: create the first dashboard administrator.
#
# Placeholder. Staff sign-in (Better Auth, staff only, behind the api's own auth
# layer) is not built yet, so there is no administrator to create. When it lands,
# this script will run the api image's CLI against the running stack:
#
#   docker compose run --rm api node dist/cli.js create-admin --email <address>
#
# and print a one-time sign-in link for the admin host. Until then it does nothing
# and exits with status 2 so that install scripts do not mistake it for success.

set -euo pipefail

cat >&2 <<'MSG'
create-admin: not available yet.
The first administrator can be created once staff sign-in (Better Auth) ships.
Nothing was changed.
MSG
exit 2
