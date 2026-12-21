CREATE TABLE "app"."search_synonym" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"terms" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_synonym_pkey" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "search_synonym_terms_check" CHECK (cardinality("app"."search_synonym"."terms") BETWEEN 2 AND 10)
);
--> statement-breakpoint
ALTER TABLE "app"."search_synonym" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."search_term" (
	"tenant_id" uuid NOT NULL,
	"day" date NOT NULL,
	"term" text NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	"zero_results" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "search_term_pkey" PRIMARY KEY("tenant_id","day","term"),
	CONSTRAINT "search_term_term_check" CHECK (char_length("app"."search_term"."term") BETWEEN 2 AND 60),
	CONSTRAINT "search_term_counts_check" CHECK ("app"."search_term"."zero_results" >= 0 AND "app"."search_term"."searches" >= "app"."search_term"."zero_results")
);
--> statement-breakpoint
ALTER TABLE "app"."search_term" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."search_synonym" ADD CONSTRAINT "search_synonym_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."search_term" ADD CONSTRAINT "search_term_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "app"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "search_term_recent_idx" ON "app"."search_term" USING btree ("tenant_id","term");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."search_synonym" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."search_term" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- Hand-written below this line: FORCE and grants (drizzle-kit emits neither). Runs as app_owner.
ALTER TABLE app.search_synonym FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.search_term FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.search_synonym TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app.search_term TO app_user;
--> statement-breakpoint
-- A trusted extension, so app_owner (which has CREATE on the database) may install it. In schema
-- app, the one schema the runtime roles may use.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA app;
--> statement-breakpoint
-- The text of a product, for full-text search and relevance. Not in the drizzle schema, so
-- ordinary selects do not carry it. No GIN index: under row-level security PostgreSQL cannot use
-- one here, because the text operators are not leakproof.
ALTER TABLE app.product ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english'::regconfig, title), 'A') ||
  setweight(to_tsvector('english'::regconfig, coalesce(brand, '')), 'B') ||
  setweight(to_tsvector('english'::regconfig, coalesce(description, '')), 'C') ||
  setweight(jsonb_to_tsvector('english'::regconfig, specifications, '["string"]'), 'D')
) STORED;
