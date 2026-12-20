CREATE TABLE "app"."product_pair" (
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"other_id" uuid NOT NULL,
	"orders" integer NOT NULL,
	"strength" double precision NOT NULL,
	CONSTRAINT "product_pair_pkey" PRIMARY KEY("tenant_id","product_id","other_id")
);
--> statement-breakpoint
ALTER TABLE "app"."product_pair" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."product_signal" (
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"trending" double precision NOT NULL,
	"sales" double precision NOT NULL,
	CONSTRAINT "product_signal_pkey" PRIMARY KEY("tenant_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "app"."product_signal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."shopper_event" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"session_id" uuid,
	"type" text NOT NULL,
	"product_id" uuid,
	"category_id" uuid,
	"terms" text[],
	"placement" text,
	"strategy" text,
	"shown" uuid[],
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopper_event_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "shopper_event_type_check" CHECK ("app"."shopper_event"."type" IN ('product_view', 'gallery', 'variant_select', 'wishlist_add', 'wishlist_remove', 'cart_add', 'cart_remove', 'purchase', 'search', 'category_view', 'filter', 'recommendation_view', 'recommendation_click')),
	CONSTRAINT "shopper_event_size_check" CHECK (coalesce(cardinality("app"."shopper_event"."terms"), 0) <= 40 AND coalesce(cardinality("app"."shopper_event"."shown"), 0) <= 24)
);
--> statement-breakpoint
ALTER TABLE "app"."shopper_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."shopper_profile" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"token_hash" text,
	"customer_id" uuid,
	"interests" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopper_profile_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "shopper_profile_owner_check" CHECK (("app"."shopper_profile"."token_hash" IS NULL) <> ("app"."shopper_profile"."customer_id" IS NULL)),
	CONSTRAINT "shopper_profile_token_check" CHECK ("app"."shopper_profile"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "shopper_profile_size_check" CHECK (pg_column_size("app"."shopper_profile"."interests") <= 65536)
);
--> statement-breakpoint
ALTER TABLE "app"."shopper_profile" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."product_pair" ADD CONSTRAINT "product_pair_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_pair" ADD CONSTRAINT "product_pair_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_pair" ADD CONSTRAINT "product_pair_other_fk" FOREIGN KEY ("tenant_id","other_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_signal" ADD CONSTRAINT "product_signal_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_signal" ADD CONSTRAINT "product_signal_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."shopper_event" ADD CONSTRAINT "shopper_event_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."shopper_event" ADD CONSTRAINT "shopper_event_profile_fk" FOREIGN KEY ("tenant_id","profile_id") REFERENCES "app"."shopper_profile"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."shopper_event" ADD CONSTRAINT "shopper_event_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."shopper_event" ADD CONSTRAINT "shopper_event_category_fk" FOREIGN KEY ("tenant_id","category_id") REFERENCES "app"."category"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."shopper_profile" ADD CONSTRAINT "shopper_profile_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."shopper_profile" ADD CONSTRAINT "shopper_profile_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_pair_other_idx" ON "app"."product_pair" USING btree ("tenant_id","other_id");--> statement-breakpoint
CREATE INDEX "shopper_event_profile_idx" ON "app"."shopper_event" USING btree ("tenant_id","profile_id","product_id","created_at");--> statement-breakpoint
CREATE INDEX "shopper_event_product_idx" ON "app"."shopper_event" USING btree ("tenant_id","created_at","product_id") WHERE "app"."shopper_event"."product_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "shopper_event_created_idx" ON "app"."shopper_event" USING btree ("tenant_id","type","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "shopper_profile_token_key" ON "app"."shopper_profile" USING btree ("tenant_id","token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "shopper_profile_customer_key" ON "app"."shopper_profile" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "shopper_profile_seen_idx" ON "app"."shopper_profile" USING btree ("tenant_id","last_seen_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product_pair" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product_signal" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."shopper_event" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."shopper_profile" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.shopper_profile FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.shopper_event FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.product_signal FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.product_pair FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The api keeps profiles, adds events, moves them when a guest signs in and deletes on request.
GRANT SELECT, INSERT, UPDATE, DELETE ON app.shopper_profile TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.shopper_event TO app_user;
--> statement-breakpoint
GRANT UPDATE (profile_id) ON app.shopper_event TO app_user;
--> statement-breakpoint
GRANT SELECT ON app.product_signal, app.product_pair TO app_user;
--> statement-breakpoint
-- The worker counts what happened and deletes what is old. Of orders it sees which products were
-- in them and when, nothing about who bought them; of profiles not even the interests.
GRANT SELECT, INSERT, DELETE ON app.product_signal, app.product_pair TO app_worker;
--> statement-breakpoint
GRANT SELECT, DELETE ON app.shopper_event TO app_worker;
--> statement-breakpoint
GRANT SELECT (tenant_id, id, last_seen_at), DELETE ON app.shopper_profile TO app_worker;
--> statement-breakpoint
GRANT SELECT (tenant_id, id, status, created_at) ON app."order" TO app_worker;
--> statement-breakpoint
GRANT SELECT (tenant_id, order_id, variant_id, quantity) ON app.order_line TO app_worker;
--> statement-breakpoint
GRANT SELECT (tenant_id, id, product_id) ON app.product_variant TO app_worker;
