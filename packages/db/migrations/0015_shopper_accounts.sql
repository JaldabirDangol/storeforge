CREATE TABLE "app"."customer" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"phone" text,
	"email_verified_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "customer_email_check" CHECK ("app"."customer"."email" = lower("app"."customer"."email") AND char_length("app"."customer"."email") BETWEEN 3 AND 254),
	CONSTRAINT "customer_name_check" CHECK ("app"."customer"."name" IS NULL OR char_length("app"."customer"."name") BETWEEN 1 AND 120),
	CONSTRAINT "customer_phone_check" CHECK ("app"."customer"."phone" IS NULL OR char_length("app"."customer"."phone") BETWEEN 1 AND 30)
);
--> statement-breakpoint
ALTER TABLE "app"."customer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."customer_session" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "customer_session_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "customer_session_token_check" CHECK ("app"."customer_session"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "app"."customer_session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."customer_token" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"email" text NOT NULL,
	"code_mac" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "customer_token_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "customer_token_mac_check" CHECK ("app"."customer_token"."code_mac" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "customer_token_attempts_check" CHECK ("app"."customer_token"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."customer_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "app"."customer" ADD CONSTRAINT "customer_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."customer_session" ADD CONSTRAINT "customer_session_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."customer_session" ADD CONSTRAINT "customer_session_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."customer_token" ADD CONSTRAINT "customer_token_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_email_key" ON "app"."customer" USING btree ("tenant_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_session_token_key" ON "app"."customer_session" USING btree ("tenant_id","token_hash");--> statement-breakpoint
CREATE INDEX "customer_session_customer_idx" ON "app"."customer_session" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_token_email_key" ON "app"."customer_token" USING btree ("tenant_id","email");--> statement-breakpoint
ALTER TABLE "app"."outbox" ADD CONSTRAINT "outbox_kind_check" CHECK (("app"."outbox"."tenant_id" IS NULL AND "app"."outbox"."kind" IN ('verify-email', 'reset-password'))
          OR ("app"."outbox"."tenant_id" IS NOT NULL AND "app"."outbox"."kind" IN ('invitation', 'shopper-code')));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."customer" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."customer_session" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."customer_token" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
-- Hand-written from here on (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.customer FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.customer_session FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.customer_token FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- The api only. Sessions are revoked and codes replaced, never deleted; the worker needs none.
GRANT SELECT, INSERT, UPDATE ON app.customer, app.customer_session, app.customer_token TO app_user;
