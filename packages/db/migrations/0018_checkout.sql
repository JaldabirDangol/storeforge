CREATE TABLE "app"."order" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"number" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"customer_id" uuid,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"province" text NOT NULL,
	"district" text NOT NULL,
	"municipality" text NOT NULL,
	"street" text NOT NULL,
	"landmark" text,
	"delivery_zone_name" text NOT NULL,
	"delivery_rate_name" text NOT NULL,
	"currency" char(3) NOT NULL,
	"subtotal" bigint NOT NULL,
	"discount_amount" bigint NOT NULL,
	"discount_code" text,
	"delivery_amount" bigint NOT NULL,
	"total" bigint NOT NULL,
	"access_token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "order_number_key" UNIQUE("tenant_id","number"),
	CONSTRAINT "order_status_check" CHECK ("app"."order"."status" IN ('pending', 'confirmed', 'fulfilled', 'cancelled')),
	CONSTRAINT "order_number_check" CHECK ("app"."order"."number" >= 1),
	CONSTRAINT "order_currency_check" CHECK ("app"."order"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "order_amounts_check" CHECK ("app"."order"."subtotal" BETWEEN 0 AND 9007199254740991 AND "app"."order"."discount_amount" BETWEEN 0 AND "app"."order"."subtotal" AND "app"."order"."delivery_amount" BETWEEN 0 AND 9007199254740991 AND "app"."order"."total" BETWEEN 0 AND 9007199254740991 AND "app"."order"."total" = "app"."order"."subtotal" - "app"."order"."discount_amount" + "app"."order"."delivery_amount"),
	CONSTRAINT "order_access_token_hash_check" CHECK ("app"."order"."access_token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "app"."order" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."order_counter" (
	"tenant_id" uuid NOT NULL,
	"last_number" integer NOT NULL,
	CONSTRAINT "order_counter_pkey" PRIMARY KEY("tenant_id")
);
--> statement-breakpoint
ALTER TABLE "app"."order_counter" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."order_line" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"variant_id" uuid,
	"product_title" text NOT NULL,
	"variant_label" text,
	"sku" text,
	"unit_price" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"line_total" bigint NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "order_line_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "order_line_amounts_check" CHECK ("app"."order_line"."quantity" >= 1 AND "app"."order_line"."unit_price" >= 0 AND "app"."order_line"."line_total" = "app"."order_line"."unit_price" * "app"."order_line"."quantity" AND "app"."order_line"."line_total" <= 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "app"."order_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."payment" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"method" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"amount" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"instructions" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "payment_order_key" UNIQUE("tenant_id","order_id"),
	CONSTRAINT "payment_method_check" CHECK ("app"."payment"."method" IN ('cod', 'bank_transfer')),
	CONSTRAINT "payment_status_check" CHECK ("app"."payment"."status" IN ('pending', 'paid')),
	CONSTRAINT "payment_amount_check" CHECK ("app"."payment"."amount" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "app"."payment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."order" ADD CONSTRAINT "order_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."order" ADD CONSTRAINT "order_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."order_counter" ADD CONSTRAINT "order_counter_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."order_line" ADD CONSTRAINT "order_line_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."order_line" ADD CONSTRAINT "order_line_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."order_line" ADD CONSTRAINT "order_line_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "app"."product_variant"("tenant_id","id") ON DELETE set null ("variant_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."payment" ADD CONSTRAINT "payment_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."payment" ADD CONSTRAINT "payment_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_status_idx" ON "app"."order" USING btree ("tenant_id","status","created_at");--> statement-breakpoint
CREATE INDEX "order_customer_idx" ON "app"."order" USING btree ("tenant_id","customer_id") WHERE "app"."order"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "order_line_order_idx" ON "app"."order_line" USING btree ("tenant_id","order_id");--> statement-breakpoint
CREATE INDEX "order_line_variant_idx" ON "app"."order_line" USING btree ("tenant_id","variant_id");--> statement-breakpoint
ALTER TABLE "app"."discount_redemption" ADD CONSTRAINT "discount_redemption_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."order" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."order_counter" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."order_line" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."payment" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
-- Hand-written below this line: the column list on order_line_variant_fk's ON DELETE SET NULL
-- above (without it PostgreSQL would also null tenant_id), then FORCE and grants (drizzle-kit
-- emits neither). Runs as app_owner.
ALTER TABLE app.order_counter FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app."order" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.order_line FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.payment FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.order_counter TO app_user;
--> statement-breakpoint
-- The api places orders and reads them. Changing one (order management, task 23) gets its own grant.
GRANT SELECT, INSERT ON app."order", app.order_line, app.payment TO app_user;
