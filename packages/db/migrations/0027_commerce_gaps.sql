CREATE TABLE "app"."blocked_contact" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"kind" text NOT NULL,
	"value" text NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocked_contact_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "blocked_contact_value_key" UNIQUE("tenant_id","kind","value"),
	CONSTRAINT "blocked_contact_kind_check" CHECK ("app"."blocked_contact"."kind" IN ('phone', 'email')),
	CONSTRAINT "blocked_contact_value_check" CHECK (char_length("app"."blocked_contact"."value") BETWEEN 3 AND 254)
);
--> statement-breakpoint
ALTER TABLE "app"."blocked_contact" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."order_event" DROP CONSTRAINT "order_event_type_check";--> statement-breakpoint
ALTER TABLE "app"."outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "app"."refund" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."refund" ADD COLUMN "paid_reference" text;--> statement-breakpoint
ALTER TABLE "app"."refund" ADD COLUMN "paid_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD COLUMN "cod_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."blocked_contact" ADD CONSTRAINT "blocked_contact_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."order_event" ADD CONSTRAINT "order_event_type_check" CHECK ("app"."order_event"."type" IN ('placed', 'confirmed', 'shipped', 'tracking_updated', 'delivered', 'cancelled', 'payment_confirmed', 'note', 'refunded'));--> statement-breakpoint
ALTER TABLE "app"."outbox" ADD CONSTRAINT "outbox_kind_check" CHECK (("app"."outbox"."tenant_id" IS NULL AND "app"."outbox"."kind" IN ('verify-email', 'reset-password'))
          OR ("app"."outbox"."tenant_id" IS NOT NULL AND "app"."outbox"."kind" IN ('invitation', 'shopper-code', 'order-placed', 'order-confirmed', 'order-shipped', 'order-tracking-updated', 'order-delivered', 'order-cancelled', 'order-payment-confirmed', 'order-new')));--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD CONSTRAINT "tenant_settings_payment_method_check" CHECK ("app"."tenant_settings"."cod_enabled" OR "app"."tenant_settings"."bank_transfer_instructions" IS NOT NULL);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."blocked_contact" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.blocked_contact FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.blocked_contact TO app_user;
--> statement-breakpoint
-- A refund is still never rewritten; staff only record that it was sent.
GRANT UPDATE (paid_at, paid_reference, paid_by_user_id) ON app.refund TO app_user;
