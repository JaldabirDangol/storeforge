CREATE TABLE "app"."outbox" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"kind" text NOT NULL,
	"payload" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"locked_until" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "outbox_kind_check" CHECK (("app"."outbox"."tenant_id" IS NULL AND "app"."outbox"."kind" IN ('verify-email', 'reset-password'))
          OR ("app"."outbox"."tenant_id" IS NOT NULL AND "app"."outbox"."kind" IN ('invitation'))),
	CONSTRAINT "outbox_status_check" CHECK (("app"."outbox"."status" IN ('pending', 'sending') AND "app"."outbox"."payload" IS NOT NULL)
          OR ("app"."outbox"."status" IN ('sent', 'dead') AND "app"."outbox"."payload" IS NULL)),
	CONSTRAINT "outbox_lease_check" CHECK (("app"."outbox"."status" = 'sending') = ("app"."outbox"."locked_until" IS NOT NULL)),
	CONSTRAINT "outbox_attempts_check" CHECK ("app"."outbox"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."outbox" ADD CONSTRAINT "outbox_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbox_pending_due_idx" ON "app"."outbox" USING btree ("next_attempt_at") WHERE "app"."outbox"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "outbox_sending_lease_idx" ON "app"."outbox" USING btree ("locked_until") WHERE "app"."outbox"."status" = 'sending';--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."outbox" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "outbox_platform_insert" ON "app"."outbox" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK (tenant_id IS NULL);--> statement-breakpoint
CREATE POLICY "outbox_worker_select" ON "app"."outbox" AS PERMISSIVE FOR SELECT TO "app_worker" USING (true);--> statement-breakpoint
CREATE POLICY "outbox_worker_update" ON "app"."outbox" AS PERMISSIVE FOR UPDATE TO "app_worker" USING (true) WITH CHECK (true);--> statement-breakpoint
-- Hand-written below this line (drizzle-kit emits neither FORCE nor grants). Runs as app_owner.
--
-- tenant_id is NULL for platform mail (staff email verification and password reset: staff are
-- global users, so that mail belongs to no business) and set for tenant mail (invitations).
-- RLS stays enabled and forced for both. Policies above:
--   tenant_isolation        tenant rows, only inside TenantDb.run for that tenant;
--   outbox_platform_insert  app_user may insert rows with tenant_id NULL, and read none back;
--   outbox_worker_select,
--   outbox_worker_update    app_worker sees and updates every row of this table only (the job
--                           table rule in docs/architecture/multi-tenancy.md).
ALTER TABLE app.outbox FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The api only enqueues. No SELECT: it never reads outbox rows (and so cannot use RETURNING).
GRANT INSERT ON app.outbox TO app_user;
--> statement-breakpoint
-- The worker reads and updates delivery state only: it cannot insert or delete rows, and cannot
-- change a row's id, tenant, kind or creation time.
GRANT SELECT ON app.outbox TO app_worker;
--> statement-breakpoint
GRANT UPDATE (payload, status, attempts, next_attempt_at, locked_until, last_error, sent_at) ON app.outbox TO app_worker;
