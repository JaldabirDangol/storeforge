ALTER TABLE "app"."customer_token" DROP CONSTRAINT "customer_token_purpose_check";--> statement-breakpoint
ALTER TABLE "app"."outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "app"."customer" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."customer" ALTER COLUMN "email_verified_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."customer" ADD COLUMN "login_phone" text;--> statement-breakpoint
ALTER TABLE "app"."customer" ADD COLUMN "phone_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."customer" ADD COLUMN "sms_order_updates" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."customer_token" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."tenant_settings" ADD COLUMN "sms_order_updates" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."customer_token" ADD CONSTRAINT "customer_token_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "app"."customer"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_login_phone_key" ON "app"."customer" USING btree ("tenant_id","login_phone");--> statement-breakpoint
ALTER TABLE "app"."customer" ADD CONSTRAINT "customer_identifier_check" CHECK ("app"."customer"."email" IS NOT NULL OR "app"."customer"."login_phone" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "app"."customer" ADD CONSTRAINT "customer_login_phone_check" CHECK ("app"."customer"."login_phone" IS NULL OR "app"."customer"."login_phone" ~ '^[+]9779[6-8][0-9]{8}$');--> statement-breakpoint
ALTER TABLE "app"."customer_token" ADD CONSTRAINT "customer_token_purpose_check" CHECK ("app"."customer_token"."purpose" IN ('sign_in', 'delete_account', 'link_phone', 'link_email'));--> statement-breakpoint
ALTER TABLE "app"."outbox" ADD CONSTRAINT "outbox_kind_check" CHECK (("app"."outbox"."tenant_id" IS NULL AND "app"."outbox"."kind" IN ('verify-email', 'reset-password'))
          OR ("app"."outbox"."tenant_id" IS NOT NULL AND "app"."outbox"."kind" IN ('invitation', 'shopper-code', 'shopper-delete-code', 'shopper-account-notice', 'sms-code', 'sms-order', 'sms-notice', 'order-placed', 'order-confirmed', 'order-shipped', 'order-tracking-updated', 'order-delivered', 'order-cancelled', 'order-payment-confirmed', 'order-new', 'low-stock')));