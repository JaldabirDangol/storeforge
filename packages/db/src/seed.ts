import { eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import { organization, tenantSettings } from './schema/index.js';
import { createDb, createTenantDb } from './tenant-db.js';
import { addVerifiedStoreHost } from './tenant-domain.js';

/**
 * The development seed's sample business. Sample data only: example.com addresses (reserved,
 * RFC 2606), a phone number made of zeros, an invented name. Never real people or shops.
 *
 * The owner account is not created here: staff accounts go through Better Auth in the api, so
 * the api's `db:seed` entry (apps/api/src/seed.ts) creates the business and its owner with the
 * first-owner setup, then calls {@link seedSampleStore} for the rest.
 */
export const SAMPLE_STORE = {
  slug: 'sample-store',
  businessName: 'Himal Sample Store',
  ownerName: 'Sample Owner',
  ownerEmail: 'owner@example.com',
  contactEmail: 'hello@example.com',
  contactPhone: '+977 0000000000',
  promoText: 'Free delivery inside Kathmandu Valley on orders over Rs 3,000',
  returnsUrl: 'https://example.com/returns',
  socialLinks: [
    { label: 'Facebook', href: 'https://example.com/facebook' },
    { label: 'Instagram', href: 'https://example.com/instagram' },
  ],
  currency: 'NPR',
  timezone: 'Asia/Kathmandu',
} as const;

export class SeedRefusedError extends Error {
  override readonly name = 'SeedRefusedError';
}

/** The seed loads sample data, so it refuses to touch a production database. */
export function assertSeedAllowed(env: Record<string, string | undefined> = process.env): void {
  if (env.NODE_ENV === 'production') {
    throw new SeedRefusedError(
      'Refusing to seed: NODE_ENV is production. The seed writes sample data for development only.',
    );
  }
}

/** The sample business's id, or null when it does not exist yet. Organization is global. */
export async function findSampleBusiness(pool: pg.Pool): Promise<string | null> {
  const rows = await createDb(pool)
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.slug, SAMPLE_STORE.slug))
    .limit(1);
  return rows[0]?.id ?? null;
}

/**
 * Fills in the sample business's settings and its store host, as app_user inside
 * `TenantDb.run` (the same path the api uses). Only empty settings are filled, so a value
 * changed since (in the dashboard, for example) is never overwritten. Idempotent. The business and its `tenant_settings` row must already exist.
 */
export async function seedSampleStore(
  pool: pg.Pool,
  input: { tenantId: string; storeHost: string },
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  assertSeedAllowed(env);
  await createTenantDb(pool).run({ tenantId: input.tenantId }, async (tx) => {
    const updated = await tx
      .update(tenantSettings)
      .set({
        contactEmail: sql`coalesce(${tenantSettings.contactEmail}, ${SAMPLE_STORE.contactEmail})`,
        contactPhone: sql`coalesce(${tenantSettings.contactPhone}, ${SAMPLE_STORE.contactPhone})`,
        promoText: sql`coalesce(${tenantSettings.promoText}, ${SAMPLE_STORE.promoText})`,
        returnsUrl: sql`coalesce(${tenantSettings.returnsUrl}, ${SAMPLE_STORE.returnsUrl})`,
        socialLinks: sql`case when ${tenantSettings.socialLinks} = '[]'::jsonb then ${JSON.stringify(SAMPLE_STORE.socialLinks)}::jsonb else ${tenantSettings.socialLinks} end`,
      })
      .where(eq(tenantSettings.tenantId, input.tenantId))
      .returning({ tenantId: tenantSettings.tenantId });
    if (updated.length !== 1) {
      throw new Error('the sample business has no tenant_settings row');
    }
    await addVerifiedStoreHost(tx, { tenantId: input.tenantId, host: input.storeHost });
  });
}
