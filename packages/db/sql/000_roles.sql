-- StoreForge database roles and per-database hardening.
--
-- Run once per install by a superuser, connected to the application's database, before the
-- migrations. Safe to run again: it creates what is missing and resets attributes, passwords
-- and grants to what is written here.
--
--   psql "$SUPERUSER_URL" -v ON_ERROR_STOP=1 \
--     -v app_migrate_password="$APP_MIGRATE_PASSWORD" \
--     -v app_user_password="$APP_USER_PASSWORD" \
--     -v app_worker_password="$APP_WORKER_PASSWORD" \
--     -v app_backup_password="$APP_BACKUP_PASSWORD" \
--     -f sql/000_roles.sql
--
-- (src/migrate.ts runs the same file when given a superuser URL; it fills the four
-- :'variables' the way psql does.) No password is written in this file.
--
-- Roles are cluster-wide; the grants on the database and on schema public are per database.
-- Role design: Phase 0 architecture proposal, Issue 2 (checked by the RLS spike, 33/33).

BEGIN;

-- Passwords travel as transaction-local settings so the DO block below can read them.
-- The outer SELECT prints only a count, so psql does not echo the passwords.
SELECT count(*) AS passwords_loaded FROM (
  SELECT set_config('storeforge.app_migrate_password', :'app_migrate_password', true),
         set_config('storeforge.app_user_password', :'app_user_password', true),
         set_config('storeforge.app_worker_password', :'app_worker_password', true),
         set_config('storeforge.app_backup_password', :'app_backup_password', true)
) AS loaded;

DO $roles$
DECLARE
  -- name, attributes (also applied to an existing role), password setting or NULL for NOLOGIN
  r record;
  pw text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- Owns the schema, tables, policies and views. Nobody logs in as it.
      ('app_owner',   'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT', NULL),
      -- Migration login. Inherits nothing; SET ROLE app_owner for schema changes,
      -- SET ROLE app_xtenant for cross-tenant data backfills.
      ('app_migrate', 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 2', 'storeforge.app_migrate_password'),
      -- The API's runtime login.
      ('app_user',    'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 40', 'storeforge.app_user_password'),
      -- The worker's runtime login. No BYPASSRLS: it runs each job with that job's tenant set.
      ('app_worker',  'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 5', 'storeforge.app_worker_password'),
      -- Owns the few reviewed cross-tenant SECURITY DEFINER functions. Nobody logs in as it.
      ('app_xtenant', 'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS INHERIT', NULL),
      -- pg_dump only: reads everything, writes nothing.
      ('app_backup',  'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS INHERIT CONNECTION LIMIT 2', 'storeforge.app_backup_password')
    ) AS t(name, attrs, pw_setting)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r.name) THEN
      BEGIN
        EXECUTE format('CREATE ROLE %I', r.name);
      EXCEPTION WHEN duplicate_object THEN
        NULL; -- created concurrently by another session: fine, ALTER below sets it up
      END;
    END IF;
    EXECUTE format('ALTER ROLE %I %s', r.name, r.attrs);
    IF r.pw_setting IS NULL THEN
      EXECUTE format('ALTER ROLE %I PASSWORD NULL', r.name);
    ELSE
      pw := current_setting(r.pw_setting, true);
      IF pw IS NULL OR length(pw) = 0 THEN
        RAISE EXCEPTION 'password for role % is missing (psql variable %)', r.name, replace(r.pw_setting, 'storeforge.', '');
      END IF;
      EXECUTE format('ALTER ROLE %I PASSWORD %L', r.name, pw);
    END IF;
  END LOOP;
END
$roles$;

-- Memberships (PostgreSQL 16+ grant options). app_migrate can switch to app_owner and
-- app_xtenant but does not inherit their rights.
GRANT app_owner TO app_migrate WITH INHERIT FALSE, SET TRUE;
GRANT app_xtenant TO app_migrate WITH INHERIT FALSE, SET TRUE;
GRANT pg_read_all_data TO app_backup;

-- Remove any membership the runtime roles should not have (for example from an earlier,
-- hand-made setup). Nobody but app_migrate may be a member of app_owner or app_xtenant.
DO $members$
DECLARE
  m record;
BEGIN
  FOR m IN
    SELECT r.rolname AS role_name, u.rolname AS member_name
      FROM pg_auth_members am
      JOIN pg_roles r ON r.oid = am.roleid
      JOIN pg_roles u ON u.oid = am.member
     WHERE r.rolname IN ('app_owner', 'app_xtenant')
       AND u.rolname <> 'app_migrate'
       AND NOT u.rolsuper
  LOOP
    EXECUTE format('REVOKE %I FROM %I', m.role_name, m.member_name);
  END LOOP;
END
$members$;

-- This database: only the application roles connect; app_owner may create schemas
-- (the migrations create schema app and the migrator's own bookkeeping schema).
DO $database$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO app_migrate, app_user, app_worker, app_backup', current_database());
  EXECUTE format('GRANT CREATE ON DATABASE %I TO app_owner', current_database());
END
$database$;

-- Nobody but the superuser creates objects in schema public.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

COMMIT;
