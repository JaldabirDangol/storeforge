import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { SAMPLE_STORE, SeedRefusedError, assertSeedAllowed, seedSampleStore } from '../src/seed.js';
import { tenantSettings } from '../src/schema/index.js';
import { createDb, createTenantDb } from '../src/tenant-db.js';
import { resolveTenantByHost } from '../src/tenant-domain.js';
import { asSuperuser, createTenants } from './support/seed.js';

const urls = inject('testDb');
const run = Date.now().toString(36);
const host = `seed-${run}.localhost`;

let pool: pg.Pool;
let tenantId: string;

beforeAll(async () => {
  tenantId = (await createTenants(urls.superuser, `seed-${run}`)).a;
  pool = new pg.Pool({ connectionString: urls.user, max: 2 });
  await createTenantDb(pool).run({ tenantId }, (tx) =>
    tx.insert(tenantSettings).values({ tenantId, storeName: 'Before seed' }),
  );
});

afterAll(async () => {
  await pool.end();
});

describe('seedSampleStore', () => {
  it('fills in the sample settings and store host, and can run twice', async () => {
    const env = { NODE_ENV: 'development' };
    await seedSampleStore(pool, { tenantId, storeHost: host }, env);
    await seedSampleStore(pool, { tenantId, storeHost: host }, env);

    const settings = await asSuperuser(
      urls.superuser,
      'select contact_email, contact_phone, promo_text, returns_url, social_links from app.tenant_settings where tenant_id = $1',
      [tenantId],
    );
    expect(settings.rows).toEqual([
      {
        contact_email: SAMPLE_STORE.contactEmail,
        contact_phone: SAMPLE_STORE.contactPhone,
        promo_text: SAMPLE_STORE.promoText,
        returns_url: SAMPLE_STORE.returnsUrl,
        social_links: SAMPLE_STORE.socialLinks,
      },
    ]);
    const domains = await asSuperuser(
      urls.superuser,
      'select host from app.tenant_domain where tenant_id = $1',
      [tenantId],
    );
    expect(domains.rows).toEqual([{ host }]);
    expect(await resolveTenantByHost(createDb(pool), host)).toBe(tenantId);
  });

  it('never overwrites a setting that was changed after the first seed', async () => {
    const env = { NODE_ENV: 'development' };
    await seedSampleStore(pool, { tenantId, storeHost: host }, env);
    await asSuperuser(
      urls.superuser,
      `update app.tenant_settings set contact_email = 'changed@example.com', promo_text = 'Changed promo',
         social_links = '[{"label":"Shop","href":"https://example.com/shop"}]' where tenant_id = $1`,
      [tenantId],
    );
    await seedSampleStore(pool, { tenantId, storeHost: host }, env);
    const r = await asSuperuser(
      urls.superuser,
      'select contact_email, promo_text, social_links from app.tenant_settings where tenant_id = $1',
      [tenantId],
    );
    expect(r.rows).toEqual([
      {
        contact_email: 'changed@example.com',
        promo_text: 'Changed promo',
        social_links: [{ label: 'Shop', href: 'https://example.com/shop' }],
      },
    ]);
  });

  it('uses reserved example addresses only', () => {
    for (const link of [SAMPLE_STORE.returnsUrl, ...SAMPLE_STORE.socialLinks.map((l) => l.href)]) {
      expect(new URL(link).hostname).toBe('example.com');
    }
    expect(SAMPLE_STORE.ownerEmail).toMatch(/@example\.com$/);
    expect(SAMPLE_STORE.contactEmail).toMatch(/@example\.com$/);
    expect(SAMPLE_STORE.contactPhone.replace(/\D/g, '').replace(/^977/, '')).toMatch(/^0+$/);
  });

  it('refuses to run when NODE_ENV is production', async () => {
    expect(() => assertSeedAllowed({ NODE_ENV: 'production' })).toThrow(SeedRefusedError);
    expect(() => assertSeedAllowed({ NODE_ENV: 'development' })).not.toThrow();
    await expect(
      seedSampleStore(pool, { tenantId, storeHost: 'other.localhost' }, { NODE_ENV: 'production' }),
    ).rejects.toThrow(SeedRefusedError);
    const domains = await asSuperuser(
      urls.superuser,
      "select 1 from app.tenant_domain where host = 'other.localhost'",
    );
    expect(domains.rows).toEqual([]);
  });
});
