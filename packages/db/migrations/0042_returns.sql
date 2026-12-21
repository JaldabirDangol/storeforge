CREATE TABLE "app"."return_exclusion" (
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	CONSTRAINT "return_exclusion_pkey" PRIMARY KEY("tenant_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "app"."return_exclusion" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."return_item" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"return_id" uuid NOT NULL,
	"order_line_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"disposition" text,
	CONSTRAINT "return_item_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "return_item_quantity_check" CHECK ("app"."return_item"."quantity" >= 1),
	CONSTRAINT "return_item_disposition_check" CHECK ("app"."return_item"."disposition" IS NULL OR "app"."return_item"."disposition" IN ('restock', 'write_off'))
);
--> statement-breakpoint
ALTER TABLE "app"."return_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."return_photo" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"asset_key" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"return_id" uuid NOT NULL,
	CONSTRAINT "return_photo_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "return_photo_asset_check" CHECK ("app"."return_photo"."asset_key" ~ '^[0-9a-f]{32}$')
);
--> statement-breakpoint
ALTER TABLE "app"."return_photo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."return_policy" (
	"tenant_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"window_days" integer DEFAULT 7 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "return_policy_pkey" PRIMARY KEY("tenant_id"),
	CONSTRAINT "return_policy_window_check" CHECK ("app"."return_policy"."window_days" BETWEEN 1 AND 365)
);
--> statement-breakpoint
ALTER TABLE "app"."return_policy" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."return_request" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"reason" text NOT NULL,
	"details" text,
	"decision_note" text,
	"items_amount" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by_user_id" uuid,
	"received_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "return_request_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "return_request_status_check" CHECK ("app"."return_request"."status" IN ('requested', 'approved', 'rejected', 'cancelled', 'received', 'completed')),
	CONSTRAINT "return_request_reason_check" CHECK ("app"."return_request"."reason" IN ('damaged', 'wrong_item', 'not_as_described', 'changed_mind', 'other')),
	CONSTRAINT "return_request_text_check" CHECK (char_length(coalesce("app"."return_request"."details", '-')) BETWEEN 1 AND 1000 AND char_length(coalesce("app"."return_request"."decision_note", '-')) BETWEEN 1 AND 500),
	CONSTRAINT "return_request_amount_check" CHECK ("app"."return_request"."items_amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."return_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."review_photo" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"asset_key" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"review_id" uuid NOT NULL,
	CONSTRAINT "review_photo_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "review_photo_asset_check" CHECK ("app"."review_photo"."asset_key" ~ '^[0-9a-f]{32}$')
);
--> statement-breakpoint
ALTER TABLE "app"."review_photo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."refund" DROP CONSTRAINT "refund_order_key";--> statement-breakpoint
ALTER TABLE "app"."inventory_movement" DROP CONSTRAINT "inventory_movement_reason_check";--> statement-breakpoint
ALTER TABLE "app"."outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "app"."order_line" ADD COLUMN "returnable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."refund" ADD COLUMN "return_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."return_exclusion" ADD CONSTRAINT "return_exclusion_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."return_exclusion" ADD CONSTRAINT "return_exclusion_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."return_item" ADD CONSTRAINT "return_item_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."return_item" ADD CONSTRAINT "return_item_return_fk" FOREIGN KEY ("tenant_id","return_id") REFERENCES "app"."return_request"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."return_item" ADD CONSTRAINT "return_item_line_fk" FOREIGN KEY ("tenant_id","order_line_id") REFERENCES "app"."order_line"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."return_photo" ADD CONSTRAINT "return_photo_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."return_photo" ADD CONSTRAINT "return_photo_return_fk" FOREIGN KEY ("tenant_id","return_id") REFERENCES "app"."return_request"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."return_policy" ADD CONSTRAINT "return_policy_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."return_request" ADD CONSTRAINT "return_request_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."return_request" ADD CONSTRAINT "return_request_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."review_photo" ADD CONSTRAINT "review_photo_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."review_photo" ADD CONSTRAINT "review_photo_review_fk" FOREIGN KEY ("tenant_id","review_id") REFERENCES "app"."product_review"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "return_item_line_key" ON "app"."return_item" USING btree ("tenant_id","return_id","order_line_id");--> statement-breakpoint
CREATE INDEX "return_photo_return_idx" ON "app"."return_photo" USING btree ("tenant_id","return_id");--> statement-breakpoint
CREATE UNIQUE INDEX "return_photo_asset_key" ON "app"."return_photo" USING btree ("tenant_id","asset_key");--> statement-breakpoint
CREATE INDEX "return_request_order_idx" ON "app"."return_request" USING btree ("tenant_id","order_id");--> statement-breakpoint
CREATE INDEX "return_request_recent_idx" ON "app"."return_request" USING btree ("tenant_id","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "return_request_pending_key" ON "app"."return_request" USING btree ("tenant_id","order_id") WHERE "app"."return_request"."status" = 'requested';--> statement-breakpoint
CREATE INDEX "review_photo_review_idx" ON "app"."review_photo" USING btree ("tenant_id","review_id");--> statement-breakpoint
CREATE UNIQUE INDEX "review_photo_asset_key" ON "app"."review_photo" USING btree ("tenant_id","asset_key");--> statement-breakpoint
CREATE UNIQUE INDEX "refund_order_key" ON "app"."refund" USING btree ("tenant_id","order_id") WHERE "app"."refund"."return_id" IS NULL;--> statement-breakpoint
ALTER TABLE "app"."refund" ADD CONSTRAINT "refund_return_key" UNIQUE("tenant_id","return_id");--> statement-breakpoint
ALTER TABLE "app"."inventory_movement" ADD CONSTRAINT "inventory_movement_reason_check" CHECK ("app"."inventory_movement"."reason" IN ('received', 'recount', 'damaged', 'lost', 'returned', 'correction', 'other', 'order_placed', 'order_cancelled', 'order_returned'));--> statement-breakpoint
ALTER TABLE "app"."outbox" ADD CONSTRAINT "outbox_kind_check" CHECK (("app"."outbox"."tenant_id" IS NULL AND "app"."outbox"."kind" IN ('verify-email', 'reset-password'))
          OR ("app"."outbox"."tenant_id" IS NOT NULL AND "app"."outbox"."kind" IN ('invitation', 'shopper-code', 'shopper-delete-code', 'shopper-account-notice', 'sms-code', 'sms-order', 'sms-notice', 'order-placed', 'order-confirmed', 'order-shipped', 'order-tracking-updated', 'order-delivered', 'order-cancelled', 'order-payment-confirmed', 'order-new', 'low-stock', 'return-update', 'return-new')));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."return_exclusion" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."return_item" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."return_photo" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."return_policy" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."return_request" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."review_photo" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line: what drizzle-kit does not emit. Runs as app_owner.
ALTER TABLE app.refund ADD CONSTRAINT refund_return_fk FOREIGN KEY (tenant_id, return_id)
  REFERENCES app.return_request (tenant_id, id);
--> statement-breakpoint
-- Whether a line can be returned is fixed when it is bought, however the order is placed.
CREATE FUNCTION app.order_line_returnable() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  SELECT NOT EXISTS (
    SELECT 1 FROM app.product_variant v
      JOIN app.return_exclusion x ON x.tenant_id = v.tenant_id AND x.product_id = v.product_id
     WHERE v.tenant_id = NEW.tenant_id AND v.id = NEW.variant_id
  ) INTO NEW.returnable;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER order_line_returnable BEFORE INSERT ON app.order_line
  FOR EACH ROW EXECUTE FUNCTION app.order_line_returnable();
--> statement-breakpoint
ALTER TABLE app.return_policy FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.return_exclusion FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.return_request FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.return_item FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.return_photo FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.review_photo FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.return_policy TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.return_exclusion, app.return_photo, app.review_photo TO app_user;
--> statement-breakpoint
-- A return is part of the accounts: never deleted, and only its progress changes. `details` is
-- the shopper's own words, blanked when the account is deleted.
GRANT SELECT, INSERT ON app.return_request, app.return_item TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, details, decision_note, decided_at, decided_by_user_id, received_at, completed_at, updated_at) ON app.return_request TO app_user;
--> statement-breakpoint
GRANT UPDATE (disposition) ON app.return_item TO app_user;
