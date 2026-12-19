CREATE TABLE "app"."fulfillment" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"status" text DEFAULT 'out_for_delivery' NOT NULL,
	"courier" text,
	"tracking_number" text,
	"shipped_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fulfillment_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "fulfillment_order_key" UNIQUE("tenant_id","order_id"),
	CONSTRAINT "fulfillment_status_check" CHECK ("app"."fulfillment"."status" IN ('out_for_delivery', 'delivered'))
);
--> statement-breakpoint
ALTER TABLE "app"."fulfillment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."order_event" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"type" text NOT NULL,
	"actor_user_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_event_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "order_event_type_check" CHECK ("app"."order_event"."type" IN ('placed', 'confirmed', 'shipped', 'tracking_updated', 'delivered', 'cancelled', 'payment_confirmed', 'note'))
);
--> statement-breakpoint
ALTER TABLE "app"."order_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."refund" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refund_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "refund_order_key" UNIQUE("tenant_id","order_id"),
	CONSTRAINT "refund_amount_check" CHECK ("app"."refund"."amount" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "app"."refund" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."payment" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "app"."payment" ADD COLUMN "confirmed_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."payment" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."fulfillment" ADD CONSTRAINT "fulfillment_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."fulfillment" ADD CONSTRAINT "fulfillment_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."order_event" ADD CONSTRAINT "order_event_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."order_event" ADD CONSTRAINT "order_event_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."refund" ADD CONSTRAINT "refund_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."refund" ADD CONSTRAINT "refund_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_event_order_idx" ON "app"."order_event" USING btree ("tenant_id","order_id","created_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."fulfillment" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."order_event" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."refund" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.fulfillment FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.order_event FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.refund FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.fulfillment TO app_user;
--> statement-breakpoint
-- History and refunds are never rewritten.
GRANT SELECT, INSERT ON app.order_event, app.refund TO app_user;
--> statement-breakpoint
-- Staff change only statuses: what the shopper bought stays as it was.
GRANT UPDATE (status, updated_at) ON app."order" TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, reference, confirmed_by_user_id, confirmed_at, updated_at) ON app.payment TO app_user;
