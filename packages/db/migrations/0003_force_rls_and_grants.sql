-- Hand-written. Runs as app_owner (src/migrate.ts does SET ROLE app_owner).
-- drizzle-kit emits ENABLE ROW LEVEL SECURITY but not FORCE. Without FORCE the table owner,
-- and every default view and SECURITY DEFINER function it owns, skips the policies.
-- Every new tenant table needs its FORCE line and its grants in a migration like this one;
-- the CI audit (sql/audit.sql) fails the build when FORCE is missing.
ALTER TABLE app.tenant_settings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.audit_log FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Settings: the API reads and writes its own tenant's row; the worker only reads.
GRANT SELECT, INSERT, UPDATE, DELETE ON app.tenant_settings TO app_user;
--> statement-breakpoint
GRANT SELECT ON app.tenant_settings TO app_worker;
--> statement-breakpoint
-- Audit log is append-only for both runtime roles: no UPDATE, no DELETE.
GRANT SELECT, INSERT ON app.audit_log TO app_user, app_worker;
