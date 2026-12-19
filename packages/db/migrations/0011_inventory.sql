CREATE TABLE "app"."inventory_level" (
	"tenant_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"available" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_level_pkey" PRIMARY KEY("tenant_id","variant_id"),
	CONSTRAINT "inventory_level_available_check" CHECK ("app"."inventory_level"."available" BETWEEN 0 AND 1000000000)
);
--> statement-breakpoint
ALTER TABLE "app"."inventory_level" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."inventory_movement" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"delta" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"reason" text NOT NULL,
	"note" text,
	"actor_user_id" uuid,
	"reference_type" text,
	"reference_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_movement_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "inventory_movement_delta_check" CHECK ("app"."inventory_movement"."delta" <> 0),
	CONSTRAINT "inventory_movement_balance_check" CHECK ("app"."inventory_movement"."balance_after" BETWEEN 0 AND 1000000000),
	CONSTRAINT "inventory_movement_reason_check" CHECK ("app"."inventory_movement"."reason" IN ('received', 'recount', 'damaged', 'lost', 'returned', 'correction', 'other', 'order_placed', 'order_cancelled')),
	CONSTRAINT "inventory_movement_note_check" CHECK ("app"."inventory_movement"."note" IS NULL OR char_length("app"."inventory_movement"."note") BETWEEN 1 AND 500),
	CONSTRAINT "inventory_movement_reference_check" CHECK (("app"."inventory_movement"."reference_type" IS NULL) = ("app"."inventory_movement"."reference_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "app"."inventory_movement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."inventory_level" ADD CONSTRAINT "inventory_level_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."inventory_level" ADD CONSTRAINT "inventory_level_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "app"."product_variant"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."inventory_movement" ADD CONSTRAINT "inventory_movement_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."inventory_movement" ADD CONSTRAINT "inventory_movement_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "app"."product_variant"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_level_low_idx" ON "app"."inventory_level" USING btree ("tenant_id","available") WHERE "app"."inventory_level"."available" <= 10;--> statement-breakpoint
CREATE INDEX "inventory_movement_variant_idx" ON "app"."inventory_movement" USING btree ("tenant_id","variant_id","created_at","id");--> statement-breakpoint
CREATE INDEX "inventory_movement_reference_idx" ON "app"."inventory_movement" USING btree ("tenant_id","reference_type","reference_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."inventory_level" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."inventory_movement" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line (drizzle-kit emits neither FORCE nor grants). Runs as app_owner.
ALTER TABLE app.inventory_level FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.inventory_movement FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The api reads and writes the stock of its own tenant.
GRANT SELECT, INSERT, UPDATE, DELETE ON app.inventory_level TO app_user;
--> statement-breakpoint
-- The ledger is append-only for the runtime roles: no UPDATE, no DELETE. Deleting a variant
-- removes its rows through the foreign key (referential actions run as the table owner).
GRANT SELECT, INSERT ON app.inventory_movement TO app_user;
