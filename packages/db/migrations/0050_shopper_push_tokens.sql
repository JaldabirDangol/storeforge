CREATE TABLE "app"."customer_push_token" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"token" text NOT NULL,
	"platform" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_push_token_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "customer_push_token_token_check" CHECK ("app"."customer_push_token"."token" ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$' AND char_length("app"."customer_push_token"."token") <= 200),
	CONSTRAINT "customer_push_token_platform_check" CHECK ("app"."customer_push_token"."platform" IN ('ios', 'android'))
);
--> statement-breakpoint
ALTER TABLE "app"."customer_push_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "app"."customer_push_token" ADD CONSTRAINT "customer_push_token_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."customer_push_token" ADD CONSTRAINT "customer_push_token_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_push_token_token_key" ON "app"."customer_push_token" USING btree ("tenant_id","token");--> statement-breakpoint
CREATE INDEX "customer_push_token_customer_idx" ON "app"."customer_push_token" USING btree ("tenant_id","customer_id");--> statement-breakpoint
ALTER TABLE "app"."outbox" ADD CONSTRAINT "outbox_kind_check" CHECK (("app"."outbox"."tenant_id" IS NULL AND "app"."outbox"."kind" IN ('verify-email', 'reset-password'))
          OR ("app"."outbox"."tenant_id" IS NOT NULL AND "app"."outbox"."kind" IN ('invitation', 'shopper-code', 'shopper-delete-code', 'shopper-account-notice', 'sms-code', 'sms-order', 'sms-notice', 'push-order', 'order-placed', 'order-confirmed', 'order-shipped', 'order-tracking-updated', 'order-delivered', 'order-cancelled', 'order-payment-confirmed', 'order-new', 'low-stock', 'return-update', 'return-new', 'support-shopper', 'support-staff')));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."customer_push_token" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.customer_push_token FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The api registers, moves (a device that changed hands) and removes a shopper's tokens; the
-- token itself, once stored, never changes.
GRANT SELECT, INSERT, DELETE ON app.customer_push_token TO app_user;
--> statement-breakpoint
GRANT UPDATE (customer_id, platform, updated_at) ON app.customer_push_token TO app_user;
--> statement-breakpoint
-- The worker finds the devices of an order's customer and forgets those Expo no longer knows.
GRANT SELECT (tenant_id, id, customer_id, token), DELETE ON app.customer_push_token TO app_worker;
