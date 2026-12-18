-- Hand-written. Runs as app_owner (src/migrate.ts does SET ROLE app_owner).
-- Only app_owner creates in schema app; the runtime roles may only use it.
REVOKE ALL ON SCHEMA "app" FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA "app" TO app_user, app_worker, app_xtenant;
--> statement-breakpoint
-- The tenant of the current transaction. A missing setting and the empty string a pooled
-- connection holds after an earlier transaction both mean "no tenant" (NULL), so every
-- tenant policy matches nothing and the query fails closed. Do not drop the nullif:
-- ''::uuid raises an error on every reused connection.
CREATE OR REPLACE FUNCTION app.current_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
--> statement-breakpoint
-- The acting staff user of the current transaction, or NULL.
CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.current_tenant_id(), app.current_user_id() TO app_user, app_worker;
--> statement-breakpoint
-- Organization is global (no tenant_id, no RLS). The API reads it and, through Better Auth's
-- organization plugin later, creates and renames organizations. Nobody deletes through the API.
GRANT SELECT, INSERT, UPDATE ON app.organization TO app_user;
--> statement-breakpoint
GRANT SELECT ON app.organization TO app_worker;
