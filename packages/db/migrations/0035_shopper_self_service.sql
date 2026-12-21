CREATE TABLE "app"."customer_address" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"province" text NOT NULL,
	"district" text NOT NULL,
	"municipality" text NOT NULL,
	"street" text NOT NULL,
	"landmark" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_address_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "customer_address_length_check" CHECK (char_length("app"."customer_address"."name") BETWEEN 1 AND 120 AND char_length("app"."customer_address"."phone") BETWEEN 1 AND 30 AND char_length("app"."customer_address"."province") BETWEEN 1 AND 40 AND char_length("app"."customer_address"."district") BETWEEN 1 AND 80 AND char_length("app"."customer_address"."municipality") BETWEEN 1 AND 120 AND char_length("app"."customer_address"."street") BETWEEN 1 AND 200 AND char_length(coalesce("app"."customer_address"."landmark", '-')) BETWEEN 1 AND 200)
);
--> statement-breakpoint
ALTER TABLE "app"."customer_address" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."wishlist_item" (
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wishlist_item_pkey" PRIMARY KEY("tenant_id","customer_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "app"."wishlist_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
DROP INDEX "app"."customer_token_email_key";--> statement-breakpoint
ALTER TABLE "app"."refund" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."customer_session" ADD COLUMN "user_agent" text;--> statement-breakpoint
ALTER TABLE "app"."customer_token" ADD COLUMN "purpose" text DEFAULT 'sign_in' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."customer_address" ADD CONSTRAINT "customer_address_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."customer_address" ADD CONSTRAINT "customer_address_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."wishlist_item" ADD CONSTRAINT "wishlist_item_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."wishlist_item" ADD CONSTRAINT "wishlist_item_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."wishlist_item" ADD CONSTRAINT "wishlist_item_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_address_customer_idx" ON "app"."customer_address" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_address_default_key" ON "app"."customer_address" USING btree ("tenant_id","customer_id") WHERE "app"."customer_address"."is_default";--> statement-breakpoint
CREATE INDEX "wishlist_item_product_idx" ON "app"."wishlist_item" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_token_email_key" ON "app"."customer_token" USING btree ("tenant_id","email","purpose");--> statement-breakpoint
ALTER TABLE "app"."customer_token" ADD CONSTRAINT "customer_token_purpose_check" CHECK ("app"."customer_token"."purpose" IN ('sign_in', 'delete_account'));--> statement-breakpoint
ALTER TABLE "app"."outbox" ADD CONSTRAINT "outbox_kind_check" CHECK (("app"."outbox"."tenant_id" IS NULL AND "app"."outbox"."kind" IN ('verify-email', 'reset-password'))
          OR ("app"."outbox"."tenant_id" IS NOT NULL AND "app"."outbox"."kind" IN ('invitation', 'shopper-code', 'shopper-delete-code', 'order-placed', 'order-confirmed', 'order-shipped', 'order-tracking-updated', 'order-delivered', 'order-cancelled', 'order-payment-confirmed', 'order-new')));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."customer_address" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."wishlist_item" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.customer_address FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.wishlist_item FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app.customer_address TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.wishlist_item TO app_user;
--> statement-breakpoint
-- A shopper deleting their account: the account and its codes go (sessions, addresses, wishlist,
-- reviews and the activity profile cascade), and the contact details are erased from their
-- orders. Amounts, lines, numbers and payments stay as they were.
GRANT DELETE ON app.customer, app.customer_token TO app_user;
--> statement-breakpoint
GRANT UPDATE (email, name, phone, municipality, street, landmark, access_token_hash) ON app."order" TO app_user;
