CREATE TABLE "app"."product_image" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"asset_key" text NOT NULL,
	"alt_text" text,
	"position" integer DEFAULT 0 NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"source_format" text NOT NULL,
	"variants" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_image_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "product_image_asset_key_check" CHECK ("app"."product_image"."asset_key" ~ '^[0-9a-f]{32}$'),
	CONSTRAINT "product_image_alt_check" CHECK ("app"."product_image"."alt_text" IS NULL OR char_length("app"."product_image"."alt_text") <= 300),
	CONSTRAINT "product_image_position_check" CHECK ("app"."product_image"."position" BETWEEN 0 AND 1000),
	CONSTRAINT "product_image_size_check" CHECK ("app"."product_image"."width" BETWEEN 1 AND 20000 AND "app"."product_image"."height" BETWEEN 1 AND 20000),
	CONSTRAINT "product_image_format_check" CHECK ("app"."product_image"."source_format" IN ('jpeg', 'png', 'webp', 'avif'))
);
--> statement-breakpoint
ALTER TABLE "app"."product_image" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."product_image" ADD CONSTRAINT "product_image_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_image" ADD CONSTRAINT "product_image_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_image_asset_key" ON "app"."product_image" USING btree ("tenant_id","asset_key");--> statement-breakpoint
CREATE INDEX "product_image_product_idx" ON "app"."product_image" USING btree ("tenant_id","product_id","position","id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product_image" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
-- Hand-written below this line (drizzle-kit emits neither FORCE nor grants). Runs as app_owner.
ALTER TABLE app.product_image FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app.product_image TO app_user;
