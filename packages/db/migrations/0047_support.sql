CREATE TABLE "app"."faq_entry" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "faq_entry_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "faq_entry_text_check" CHECK (char_length("app"."faq_entry"."question") BETWEEN 1 AND 200 AND char_length("app"."faq_entry"."answer") BETWEEN 1 AND 4000)
);
--> statement-breakpoint
ALTER TABLE "app"."faq_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."product_question" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"answer" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"answered_by_user_id" uuid,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_question_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "product_question_status_check" CHECK ("app"."product_question"."status" IN ('pending', 'published', 'rejected')),
	CONSTRAINT "product_question_published_check" CHECK ("app"."product_question"."status" <> 'published' OR "app"."product_question"."answer" IS NOT NULL),
	CONSTRAINT "product_question_text_check" CHECK (char_length("app"."product_question"."author_name") BETWEEN 1 AND 60 AND char_length("app"."product_question"."body") BETWEEN 1 AND 500 AND char_length(coalesce("app"."product_question"."answer", '-')) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
ALTER TABLE "app"."product_question" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."support_message" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"author" text NOT NULL,
	"staff_user_id" uuid,
	"body" text NOT NULL,
	"internal" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_message_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "support_message_seq_key" UNIQUE("tenant_id","ticket_id","seq"),
	CONSTRAINT "support_message_author_check" CHECK ("app"."support_message"."author" IN ('shopper', 'staff', 'system')),
	CONSTRAINT "support_message_internal_check" CHECK (NOT "app"."support_message"."internal" OR "app"."support_message"."author" <> 'shopper'),
	CONSTRAINT "support_message_body_check" CHECK (char_length("app"."support_message"."body") BETWEEN 1 AND 4000)
);
--> statement-breakpoint
ALTER TABLE "app"."support_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."support_presence" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_presence_pkey" PRIMARY KEY("tenant_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "app"."support_presence" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."support_setting" (
	"tenant_id" uuid NOT NULL,
	"chat_enabled" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_setting_pkey" PRIMARY KEY("tenant_id")
);
--> statement-breakpoint
ALTER TABLE "app"."support_setting" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."support_ticket" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"number" integer NOT NULL,
	"channel" text DEFAULT 'form' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"subject" text NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"customer_id" uuid,
	"order_id" uuid,
	"assignee_user_id" uuid,
	"link_salt" text NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"shopper_seen_at" timestamp with time zone,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_ticket_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "support_ticket_number_key" UNIQUE("tenant_id","number"),
	CONSTRAINT "support_ticket_channel_check" CHECK ("app"."support_ticket"."channel" IN ('form', 'chat')),
	CONSTRAINT "support_ticket_status_check" CHECK ("app"."support_ticket"."status" IN ('open', 'pending', 'resolved', 'closed')),
	CONSTRAINT "support_ticket_priority_check" CHECK ("app"."support_ticket"."priority" IN ('low', 'normal', 'high', 'urgent')),
	CONSTRAINT "support_ticket_text_check" CHECK (char_length("app"."support_ticket"."subject") BETWEEN 1 AND 150 AND char_length("app"."support_ticket"."name") BETWEEN 1 AND 100 AND char_length(coalesce("app"."support_ticket"."email", '-')) BETWEEN 1 AND 254)
);
--> statement-breakpoint
ALTER TABLE "app"."support_ticket" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "app"."payment_attempt" DROP CONSTRAINT "payment_attempt_status_check";--> statement-breakpoint
ALTER TABLE "app"."faq_entry" ADD CONSTRAINT "faq_entry_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_question" ADD CONSTRAINT "product_question_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_question" ADD CONSTRAINT "product_question_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "app"."product"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_question" ADD CONSTRAINT "product_question_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."support_message" ADD CONSTRAINT "support_message_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."support_message" ADD CONSTRAINT "support_message_ticket_fk" FOREIGN KEY ("tenant_id","ticket_id") REFERENCES "app"."support_ticket"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."support_presence" ADD CONSTRAINT "support_presence_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."support_setting" ADD CONSTRAINT "support_setting_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."support_ticket" ADD CONSTRAINT "support_ticket_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."support_ticket" ADD CONSTRAINT "support_ticket_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."support_ticket" ADD CONSTRAINT "support_ticket_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "app"."order"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_question_product_idx" ON "app"."product_question" USING btree ("tenant_id","product_id","created_at");--> statement-breakpoint
CREATE INDEX "product_question_recent_idx" ON "app"."product_question" USING btree ("tenant_id","created_at","id");--> statement-breakpoint
CREATE INDEX "support_ticket_recent_idx" ON "app"."support_ticket" USING btree ("tenant_id","last_message_at","id");--> statement-breakpoint
CREATE INDEX "support_ticket_customer_idx" ON "app"."support_ticket" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "support_ticket_email_idx" ON "app"."support_ticket" USING btree ("tenant_id","email");--> statement-breakpoint
ALTER TABLE "app"."outbox" ADD CONSTRAINT "outbox_kind_check" CHECK (("app"."outbox"."tenant_id" IS NULL AND "app"."outbox"."kind" IN ('verify-email', 'reset-password'))
          OR ("app"."outbox"."tenant_id" IS NOT NULL AND "app"."outbox"."kind" IN ('invitation', 'shopper-code', 'shopper-delete-code', 'shopper-account-notice', 'sms-code', 'sms-order', 'sms-notice', 'order-placed', 'order-confirmed', 'order-shipped', 'order-tracking-updated', 'order-delivered', 'order-cancelled', 'order-payment-confirmed', 'order-new', 'low-stock', 'return-update', 'return-new', 'support-shopper', 'support-staff')));--> statement-breakpoint
ALTER TABLE "app"."payment_attempt" ADD CONSTRAINT "payment_attempt_status_check" CHECK ("app"."payment_attempt"."status" IN ('open', 'completed', 'closed', 'review', 'resolved'));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."faq_entry" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."product_question" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."support_message" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."support_presence" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."support_setting" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."support_ticket" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.support_ticket FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.support_message FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.support_setting FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.support_presence FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.product_question FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.faq_entry FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A message is never rewritten; it goes only with its ticket, when the account is deleted.
GRANT SELECT, INSERT ON app.support_message TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app.support_ticket, app.support_presence, app.product_question, app.faq_entry TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.support_setting TO app_user;
--> statement-breakpoint
-- The worker prunes expired rate limit counters. The table holds hashes, not tenant data.
GRANT SELECT, DELETE ON app.rate_limit TO app_worker;
