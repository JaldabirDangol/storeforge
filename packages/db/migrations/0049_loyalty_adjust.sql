ALTER TABLE "app"."loyalty_entry" DROP CONSTRAINT "loyalty_entry_type_check";--> statement-breakpoint
ALTER TABLE "app"."loyalty_entry" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "app"."loyalty_entry" ADD CONSTRAINT "loyalty_entry_type_check" CHECK ("app"."loyalty_entry"."type" IN ('earn', 'redeem', 'restore', 'reverse', 'referral', 'expire', 'adjust'));