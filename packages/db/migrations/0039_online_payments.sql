CREATE TABLE "app"."payment_attempt" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"mode" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"provider_ref" text,
	"transaction_id" text,
	"provider_status" text,
	"amount" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"redirect_url" text,
	"expires_at" timestamp with time zone NOT NULL,
	"checked_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_attempt_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "payment_attempt_ref_key" UNIQUE("tenant_id","provider","provider_ref"),
	CONSTRAINT "payment_attempt_provider_check" CHECK ("app"."payment_attempt"."provider" IN ('khalti', 'esewa')),
	CONSTRAINT "payment_attempt_mode_check" CHECK ("app"."payment_attempt"."mode" IN ('test', 'live')),
	CONSTRAINT "payment_attempt_status_check" CHECK ("app"."payment_attempt"."status" IN ('open', 'completed', 'closed', 'review')),
	CONSTRAINT "payment_attempt_amount_check" CHECK ("app"."payment_attempt"."amount" BETWEEN 1 AND 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "app"."payment_attempt" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."refund" DROP CONSTRAINT "refund_order_key";--> statement-breakpoint
ALTER TABLE "app"."payment" DROP CONSTRAINT "payment_method_check";--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" DROP CONSTRAINT "tenant_settings_payment_method_check";--> statement-breakpoint
ALTER TABLE "app"."refund" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "app"."refund" ADD COLUMN "provider_state" text;--> statement-breakpoint
ALTER TABLE "app"."refund" ADD COLUMN "provider_message" text;--> statement-breakpoint
ALTER TABLE "app"."refund" ADD COLUMN "provider_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD COLUMN "online_payment_methods" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."payment_attempt" ADD CONSTRAINT "payment_attempt_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."payment_attempt" ADD CONSTRAINT "payment_attempt_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_attempt_order_idx" ON "app"."payment_attempt" USING btree ("tenant_id","order_id");--> statement-breakpoint
CREATE INDEX "payment_attempt_open_idx" ON "app"."payment_attempt" USING btree ("tenant_id","checked_at") WHERE "app"."payment_attempt"."status" = 'open';--> statement-breakpoint
CREATE INDEX "refund_order_idx" ON "app"."refund" USING btree ("tenant_id","order_id");--> statement-breakpoint
ALTER TABLE "app"."payment" ADD CONSTRAINT "payment_method_check" CHECK ("app"."payment"."method" IN ('cod', 'bank_transfer', 'khalti', 'esewa'));--> statement-breakpoint
ALTER TABLE "app"."refund" ADD CONSTRAINT "refund_provider_state_check" CHECK ("app"."refund"."provider_state" IS NULL OR "app"."refund"."provider_state" IN ('sending', 'failed', 'unknown'));--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD CONSTRAINT "tenant_settings_online_methods_check" CHECK ("app"."tenant_settings"."online_payment_methods" <@ ARRAY['khalti', 'esewa']::text[]);--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD CONSTRAINT "tenant_settings_payment_method_check" CHECK ("app"."tenant_settings"."cod_enabled" OR "app"."tenant_settings"."bank_transfer_instructions" IS NOT NULL OR cardinality("app"."tenant_settings"."online_payment_methods") > 0);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."payment_attempt" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.payment_attempt FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- What was asked for (order, provider, amount) never changes; only how it went.
GRANT SELECT, INSERT ON app.payment_attempt TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, provider_ref, transaction_id, provider_status, redirect_url, expires_at, checked_at, note, updated_at) ON app.payment_attempt TO app_user;
--> statement-breakpoint
GRANT UPDATE (provider_state, provider_message, provider_sent_at) ON app.refund TO app_user;
