#!/usr/bin/env bash
# storeforge: database role bootstrap. Runs once, on the first start of an empty
# PostgreSQL data volume (docker-entrypoint-initdb.d), as the postgres superuser.
#
# What it does:
#   1. Runs the numbered setup files in /storeforge-sql (packages/db/sql, mounted
#      read-only; today 000_roles.sql) in name order with psql against
#      $POSTGRES_DB, stopping at the first error. They belong to packages/db and
#      create the roles (app_owner, app_migrate, app_user, app_worker, app_xtenant,
#      app_backup) and the per-database grants. audit.sql is not a setup file and
#      is skipped (it runs in CI after the migrations).
#      psql variables they may use: db_name, app_migrate_password,
#      app_user_password, app_worker_password, app_backup_password.
#   2. Sets the login password of each login role that exists, from the
#      APP_*_PASSWORD environment variables, so passwords live only in .env.
#      000_roles.sql already does this; the step keeps passwords right if the
#      roles were created another way.
#
# It never drops anything. To run it again on a dev machine, remove the volume:
#   docker compose -f infrastructure/compose/compose.dev.yml down -v
#
# The postgres image may source this file instead of executing it, so it uses a
# subshell function and no `exit`.

storeforge_init_roles() (
  # Subshell body: the shell options below do not leak into the entrypoint.
  set -euo pipefail
  local sql_dir=/storeforge-sql
  local db="${POSTGRES_DB:?POSTGRES_DB is not set}"
  local -a psql_cmd=(
    psql --no-psqlrc -v ON_ERROR_STOP=1
    --username "${POSTGRES_USER:-postgres}" --dbname "$db"
    -v "db_name=$db"
    -v "app_migrate_password=${APP_MIGRATE_PASSWORD:-}"
    -v "app_user_password=${APP_USER_PASSWORD:-}"
    -v "app_worker_password=${APP_WORKER_PASSWORD:-}"
    -v "app_backup_password=${APP_BACKUP_PASSWORD:-}"
  )

  local found=0 file
  if [[ -d "$sql_dir" ]]; then
    while IFS= read -r -d '' file; do
      found=1
      echo "storeforge-init: running ${file##*/}"
      "${psql_cmd[@]}" --file "$file"
    done < <(find "$sql_dir" -maxdepth 1 -type f -name '[0-9]*.sql' -print0 | sort -z)
  fi
  if [[ "$found" -eq 0 ]]; then
    echo "storeforge-init: no SQL files in $sql_dir; roles not created." >&2
    echo "storeforge-init: create them later with the packages/db migrate step." >&2
  fi

  # Login passwords. :'var' makes psql quote the value as a literal; empty values
  # are skipped so a role without a configured password cannot log in.
  "${psql_cmd[@]}" <<'SQL'
SELECT format('ALTER ROLE %I WITH PASSWORD %L', r.rolname, r.pw)
FROM (VALUES
  ('app_migrate', :'app_migrate_password'),
  ('app_user', :'app_user_password'),
  ('app_worker', :'app_worker_password'),
  ('app_backup', :'app_backup_password')
) AS r(rolname, pw)
JOIN pg_roles p ON p.rolname = r.rolname
WHERE r.pw <> '' AND p.rolcanlogin
\gexec
SQL
  echo "storeforge-init: login passwords set for the roles that exist."
)

storeforge_init_roles
