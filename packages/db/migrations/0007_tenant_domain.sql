-- Hand-written prefix (the policy below calls this function). Runs as app_owner.
-- The host a store request is being resolved for, set transaction-locally by the api's host
-- lookup (packages/db src/tenant-domain.ts) with set_config('app.request_host', $1, true). Like
-- app.current_tenant_id(), a missing setting and the empty string a reused pooled connection
-- holds both read as NULL, so the host_lookup policy then matches nothing.
CREATE OR REPLACE FUNCTION app.current_request_host() RETURNS text
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.request_host', true), '') $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.current_request_host() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.current_request_host() TO app_user;
--> statement-breakpoint
CREATE TABLE "app"."tenant_domain" (
	"tenant_id" uuid NOT NULL,
	"host" text NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_domain_pkey" PRIMARY KEY("tenant_id","host"),
	CONSTRAINT "tenant_domain_host_check" CHECK ("app"."tenant_domain"."host" ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$' AND char_length("app"."tenant_domain"."host") <= 253)
);
--> statement-breakpoint
ALTER TABLE "app"."tenant_domain" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD COLUMN "contact_email" text;--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD COLUMN "contact_phone" text;--> statement-breakpoint
ALTER TABLE "app"."tenant_domain" ADD CONSTRAINT "tenant_domain_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_domain_host_key" ON "app"."tenant_domain" USING btree ("host");--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD CONSTRAINT "tenant_settings_contact_email_check" CHECK ("app"."tenant_settings"."contact_email" IS NULL OR (char_length("app"."tenant_settings"."contact_email") <= 254 AND "app"."tenant_settings"."contact_email" ~ '^[^@[:space:]]+@[^@[:space:]]+$'));--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD CONSTRAINT "tenant_settings_contact_phone_check" CHECK ("app"."tenant_settings"."contact_phone" IS NULL OR "app"."tenant_settings"."contact_phone" ~ '^[+]?[0-9][0-9 -]{4,28}[0-9]$');--> statement-breakpoint
CREATE POLICY "host_lookup" ON "app"."tenant_domain" AS PERMISSIVE FOR SELECT TO "app_user" USING (verified_at IS NOT NULL AND host = app.current_request_host());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."tenant_domain" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line (drizzle-kit emits neither FORCE nor grants). Runs as app_owner.
ALTER TABLE app.tenant_domain FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The api reads its own tenant's domains (dashboard, later) and resolves store hosts through
-- the host_lookup policy; it writes domains only with the tenant set (first-owner setup, the
-- dev seed, later the domain settings screen). The worker gets nothing.
GRANT SELECT, INSERT, UPDATE, DELETE ON app.tenant_domain TO app_user;
