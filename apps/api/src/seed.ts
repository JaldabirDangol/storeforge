import 'reflect-metadata';
import { createDb } from '@storeforge/db';
import {
  SAMPLE_STORE,
  SeedRefusedError,
  assertSeedAllowed,
  findSampleBusiness,
  seedSampleStore,
} from '@storeforge/db/seed';
import { pathToFileURL } from 'node:url';
import type pg from 'pg';
import {
  FirstOwnerError,
  InMemoryAuthMailer,
  StaffStore,
  createFirstOwner,
  createStaffAuth,
} from './platform/auth/index.js';
import { ConfigError, httpsOrigin, loadConfig, type AppConfig } from './platform/config/index.js';
import { createPool } from './platform/db/index.js';
import { withoutPort } from './platform/tenancy/index.js';

export interface SeedResult {
  businessId: string;
  /** True when this run created the business and its owner; false when it already existed. */
  created: boolean;
  /** A fresh one-time link (1 hour) where the sample owner sets a password. */
  setPasswordUrl: string;
  storeHost: string;
}

/**
 * The development seed (`bun run db:seed`): a sample business with its settings, its store host
 * in `tenant_domain` and one owner account. Sample data only (see SAMPLE_STORE).
 *
 * The business and owner are made by the same first-owner setup as `create-admin`, so the owner
 * is a real Better Auth account with a one-time set-password link. Idempotent: a second run finds
 * the sample business by its slug, creates nobody, re-applies the sample settings and host, and
 * issues a new set-password link. Refuses NODE_ENV=production, and refuses a single-store database that already has a
 * different business (a real install must not get sample data).
 */
export async function runSeed(
  config: AppConfig,
  pool: pg.Pool,
  env: Record<string, string | undefined> = process.env,
): Promise<SeedResult> {
  assertSeedAllowed(env);
  assertSeedAllowed({ NODE_ENV: config.nodeEnv });
  const storeHost = withoutPort(config.storeHost);
  const db = createDb(pool);
  const mailer = new InMemoryAuthMailer();
  const auth = createStaffAuth({ config, db, store: new StaffStore(db, pool), mailer });

  let businessId = await findSampleBusiness(pool);
  let setPasswordUrl: string | null = null;
  const created = businessId === null;
  if (businessId === null) {
    try {
      const result = await createFirstOwner(
        { db, auth, mailer, config },
        {
          email: SAMPLE_STORE.ownerEmail,
          name: SAMPLE_STORE.ownerName,
          businessName: SAMPLE_STORE.businessName,
          slug: SAMPLE_STORE.slug,
          currency: SAMPLE_STORE.currency,
          timezone: SAMPLE_STORE.timezone,
        },
      );
      businessId = result.businessId;
      setPasswordUrl = result.setPasswordUrl;
    } catch (err) {
      if (err instanceof FirstOwnerError && err.code === 'ALREADY_SET_UP') {
        throw new SeedRefusedError(
          'Refusing to seed: this single-store database already has a business that is not the ' +
            'sample store. The seed is for an empty development database.',
        );
      }
      throw err;
    }
  }
  await seedSampleStore(pool, { tenantId: businessId, storeHost }, env);
  if (setPasswordUrl === null) {
    // Second run: the owner exists. Hand out a new link the same way create-admin does.
    await auth.api.requestPasswordReset({
      body: {
        email: SAMPLE_STORE.ownerEmail,
        redirectTo: `${config.adminOrigin}/admin/reset-password`,
      },
    });
    const mail = mailer.last('reset-password', SAMPLE_STORE.ownerEmail);
    if (!mail) throw new Error('Better Auth did not issue a password link');
    setPasswordUrl = mail.url;
  }
  return { businessId, created, setPasswordUrl, storeHost };
}

async function main(): Promise<number> {
  // Checked before anything else, including the database connection.
  assertSeedAllowed();
  const config = loadConfig();
  const pool = createPool(config);
  try {
    const result = await runSeed(config, pool);
    console.log(
      `Sample store "${SAMPLE_STORE.businessName}" is ready at ${httpsOrigin(result.storeHost, config.publicHttpsPort)}`,
    );
    console.log(
      result.created
        ? `Created the owner account ${SAMPLE_STORE.ownerEmail}.`
        : `The owner account ${SAMPLE_STORE.ownerEmail} already exists; nothing new was created.`,
    );
    console.log('Set its password with this one-time link (valid 1 hour):');
    console.log(result.setPasswordUrl);
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      if (
        err instanceof ConfigError ||
        err instanceof SeedRefusedError ||
        err instanceof FirstOwnerError
      ) {
        console.error(err.message);
      } else {
        console.error('db:seed failed:', err instanceof Error ? err.message : err);
      }
      process.exitCode = 1;
    },
  );
}
