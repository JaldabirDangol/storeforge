CREATE TABLE "app"."discount" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"code" text NOT NULL,
	"type" text NOT NULL,
	"percent_off" integer,
	"amount_off" bigint,
	"currency" char(3) NOT NULL,
	"min_order_amount" bigint,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"usage_limit" integer,
	"used_count" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "discount_code_key" UNIQUE("tenant_id","code"),
	CONSTRAINT "discount_code_check" CHECK ("app"."discount"."code" ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
	CONSTRAINT "discount_value_check" CHECK (("app"."discount"."type" = 'percent' AND "app"."discount"."percent_off" IS NOT NULL AND "app"."discount"."percent_off" BETWEEN 1 AND 100 AND "app"."discount"."amount_off" IS NULL) OR ("app"."discount"."type" = 'fixed' AND "app"."discount"."amount_off" IS NOT NULL AND "app"."discount"."amount_off" BETWEEN 1 AND 9007199254740991 AND "app"."discount"."percent_off" IS NULL)),
	CONSTRAINT "discount_currency_check" CHECK ("app"."discount"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "discount_min_order_check" CHECK ("app"."discount"."min_order_amount" IS NULL OR "app"."discount"."min_order_amount" BETWEEN 1 AND 9007199254740991),
	CONSTRAINT "discount_window_check" CHECK ("app"."discount"."starts_at" IS NULL OR "app"."discount"."ends_at" IS NULL OR "app"."discount"."ends_at" > "app"."discount"."starts_at"),
	CONSTRAINT "discount_usage_check" CHECK ("app"."discount"."used_count" >= 0 AND ("app"."discount"."usage_limit" IS NULL OR ("app"."discount"."usage_limit" >= 1 AND "app"."discount"."used_count" <= "app"."discount"."usage_limit")))
);
--> statement-breakpoint
ALTER TABLE "app"."discount" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."discount_redemption" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"discount_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"code" text NOT NULL,
	"amount" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_redemption_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "discount_redemption_order_key" UNIQUE("tenant_id","order_id"),
	CONSTRAINT "discount_redemption_amount_check" CHECK ("app"."discount_redemption"."amount" BETWEEN 1 AND 9007199254740991),
	CONSTRAINT "discount_redemption_currency_check" CHECK ("app"."discount_redemption"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "app"."discount_redemption" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."discount" ADD CONSTRAINT "discount_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."discount_redemption" ADD CONSTRAINT "discount_redemption_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."discount_redemption" ADD CONSTRAINT "discount_redemption_discount_fk" FOREIGN KEY ("tenant_id","discount_id") REFERENCES "app"."discount"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discount_created_idx" ON "app"."discount" USING btree ("tenant_id","created_at","id");--> statement-breakpoint
CREATE INDEX "discount_redemption_discount_idx" ON "app"."discount_redemption" USING btree ("tenant_id","discount_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."discount" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."discount_redemption" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line (drizzle-kit emits neither FORCE nor grants). Runs as app_owner.
ALTER TABLE app.discount FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.discount_redemption FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The api manages the codes of its own tenant.
GRANT SELECT, INSERT, UPDATE, DELETE ON app.discount TO app_user;
--> statement-breakpoint
-- Redemptions are append-only for the runtime role: no UPDATE, no DELETE.
GRANT SELECT, INSERT ON app.discount_redemption TO app_user;
