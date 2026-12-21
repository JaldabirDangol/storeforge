CREATE TABLE "app"."two_factor" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"verified" boolean DEFAULT true NOT NULL,
	"failed_verification_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "app"."user" ADD COLUMN "two_factor_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "two_factor_user_id_key" ON "app"."two_factor" USING btree ("user_id");--> statement-breakpoint
-- Hand-written from here on (drizzle-kit emits no grants). A global staff table like
-- app.session: no tenant_id, no RLS. Only the api reaches it; the worker gets nothing.
GRANT SELECT, INSERT, UPDATE, DELETE ON app.two_factor TO app_user;
