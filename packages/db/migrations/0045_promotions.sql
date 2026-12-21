CREATE TABLE "app"."promotion" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"per_customer_limit" integer,
	"stock_limit" integer,
	"units_sold" integer DEFAULT 0 NOT NULL,
	"currency" char(3) NOT NULL,
	"rules" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotion_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "promotion_kind_check" CHECK ("app"."promotion"."kind" IN ('flash_sale', 'product_discount', 'order_discount', 'quantity_tier', 'buy_x_get_y', 'bundle', 'free_shipping')),
	CONSTRAINT "promotion_currency_check" CHECK ("app"."promotion"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "promotion_window_check" CHECK ("app"."promotion"."starts_at" IS NULL OR "app"."promotion"."ends_at" IS NULL OR "app"."promotion"."ends_at" > "app"."promotion"."starts_at"),
	CONSTRAINT "promotion_limit_check" CHECK (("app"."promotion"."per_customer_limit" IS NULL OR "app"."promotion"."per_customer_limit" >= 1) AND "app"."promotion"."units_sold" >= 0 AND ("app"."promotion"."stock_limit" IS NULL OR ("app"."promotion"."stock_limit" >= 1 AND "app"."promotion"."units_sold" <= "app"."promotion"."stock_limit")))
);
--> statement-breakpoint
ALTER TABLE "app"."promotion" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."promotion_redemption" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"promotion_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"units" integer DEFAULT 0 NOT NULL,
	"amount" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	CONSTRAINT "promotion_redemption_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "promotion_redemption_order_key" UNIQUE("tenant_id","order_id","promotion_id"),
	CONSTRAINT "promotion_redemption_check" CHECK ("app"."promotion_redemption"."units" >= 0 AND "app"."promotion_redemption"."amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."promotion_redemption" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."discount" DROP CONSTRAINT "discount_value_check";--> statement-breakpoint
ALTER TABLE "app"."discount" ADD COLUMN "per_customer_limit" integer;--> statement-breakpoint
ALTER TABLE "app"."discount" ADD COLUMN "first_order_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."order" ADD COLUMN "applied_discounts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."order_line" ADD COLUMN "discount_amount" bigint;--> statement-breakpoint
ALTER TABLE "app"."promotion" ADD CONSTRAINT "promotion_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."promotion_redemption" ADD CONSTRAINT "promotion_redemption_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."promotion_redemption" ADD CONSTRAINT "promotion_redemption_promotion_fk" FOREIGN KEY ("tenant_id","promotion_id") REFERENCES "app"."promotion"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."promotion_redemption" ADD CONSTRAINT "promotion_redemption_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "promotion_created_idx" ON "app"."promotion" USING btree ("tenant_id","created_at","id");--> statement-breakpoint
CREATE INDEX "promotion_live_idx" ON "app"."promotion" USING btree ("tenant_id","ends_at") WHERE "app"."promotion"."active";--> statement-breakpoint
CREATE INDEX "promotion_redemption_promotion_idx" ON "app"."promotion_redemption" USING btree ("tenant_id","promotion_id");--> statement-breakpoint
ALTER TABLE "app"."discount" ADD CONSTRAINT "discount_per_customer_check" CHECK ("app"."discount"."per_customer_limit" IS NULL OR "app"."discount"."per_customer_limit" >= 1);--> statement-breakpoint
ALTER TABLE "app"."discount" ADD CONSTRAINT "discount_value_check" CHECK (("app"."discount"."type" = 'percent' AND "app"."discount"."percent_off" IS NOT NULL AND "app"."discount"."percent_off" BETWEEN 1 AND 100 AND "app"."discount"."amount_off" IS NULL) OR ("app"."discount"."type" = 'fixed' AND "app"."discount"."amount_off" IS NOT NULL AND "app"."discount"."amount_off" BETWEEN 1 AND 9007199254740991 AND "app"."discount"."percent_off" IS NULL) OR ("app"."discount"."type" = 'free_shipping' AND "app"."discount"."percent_off" IS NULL AND "app"."discount"."amount_off" IS NULL));--> statement-breakpoint
ALTER TABLE "app"."order_line" ADD CONSTRAINT "order_line_discount_check" CHECK ("app"."order_line"."discount_amount" IS NULL OR "app"."order_line"."discount_amount" BETWEEN 0 AND "app"."order_line"."line_total");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."promotion" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."promotion_redemption" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line (drizzle-kit emits neither FORCE nor grants). Runs as app_owner.
ALTER TABLE app.promotion FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.promotion_redemption FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app.promotion TO app_user;
--> statement-breakpoint
-- Redemptions are history; a cancelled order only marks its row released.
GRANT SELECT, INSERT ON app.promotion_redemption TO app_user;
--> statement-breakpoint
GRANT UPDATE (released_at) ON app.promotion_redemption TO app_user;
