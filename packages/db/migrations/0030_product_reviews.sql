CREATE TABLE "app"."product_review" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"author_name" text NOT NULL,
	"variant_label" text,
	"hidden_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_review_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "product_review_rating_check" CHECK ("app"."product_review"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "product_review_title_check" CHECK (char_length("app"."product_review"."title") BETWEEN 1 AND 120),
	CONSTRAINT "product_review_body_check" CHECK (char_length("app"."product_review"."body") BETWEEN 1 AND 2000),
	CONSTRAINT "product_review_author_check" CHECK (char_length("app"."product_review"."author_name") BETWEEN 1 AND 60)
);
--> statement-breakpoint
ALTER TABLE "app"."product_review" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."product_review" ADD CONSTRAINT "product_review_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_review" ADD CONSTRAINT "product_review_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_review" ADD CONSTRAINT "product_review_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_review_author_key" ON "app"."product_review" USING btree ("tenant_id","product_id","customer_id");--> statement-breakpoint
CREATE INDEX "product_review_recent_idx" ON "app"."product_review" USING btree ("tenant_id","created_at","id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product_review" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.product_review FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.product_review TO app_user;
--> statement-breakpoint
-- A shopper rewrites their own words; staff only hide or show.
GRANT UPDATE (rating, title, body, author_name, variant_label, hidden_at) ON app.product_review TO app_user;
