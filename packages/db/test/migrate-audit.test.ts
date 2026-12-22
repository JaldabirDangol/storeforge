import { readFileSync } from 'node:fs';
import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';
import { runAudit } from '../src/audit.js';
import { applyMigrations, applyRoles } from '../src/migrate.js';
import { testPasswords } from './support/env.js';
import { asSuperuser } from './support/seed.js';

const urls = inject('testDb');
const journal = JSON.parse(
  readFileSync(new URL('../migrations/meta/_journal.json', import.meta.url), 'utf8'),
) as { entries: unknown[] };

describe('migrations', () => {
  it('created every table owned by app_owner, tenant tables with RLS enabled and forced', async () => {
    const r = await asSuperuser(
      urls.superuser,
      `SELECT c.relname, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'app' AND c.relkind = 'r' ORDER BY c.relname`,
    );
    expect(r.rows).toEqual([
      { relname: 'account', owner: 'app_owner', enabled: false, forced: false },
      { relname: 'audit_log', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'blocked_contact', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'cart', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'cart_item', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'catalog_revision', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'category', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'collection', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'collection_product', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'customer', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'customer_address', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'customer_push_token', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'customer_session', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'customer_token', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'discount', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'discount_redemption', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'faq_entry', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'fulfillment', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'idempotency_key', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'inventory_level', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'inventory_movement', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'invitation', owner: 'app_owner', enabled: false, forced: false },
      { relname: 'loyalty_account', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'loyalty_entry', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'loyalty_order', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'loyalty_program', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'member', owner: 'app_owner', enabled: false, forced: false },
      { relname: 'order', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'order_counter', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'order_event', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'order_line', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'organization', owner: 'app_owner', enabled: false, forced: false },
      { relname: 'outbox', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'payment', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'payment_attempt', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product_category', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product_image', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product_option', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product_option_value', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product_pair', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product_question', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product_review', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product_signal', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'product_variant', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'promotion', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'promotion_redemption', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'rate_limit', owner: 'app_owner', enabled: false, forced: false },
      { relname: 'referral', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'refund', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'return_exclusion', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'return_item', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'return_photo', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'return_policy', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'return_request', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'review_photo', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'search_synonym', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'search_term', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'session', owner: 'app_owner', enabled: false, forced: false },
      { relname: 'shipping_rate', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'shipping_zone', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'shopper_event', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'shopper_profile', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'stock_alert', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'stock_alert_setting', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'store_page', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'storefront_theme', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'support_message', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'support_presence', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'support_setting', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'support_ticket', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'tenant_domain', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'tenant_settings', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'two_factor', owner: 'app_owner', enabled: false, forced: false },
      { relname: 'user', owner: 'app_owner', enabled: false, forced: false },
      { relname: 'variant_option_value', owner: 'app_owner', enabled: true, forced: true },
      { relname: 'verification', owner: 'app_owner', enabled: false, forced: false },
      { relname: 'wishlist_item', owner: 'app_owner', enabled: true, forced: true },
    ]);
  });

  it('can run again: roles and migrations are idempotent', async () => {
    const count = async () =>
      (
        await asSuperuser<{ n: number }>(
          urls.superuser,
          'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
        )
      ).rows[0]!.n;
    const before = await count();
    expect(before).toBe(journal.entries.length);
    await applyRoles(urls.superuser, testPasswords);
    await applyMigrations(urls.migrate);
    expect(await count()).toBe(before);
  });

  it('refuses to apply the roles file without a password', async () => {
    await expect(applyRoles(urls.superuser, { ...testPasswords, appWorker: '' })).rejects.toThrow(
      /password for role app_worker is missing/,
    );
  });
});

describe('SEC-RLS-15 CI audit', () => {
  it('returns zero rows on the migrated database', async () => {
    expect(await runAudit(urls.superuser)).toEqual([]);
  });

  it('catches a tenant table created without FORCE ROW LEVEL SECURITY or a policy', async () => {
    const client = new pg.Client({ connectionString: urls.migrate });
    await client.connect();
    try {
      await client.query('SET ROLE app_owner');
      await client.query('CREATE TABLE app.audit_plant (tenant_id uuid NOT NULL)');
      await client.query('ALTER TABLE app.audit_plant ENABLE ROW LEVEL SECURITY');
      const problems = await runAudit(urls.superuser);
      expect(problems).toEqual([
        {
          problem: 'tenant table not protected',
          detail: {
            relname: 'audit_plant',
            enabled: true,
            forced: false,
            owner: 'app_owner',
            permissive_policies: '0',
          },
        },
      ]);
    } finally {
      await client.query('DROP TABLE IF EXISTS app.audit_plant');
      await client.end();
    }
    expect(await runAudit(urls.superuser)).toEqual([]);
  });
});
