CREATE TABLE "app"."idempotency_key" (
	"tenant_id" uuid NOT NULL,
	"key" text NOT NULL,
	"request_hash" text NOT NULL,
	"status" text NOT NULL,
	"response_status" integer,
	"response_body" json,
	"locked_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_key_pkey" PRIMARY KEY("tenant_id","key"),
	CONSTRAINT "idempotency_key_key_check" CHECK ("app"."idempotency_key"."key" ~ '^[\x21-\x7E]{1,255}$'),
	CONSTRAINT "idempotency_key_request_hash_check" CHECK ("app"."idempotency_key"."request_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "idempotency_key_status_check" CHECK (("app"."idempotency_key"."status" = 'in_progress' AND "app"."idempotency_key"."response_status" IS NULL)
        OR ("app"."idempotency_key"."status" = 'completed' AND "app"."idempotency_key"."response_status" IS NOT NULL
            AND "app"."idempotency_key"."response_status" BETWEEN 100 AND 599))
);
--> statement-breakpoint
ALTER TABLE "app"."idempotency_key" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."idempotency_key" ADD CONSTRAINT "idempotency_key_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."idempotency_key" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line (drizzle-kit emits neither FORCE nor grants). Runs as app_owner.
ALTER TABLE app.idempotency_key FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The API claims, completes and releases keys for its own tenant. The worker gets nothing:
-- purging expired rows across tenants will be a reviewed SECURITY DEFINER function.
GRANT SELECT, INSERT, UPDATE, DELETE ON app.idempotency_key TO app_user;
