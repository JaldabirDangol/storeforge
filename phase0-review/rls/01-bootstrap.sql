-- Throwaway RLS spike for the Phase 0 review (issue 2). Not product code.
-- Run as the cluster superuser against an empty database.
-- psql -h 127.0.0.1 -p 5442 -U postgres -d rlsspike -v ON_ERROR_STOP=1 -f 01-bootstrap.sql

-- ---------- roles ----------
-- Owns every table, view and function. Nobody logs in as it.
CREATE ROLE app_owner NOLOGIN NOBYPASSRLS;
-- Migration credential. Can SET ROLE app_owner, but does not inherit its rights,
-- so it is not treated as the table owner unless a migration says SET ROLE.
CREATE ROLE app_migrate LOGIN NOBYPASSRLS PASSWORD 'migrate';
GRANT app_owner TO app_migrate WITH INHERIT FALSE, SET TRUE;
-- The API's runtime credential.
CREATE ROLE app_user LOGIN NOBYPASSRLS NOINHERIT PASSWORD 'user' CONNECTION LIMIT 40;
-- The worker's runtime credential. No BYPASSRLS.
CREATE ROLE app_worker LOGIN NOBYPASSRLS NOINHERIT PASSWORD 'worker' CONNECTION LIMIT 5;
-- Owns the few cross-tenant maintenance functions. BYPASSRLS, but nobody can log in
-- as it and nobody is a member of it, so it is reached only through those functions.
CREATE ROLE app_xtenant NOLOGIN BYPASSRLS;
GRANT app_xtenant TO app_migrate WITH INHERIT FALSE, SET TRUE;
-- Backups only: reads everything, writes nothing.
CREATE ROLE app_backup LOGIN BYPASSRLS PASSWORD 'backup' CONNECTION LIMIT 2;
GRANT pg_read_all_data TO app_backup;

-- ---------- schema ----------
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA app AUTHORIZATION app_owner;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO app_user, app_worker, app_xtenant;

SET ROLE app_owner;

-- Reads the tenant for this transaction. Empty string and missing both mean "no tenant".
CREATE FUNCTION app.current_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE TABLE app.tenant (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE
);

CREATE TABLE app.product (
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  price_minor bigint NOT NULL,
  is_archived boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id, id)
);

-- Outbox / job table: written by the API inside the business transaction,
-- claimed by the worker across tenants.
CREATE TABLE app.job (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  kind text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  run_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz
);
CREATE INDEX job_claim_idx ON app.job (run_at) WHERE locked_at IS NULL;

CREATE TABLE app.customer_session (
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  token_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, token_hash)
);

-- ---------- row-level security ----------
ALTER TABLE app.product ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.product FORCE ROW LEVEL SECURITY;
ALTER TABLE app.job ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.job FORCE ROW LEVEL SECURITY;
ALTER TABLE app.customer_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.customer_session FORCE ROW LEVEL SECURITY;

-- The permissive policy is what grants access. Without at least one permissive
-- policy, every row is hidden, whatever the restrictive policies say.
CREATE POLICY tenant_isolation ON app.product AS PERMISSIVE FOR ALL
  TO app_user, app_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY tenant_isolation ON app.customer_session AS PERMISSIVE FOR ALL
  TO app_user, app_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

-- Jobs: the API sees and enqueues only its tenant's jobs ...
CREATE POLICY tenant_isolation ON app.job AS PERMISSIVE FOR ALL
  TO app_user
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- ... the worker can see and claim every tenant's jobs, and only on this table.
CREATE POLICY worker_claim ON app.job AS PERMISSIVE FOR SELECT
  TO app_worker USING (true);
CREATE POLICY worker_lock ON app.job AS PERMISSIVE FOR UPDATE
  TO app_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_delete ON app.job AS PERMISSIVE FOR DELETE
  TO app_worker USING (true);

-- A view that respects the caller's policies.
CREATE VIEW app.product_active WITH (security_invoker = true) AS
  SELECT tenant_id, id, name, price_minor FROM app.product WHERE NOT is_archived;

-- ---------- grants ----------
GRANT EXECUTE ON FUNCTION app.current_tenant_id() TO app_user, app_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.product, app.customer_session TO app_user;
GRANT SELECT ON app.product_active TO app_user;
GRANT SELECT ON app.tenant TO app_user, app_worker;
GRANT SELECT, INSERT ON app.job TO app_user;
-- The worker gets only what its jobs touch.
GRANT SELECT, UPDATE, DELETE ON app.job TO app_worker;
GRANT SELECT, UPDATE ON app.product TO app_worker;
RESET ROLE;

-- ---------- cross-tenant maintenance, run by the worker ----------
-- Owned by app_xtenant (BYPASSRLS, NOLOGIN). search_path pinned. Only app_worker may call it.
GRANT SELECT, DELETE ON app.customer_session TO app_xtenant;
CREATE FUNCTION app.purge_expired_customer_sessions() RETURNS bigint
  LANGUAGE sql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$ WITH d AS (DELETE FROM app.customer_session WHERE expires_at < now() RETURNING 1)
        SELECT count(*) FROM d $$;
ALTER FUNCTION app.purge_expired_customer_sessions() OWNER TO app_xtenant;
REVOKE ALL ON FUNCTION app.purge_expired_customer_sessions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.purge_expired_customer_sessions() TO app_worker;
