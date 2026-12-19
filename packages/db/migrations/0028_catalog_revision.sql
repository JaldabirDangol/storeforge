CREATE TABLE "app"."catalog_revision" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"revision" bigint NOT NULL,
	"xact" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app"."catalog_revision" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app"."catalog_revision" AS PERMISSIVE FOR ALL TO "app_user", "app_worker" USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());--> statement-breakpoint
-- Hand-written below this line: drizzle-kit emits no FORCE, grants or triggers. Runs as app_owner.
ALTER TABLE app.catalog_revision FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.catalog_revision TO app_user;
--> statement-breakpoint
-- Cascaded deletes run as the table owner, so their bump needs the same per-store rule.
CREATE POLICY owner_cascade ON app.catalog_revision FOR ALL TO app_owner
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
-- One bump per transaction, however many rows it changes.
CREATE FUNCTION app.bump_catalog_revision() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, app
  AS $$
BEGIN
  INSERT INTO app.catalog_revision AS r (tenant_id, revision, xact)
  VALUES (
    CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END,
    1,
    pg_current_xact_id()::text::bigint
  )
  ON CONFLICT (tenant_id) DO UPDATE SET revision = r.revision + 1, xact = excluded.xact
    WHERE r.xact <> excluded.xact;
  RETURN NULL;
END
$$;
--> statement-breakpoint
-- Deferred to commit: the revision row is locked last and briefly, so writers cannot deadlock on it.
CREATE CONSTRAINT TRIGGER product_catalog_revision AFTER INSERT OR UPDATE OR DELETE ON app.product
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.bump_catalog_revision();
--> statement-breakpoint
-- Deferred to commit: the revision row is locked last and briefly, so writers cannot deadlock on it.
CREATE CONSTRAINT TRIGGER product_variant_catalog_revision AFTER INSERT OR UPDATE OR DELETE ON app.product_variant
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.bump_catalog_revision();
--> statement-breakpoint
-- Deferred to commit: the revision row is locked last and briefly, so writers cannot deadlock on it.
CREATE CONSTRAINT TRIGGER product_category_catalog_revision AFTER INSERT OR UPDATE OR DELETE ON app.product_category
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.bump_catalog_revision();
--> statement-breakpoint
-- Deferred to commit: the revision row is locked last and briefly, so writers cannot deadlock on it.
CREATE CONSTRAINT TRIGGER category_catalog_revision AFTER INSERT OR UPDATE OR DELETE ON app.category
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.bump_catalog_revision();
--> statement-breakpoint
-- Deferred to commit: the revision row is locked last and briefly, so writers cannot deadlock on it.
CREATE CONSTRAINT TRIGGER product_option_catalog_revision AFTER INSERT OR UPDATE OR DELETE ON app.product_option
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.bump_catalog_revision();
--> statement-breakpoint
-- Deferred to commit: the revision row is locked last and briefly, so writers cannot deadlock on it.
CREATE CONSTRAINT TRIGGER product_option_value_catalog_revision AFTER INSERT OR UPDATE OR DELETE ON app.product_option_value
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.bump_catalog_revision();
--> statement-breakpoint
-- Deferred to commit: the revision row is locked last and briefly, so writers cannot deadlock on it.
CREATE CONSTRAINT TRIGGER variant_option_value_catalog_revision AFTER INSERT OR UPDATE OR DELETE ON app.variant_option_value
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.bump_catalog_revision();
