CREATE TABLE "app"."loyalty_account" (
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"referral_code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_account_pkey" PRIMARY KEY("tenant_id","customer_id"),
	CONSTRAINT "loyalty_account_code_key" UNIQUE("tenant_id","referral_code")
);
--> statement-breakpoint
ALTER TABLE "app"."loyalty_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."loyalty_entry" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"type" text NOT NULL,
	"points" bigint NOT NULL,
	"remaining" bigint NOT NULL,
	"expires_at" timestamp with time zone,
	"order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_entry_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "loyalty_entry_type_check" CHECK ("app"."loyalty_entry"."type" IN ('earn', 'redeem', 'restore', 'reverse', 'referral', 'expire')),
	CONSTRAINT "loyalty_entry_points_check" CHECK ("app"."loyalty_entry"."points" <> 0 AND "app"."loyalty_entry"."remaining" >= 0 AND "app"."loyalty_entry"."remaining" <= greatest("app"."loyalty_entry"."points", 0))
);
--> statement-breakpoint
ALTER TABLE "app"."loyalty_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."loyalty_order" (
	"tenant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"earn_points" bigint NOT NULL,
	"hold_days" integer NOT NULL,
	"expiry_days" integer,
	"awarded_at" timestamp with time zone,
	CONSTRAINT "loyalty_order_pkey" PRIMARY KEY("tenant_id","order_id"),
	CONSTRAINT "loyalty_order_values_check" CHECK ("app"."loyalty_order"."earn_points" >= 0 AND "app"."loyalty_order"."hold_days" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."loyalty_order" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."loyalty_program" (
	"tenant_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"spend_per_point" bigint NOT NULL,
	"point_value" bigint NOT NULL,
	"min_redeem_points" bigint NOT NULL,
	"max_redeem_percent" integer NOT NULL,
	"expiry_days" integer,
	"referrals_enabled" boolean DEFAULT false NOT NULL,
	"referrer_points" bigint NOT NULL,
	"friend_points" bigint NOT NULL,
	"referral_min_subtotal" bigint NOT NULL,
	"referral_limit" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_program_pkey" PRIMARY KEY("tenant_id"),
	CONSTRAINT "loyalty_program_values_check" CHECK ("app"."loyalty_program"."spend_per_point" >= 1 AND "app"."loyalty_program"."point_value" >= 1 AND "app"."loyalty_program"."min_redeem_points" >= 0 AND "app"."loyalty_program"."max_redeem_percent" BETWEEN 1 AND 100 AND ("app"."loyalty_program"."expiry_days" IS NULL OR "app"."loyalty_program"."expiry_days" BETWEEN 1 AND 3650) AND "app"."loyalty_program"."referrer_points" >= 0 AND "app"."loyalty_program"."friend_points" >= 0 AND "app"."loyalty_program"."referral_min_subtotal" >= 0 AND "app"."loyalty_program"."referral_limit" >= 1)
);
--> statement-breakpoint
ALTER TABLE "app"."loyalty_program" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."referral" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"referrer_id" uuid,
	"friend_id" uuid,
	"order_id" uuid NOT NULL,
	"referrer_points" bigint NOT NULL,
	"friend_points" bigint NOT NULL,
	"min_subtotal" bigint NOT NULL,
	"hold_days" integer NOT NULL,
	"expiry_days" integer,
	"referrer_awarded_at" timestamp with time zone,
	"friend_awarded_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"phone_key" text,
	"address_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "referral_order_key" UNIQUE("tenant_id","order_id"),
	CONSTRAINT "referral_values_check" CHECK ("app"."referral"."referrer_points" >= 0 AND "app"."referral"."friend_points" >= 0 AND "app"."referral"."hold_days" >= 0 AND "app"."referral"."referrer_id" IS DISTINCT FROM "app"."referral"."friend_id" OR "app"."referral"."referrer_id" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "app"."referral" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."order" DROP CONSTRAINT "order_amounts_check";--> statement-breakpoint
ALTER TABLE "app"."order" ADD COLUMN "points_redeemed" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."order" ADD COLUMN "points_amount" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."loyalty_account" ADD CONSTRAINT "loyalty_account_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."loyalty_account" ADD CONSTRAINT "loyalty_account_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."loyalty_entry" ADD CONSTRAINT "loyalty_entry_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."loyalty_entry" ADD CONSTRAINT "loyalty_entry_account_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."loyalty_account"("tenant_id","customer_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."loyalty_entry" ADD CONSTRAINT "loyalty_entry_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."loyalty_order" ADD CONSTRAINT "loyalty_order_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."loyalty_order" ADD CONSTRAINT "loyalty_order_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."loyalty_order" ADD CONSTRAINT "loyalty_order_account_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."loyalty_account"("tenant_id","customer_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."loyalty_program" ADD CONSTRAINT "loyalty_program_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."referral" ADD CONSTRAINT "referral_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."referral" ADD CONSTRAINT "referral_referrer_fk" FOREIGN KEY ("tenant_id","referrer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."referral" ADD CONSTRAINT "referral_friend_fk" FOREIGN KEY ("tenant_id","friend_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."referral" ADD CONSTRAINT "referral_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "loyalty_entry_customer_idx" ON "app"."loyalty_entry" USING btree ("tenant_id","customer_id","created_at");--> statement-breakpoint
CREATE INDEX "loyalty_entry_order_idx" ON "app"."loyalty_entry" USING btree ("tenant_id","order_id");--> statement-breakpoint
CREATE INDEX "loyalty_order_customer_idx" ON "app"."loyalty_order" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "referral_referrer_idx" ON "app"."referral" USING btree ("tenant_id","referrer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_friend_key" ON "app"."referral" USING btree ("tenant_id","friend_id") WHERE "app"."referral"."voided_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "referral_phone_key" ON "app"."referral" USING btree ("tenant_id","phone_key") WHERE "app"."referral"."voided_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "referral_address_key" ON "app"."referral" USING btree ("tenant_id","address_key") WHERE "app"."referral"."voided_at" IS NULL;--> statement-breakpoint
ALTER TABLE "app"."order" ADD CONSTRAINT "order_amounts_check" CHECK ("app"."order"."subtotal" BETWEEN 0 AND 9007199254740991 AND "app"."order"."discount_amount" BETWEEN 0 AND "app"."order"."subtotal" AND "app"."order"."delivery_amount" BETWEEN 0 AND 9007199254740991 AND "app"."order"."total" BETWEEN 0 AND 9007199254740991 AND "app"."order"."total" = "app"."order"."subtotal" - "app"."order"."discount_amount" - "app"."order"."points_amount" + "app"."order"."delivery_amount" AND "app"."order"."points_redeemed" >= 0 AND "app"."order"."points_amount" BETWEEN 0 AND "app"."order"."subtotal" - "app"."order"."discount_amount");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."loyalty_account" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."loyalty_entry" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."loyalty_order" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."loyalty_program" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."referral" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.loyalty_program FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.loyalty_account FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.loyalty_entry FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.loyalty_order FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.referral FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.loyalty_program TO app_user;
--> statement-breakpoint
-- DELETE is for account deletion. UPDATE on the code only so the row can be locked.
GRANT SELECT, INSERT, DELETE ON app.loyalty_account, app.loyalty_entry, app.loyalty_order TO app_user;
--> statement-breakpoint
GRANT UPDATE (referral_code) ON app.loyalty_account TO app_user;
--> statement-breakpoint
-- A ledger entry never changes; only how much of a credit is left.
GRANT UPDATE (remaining) ON app.loyalty_entry TO app_user;
--> statement-breakpoint
GRANT UPDATE (awarded_at) ON app.loyalty_order TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON app.referral TO app_user;
--> statement-breakpoint
GRANT UPDATE (referrer_id, friend_id, referrer_awarded_at, friend_awarded_at, voided_at, phone_key, address_key) ON app.referral TO app_user;
