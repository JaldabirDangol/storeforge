CREATE TABLE "app"."collection" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"published" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "collection_name_check" CHECK (char_length("app"."collection"."name") BETWEEN 1 AND 80),
	CONSTRAINT "collection_slug_check" CHECK ("app"."collection"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("app"."collection"."slug") <= 80),
	CONSTRAINT "collection_description_check" CHECK ("app"."collection"."description" IS NULL OR char_length("app"."collection"."description") <= 500)
);
--> statement-breakpoint
ALTER TABLE "app"."collection" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."collection_product" (
	"tenant_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "collection_product_pkey" PRIMARY KEY("tenant_id","collection_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "app"."collection_product" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."collection" ADD CONSTRAINT "collection_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."collection_product" ADD CONSTRAINT "collection_product_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."collection_product" ADD CONSTRAINT "collection_product_collection_fk" FOREIGN KEY ("tenant_id","collection_id") REFERENCES "app"."collection"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."collection_product" ADD CONSTRAINT "collection_product_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collection_slug_key" ON "app"."collection" USING btree ("tenant_id","slug");--> statement-breakpoint
CREATE INDEX "collection_product_product_idx" ON "app"."collection_product" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."collection" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."collection_product" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.collection FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.collection_product FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app.collection TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.collection_product TO app_user;
