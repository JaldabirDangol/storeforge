CREATE TABLE "app"."category" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"position" integer DEFAULT 0 NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "category_slug_check" CHECK ("app"."category"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("app"."category"."slug") <= 80),
	CONSTRAINT "category_name_check" CHECK (char_length("app"."category"."name") BETWEEN 1 AND 120),
	CONSTRAINT "category_description_check" CHECK ("app"."category"."description" IS NULL OR char_length("app"."category"."description") <= 2000),
	CONSTRAINT "category_parent_not_self_check" CHECK ("app"."category"."parent_id" IS NULL OR "app"."category"."parent_id" <> "app"."category"."id"),
	CONSTRAINT "category_position_check" CHECK ("app"."category"."position" BETWEEN 0 AND 100000)
);
--> statement-breakpoint
ALTER TABLE "app"."category" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."product" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"seo_title" text,
	"seo_description" text,
	"version" integer DEFAULT 1 NOT NULL,
	"published_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "product_slug_check" CHECK ("app"."product"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("app"."product"."slug") <= 80),
	CONSTRAINT "product_title_check" CHECK (char_length("app"."product"."title") BETWEEN 1 AND 200),
	CONSTRAINT "product_description_check" CHECK ("app"."product"."description" IS NULL OR char_length("app"."product"."description") <= 10000),
	CONSTRAINT "product_seo_check" CHECK (("app"."product"."seo_title" IS NULL OR char_length("app"."product"."seo_title") <= 70)
        AND ("app"."product"."seo_description" IS NULL OR char_length("app"."product"."seo_description") <= 320)),
	CONSTRAINT "product_status_check" CHECK ("app"."product"."status" IN ('draft', 'published', 'archived')),
	CONSTRAINT "product_archived_check" CHECK (("app"."product"."status" = 'archived') = ("app"."product"."archived_at" IS NOT NULL)),
	CONSTRAINT "product_version_check" CHECK ("app"."product"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "app"."product" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."product_category" (
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	CONSTRAINT "product_category_pkey" PRIMARY KEY("tenant_id","product_id","category_id")
);
--> statement-breakpoint
ALTER TABLE "app"."product_category" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."product_option" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_option_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "product_option_name_check" CHECK (char_length("app"."product_option"."name") BETWEEN 1 AND 60)
);
--> statement-breakpoint
ALTER TABLE "app"."product_option" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."product_option_value" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"option_id" uuid NOT NULL,
	"value" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_option_value_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "product_option_value_check" CHECK (char_length("app"."product_option_value"."value") BETWEEN 1 AND 60)
);
--> statement-breakpoint
ALTER TABLE "app"."product_option_value" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."product_variant" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"sku" text,
	"price_amount" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"compare_at_amount" bigint,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_variant_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "product_variant_sku_check" CHECK ("app"."product_variant"."sku" IS NULL OR "app"."product_variant"."sku" ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$'),
	CONSTRAINT "product_variant_price_check" CHECK ("app"."product_variant"."price_amount" BETWEEN 0 AND 9007199254740991
        AND ("app"."product_variant"."compare_at_amount" IS NULL
             OR ("app"."product_variant"."compare_at_amount" > "app"."product_variant"."price_amount" AND "app"."product_variant"."compare_at_amount" <= 9007199254740991))),
	CONSTRAINT "product_variant_currency_check" CHECK ("app"."product_variant"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "app"."product_variant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."variant_option_value" (
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"option_id" uuid NOT NULL,
	"option_value_id" uuid NOT NULL,
	CONSTRAINT "variant_option_value_pkey" PRIMARY KEY("tenant_id","variant_id","option_id")
);
--> statement-breakpoint
ALTER TABLE "app"."variant_option_value" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- The unique indexes come first: the composite foreign keys below reference some of them.
CREATE UNIQUE INDEX "category_slug_key" ON "app"."category" USING btree ("tenant_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "product_slug_key" ON "app"."product" USING btree ("tenant_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "product_option_name_key" ON "app"."product_option" USING btree ("tenant_id","product_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "product_option_product_key" ON "app"."product_option" USING btree ("tenant_id","id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_option_value_key" ON "app"."product_option_value" USING btree ("tenant_id","option_id","value");--> statement-breakpoint
CREATE UNIQUE INDEX "product_option_value_option_key" ON "app"."product_option_value" USING btree ("tenant_id","id","option_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variant_sku_key" ON "app"."product_variant" USING btree ("tenant_id","sku");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variant_product_key" ON "app"."product_variant" USING btree ("tenant_id","id","product_id");--> statement-breakpoint
ALTER TABLE "app"."category" ADD CONSTRAINT "category_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."category" ADD CONSTRAINT "category_parent_fk" FOREIGN KEY ("tenant_id","parent_id") REFERENCES "app"."category"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product" ADD CONSTRAINT "product_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_category" ADD CONSTRAINT "product_category_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_category" ADD CONSTRAINT "product_category_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_category" ADD CONSTRAINT "product_category_category_fk" FOREIGN KEY ("tenant_id","category_id") REFERENCES "app"."category"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_option" ADD CONSTRAINT "product_option_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_option" ADD CONSTRAINT "product_option_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_option_value" ADD CONSTRAINT "product_option_value_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_option_value" ADD CONSTRAINT "product_option_value_option_fk" FOREIGN KEY ("tenant_id","option_id") REFERENCES "app"."product_option"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_variant" ADD CONSTRAINT "product_variant_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_variant" ADD CONSTRAINT "product_variant_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."variant_option_value" ADD CONSTRAINT "variant_option_value_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."variant_option_value" ADD CONSTRAINT "variant_option_value_variant_fk" FOREIGN KEY ("tenant_id","variant_id","product_id") REFERENCES "app"."product_variant"("tenant_id","id","product_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."variant_option_value" ADD CONSTRAINT "variant_option_value_option_fk" FOREIGN KEY ("tenant_id","option_id","product_id") REFERENCES "app"."product_option"("tenant_id","id","product_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."variant_option_value" ADD CONSTRAINT "variant_option_value_value_fk" FOREIGN KEY ("tenant_id","option_value_id","option_id") REFERENCES "app"."product_option_value"("tenant_id","id","option_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "category_parent_idx" ON "app"."category" USING btree ("tenant_id","parent_id","position");--> statement-breakpoint
CREATE INDEX "product_created_idx" ON "app"."product" USING btree ("tenant_id","created_at","id");--> statement-breakpoint
CREATE INDEX "product_status_idx" ON "app"."product" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "product_category_category_idx" ON "app"."product_category" USING btree ("tenant_id","category_id","product_id");--> statement-breakpoint
CREATE INDEX "product_variant_product_idx" ON "app"."product_variant" USING btree ("tenant_id","product_id","position");--> statement-breakpoint
CREATE INDEX "variant_option_value_value_idx" ON "app"."variant_option_value" USING btree ("tenant_id","option_value_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."category" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product_category" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product_option" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product_option_value" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product_variant" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."variant_option_value" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line (drizzle-kit emits neither FORCE nor grants). Runs as app_owner.
ALTER TABLE app.category FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.product FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.product_option FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.product_option_value FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.product_variant FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.variant_option_value FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.product_category FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The api reads and writes the catalog of its own tenant (the storefront reads it the same way,
-- with the store's tenant set). The worker needs none of it yet.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  app.category, app.product, app.product_option, app.product_option_value,
  app.product_variant, app.variant_option_value, app.product_category
  TO app_user;
