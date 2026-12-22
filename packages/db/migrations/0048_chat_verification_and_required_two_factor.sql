ALTER TABLE "app"."tenant_settings" ADD COLUMN "require_two_factor" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."support_ticket" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."support_ticket" ADD COLUMN "verify_code_hash" text;--> statement-breakpoint
ALTER TABLE "app"."support_ticket" ADD COLUMN "verify_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."support_ticket" ADD COLUMN "verify_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Tickets of a signed-in shopper were written under their own account: already proven.
UPDATE "app"."support_ticket" SET "email_verified_at" = "created_at" WHERE "customer_id" IS NOT NULL;
