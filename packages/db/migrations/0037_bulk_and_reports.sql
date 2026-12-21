CREATE TABLE "app"."stock_alert" (
	"tenant_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"alerted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_alert_pkey" PRIMARY KEY("tenant_id","variant_id")
);
--> statement-breakpoint
ALTER TABLE "app"."stock_alert" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."stock_alert_setting" (
	"tenant_id" uuid NOT NULL,
	"threshold" integer NOT NULL,
	"email_enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_alert_setting_pkey" PRIMARY KEY("tenant_id"),
	CONSTRAINT "stock_alert_setting_threshold_check" CHECK ("app"."stock_alert_setting"."threshold" BETWEEN 0 AND 100000)
);
--> statement-breakpoint
ALTER TABLE "app"."stock_alert_setting" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "app"."order_line" ADD COLUMN "unit_cost" bigint;--> statement-breakpoint
ALTER TABLE "app"."product_variant" ADD COLUMN "cost_amount" bigint;--> statement-breakpoint
ALTER TABLE "app"."stock_alert" ADD CONSTRAINT "stock_alert_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."stock_alert" ADD CONSTRAINT "stock_alert_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "app"."product_variant"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."stock_alert_setting" ADD CONSTRAINT "stock_alert_setting_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."outbox" ADD CONSTRAINT "outbox_kind_check" CHECK (("app"."outbox"."tenant_id" IS NULL AND "app"."outbox"."kind" IN ('verify-email', 'reset-password'))
          OR ("app"."outbox"."tenant_id" IS NOT NULL AND "app"."outbox"."kind" IN ('invitation', 'shopper-code', 'shopper-delete-code', 'order-placed', 'order-confirmed', 'order-shipped', 'order-tracking-updated', 'order-delivered', 'order-cancelled', 'order-payment-confirmed', 'order-new', 'low-stock')));--> statement-breakpoint
ALTER TABLE "app"."product_variant" ADD CONSTRAINT "product_variant_cost_check" CHECK ("app"."product_variant"."cost_amount" IS NULL OR "app"."product_variant"."cost_amount" BETWEEN 0 AND 9007199254740991);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."stock_alert" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."stock_alert_setting" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line: FORCE, grants and the trigger (drizzle-kit emits none). Runs as app_owner.
ALTER TABLE app.stock_alert FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.stock_alert_setting FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.stock_alert TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.stock_alert_setting TO app_user;
--> statement-breakpoint
-- Every order line remembers what the variant cost when it was sold, whichever code wrote it.
-- Runs as the inserting role, so row-level security still limits the lookup to its own store.
CREATE FUNCTION app.order_line_unit_cost() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  SELECT v.cost_amount INTO NEW.unit_cost
    FROM app.product_variant v
   WHERE v.tenant_id = NEW.tenant_id AND v.id = NEW.variant_id;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER order_line_unit_cost BEFORE INSERT ON app.order_line
  FOR EACH ROW EXECUTE FUNCTION app.order_line_unit_cost();
