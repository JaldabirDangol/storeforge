CREATE TABLE "app"."shipping_rate" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"name" text NOT NULL,
	"amount" bigint NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "shipping_rate_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "shipping_rate_name_check" CHECK (char_length("app"."shipping_rate"."name") BETWEEN 1 AND 80),
	CONSTRAINT "shipping_rate_amount_check" CHECK ("app"."shipping_rate"."amount" BETWEEN 0 AND 9007199254740991),
	CONSTRAINT "shipping_rate_position_check" CHECK ("app"."shipping_rate"."position" BETWEEN 0 AND 100000)
);
--> statement-breakpoint
ALTER TABLE "app"."shipping_rate" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."shipping_zone" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"name" text NOT NULL,
	"regions" text[] DEFAULT '{}'::text[] NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipping_zone_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "shipping_zone_name_check" CHECK (char_length("app"."shipping_zone"."name") BETWEEN 1 AND 80),
	CONSTRAINT "shipping_zone_regions_check" CHECK (cardinality("app"."shipping_zone"."regions") <= 100),
	CONSTRAINT "shipping_zone_position_check" CHECK ("app"."shipping_zone"."position" BETWEEN 0 AND 100000)
);
--> statement-breakpoint
ALTER TABLE "app"."shipping_zone" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."storefront_theme" (
	"tenant_id" uuid NOT NULL,
	"logo_ref" text,
	"brand_color" text,
	"heading_font" text,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storefront_theme_pkey" PRIMARY KEY("tenant_id"),
	CONSTRAINT "storefront_theme_logo_ref_check" CHECK ("app"."storefront_theme"."logo_ref" IS NULL OR char_length("app"."storefront_theme"."logo_ref") BETWEEN 1 AND 2000),
	CONSTRAINT "storefront_theme_brand_color_check" CHECK ("app"."storefront_theme"."brand_color" IS NULL OR "app"."storefront_theme"."brand_color" ~ '^#[0-9a-f]{6}$'),
	CONSTRAINT "storefront_theme_heading_font_check" CHECK ("app"."storefront_theme"."heading_font" IS NULL OR "app"."storefront_theme"."heading_font" ~ '^[a-z0-9-]{1,40}$'),
	CONSTRAINT "storefront_theme_version_check" CHECK ("app"."storefront_theme"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "app"."storefront_theme" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD COLUMN "bank_transfer_instructions" text;--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."shipping_rate" ADD CONSTRAINT "shipping_rate_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."shipping_rate" ADD CONSTRAINT "shipping_rate_zone_fk" FOREIGN KEY ("tenant_id","zone_id") REFERENCES "app"."shipping_zone"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."shipping_zone" ADD CONSTRAINT "shipping_zone_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."storefront_theme" ADD CONSTRAINT "storefront_theme_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shipping_rate_zone_idx" ON "app"."shipping_rate" USING btree ("tenant_id","zone_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "shipping_zone_name_key" ON "app"."shipping_zone" USING btree ("tenant_id","name");--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD CONSTRAINT "tenant_settings_bank_transfer_check" CHECK ("app"."tenant_settings"."bank_transfer_instructions" IS NULL OR char_length("app"."tenant_settings"."bank_transfer_instructions") BETWEEN 1 AND 2000);--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD CONSTRAINT "tenant_settings_version_check" CHECK ("app"."tenant_settings"."version" >= 1);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."shipping_rate" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."shipping_zone" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."storefront_theme" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line (drizzle-kit emits neither FORCE nor grants). Runs as app_owner.
ALTER TABLE app.storefront_theme FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.shipping_zone FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.shipping_rate FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The api reads and writes the branding and delivery rates of its own tenant (the storefront
-- reads the theme the same way, with the store's tenant set). The worker needs none of it yet.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  app.storefront_theme, app.shipping_zone, app.shipping_rate
  TO app_user;
