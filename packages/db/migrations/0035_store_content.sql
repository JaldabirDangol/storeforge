CREATE TABLE "app"."store_page" (
	"tenant_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_page_pkey" PRIMARY KEY("tenant_id","slug"),
	CONSTRAINT "store_page_slug_check" CHECK ("app"."store_page"."slug" IN ('privacy', 'terms', 'returns', 'about', 'contact')),
	CONSTRAINT "store_page_title_check" CHECK (char_length("app"."store_page"."title") BETWEEN 1 AND 120),
	CONSTRAINT "store_page_body_check" CHECK (char_length("app"."store_page"."body") BETWEEN 1 AND 20000),
	CONSTRAINT "store_page_version_check" CHECK ("app"."store_page"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "app"."store_page" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."product" ADD COLUMN "specifications" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."product" ADD COLUMN "video_url" text;--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD COLUMN "ga_measurement_id" text;--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD COLUMN "meta_pixel_id" text;--> statement-breakpoint
ALTER TABLE "app"."store_page" ADD CONSTRAINT "store_page_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product" ADD CONSTRAINT "product_specifications_check" CHECK (jsonb_typeof("app"."product"."specifications") = 'array' AND jsonb_array_length("app"."product"."specifications") <= 30);--> statement-breakpoint
ALTER TABLE "app"."product" ADD CONSTRAINT "product_video_url_check" CHECK ("app"."product"."video_url" IS NULL OR (char_length("app"."product"."video_url") <= 300 AND "app"."product"."video_url" ~ '^https://'));--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD CONSTRAINT "tenant_settings_ga_id_check" CHECK ("app"."tenant_settings"."ga_measurement_id" IS NULL OR "app"."tenant_settings"."ga_measurement_id" ~ '^G-[A-Z0-9]{4,20}$');--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD CONSTRAINT "tenant_settings_meta_pixel_check" CHECK ("app"."tenant_settings"."meta_pixel_id" IS NULL OR "app"."tenant_settings"."meta_pixel_id" ~ '^[0-9]{5,20}$');--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."store_page" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.store_page FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.store_page TO app_user;
