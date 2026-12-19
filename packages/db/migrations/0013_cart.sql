CREATE TABLE "app"."cart" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"customer_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "cart_token_hash_check" CHECK ("app"."cart"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "app"."cart" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."cart_item" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"cart_id" uuid NOT NULL,
	"variant_id" uuid,
	"product_title" text NOT NULL,
	"variant_label" text,
	"quantity" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_item_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "cart_item_quantity_check" CHECK ("app"."cart_item"."quantity" BETWEEN 1 AND 999)
);
--> statement-breakpoint
ALTER TABLE "app"."cart_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."cart" ADD CONSTRAINT "cart_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."cart_item" ADD CONSTRAINT "cart_item_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."cart_item" ADD CONSTRAINT "cart_item_cart_fk" FOREIGN KEY ("tenant_id","cart_id") REFERENCES "app"."cart"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."cart_item" ADD CONSTRAINT "cart_item_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "app"."product_variant"("tenant_id","id") ON DELETE set null ("variant_id") ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cart_token_hash_key" ON "app"."cart" USING btree ("tenant_id","token_hash");--> statement-breakpoint
CREATE INDEX "cart_customer_idx" ON "app"."cart" USING btree ("tenant_id","customer_id") WHERE "app"."cart"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "cart_expires_idx" ON "app"."cart" USING btree ("tenant_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cart_item_variant_key" ON "app"."cart_item" USING btree ("tenant_id","cart_id","variant_id");--> statement-breakpoint
CREATE INDEX "cart_item_variant_idx" ON "app"."cart_item" USING btree ("tenant_id","variant_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."cart" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."cart_item" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written: the column list on cart_item_variant_fk's ON DELETE SET NULL above (without it
-- PostgreSQL would also null tenant_id), then FORCE and grants (drizzle-kit emits neither).
ALTER TABLE app.cart FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.cart_item FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The api keeps the carts of its own tenant, and deletes expired ones.
GRANT SELECT, INSERT, UPDATE, DELETE ON app.cart, app.cart_item TO app_user;
