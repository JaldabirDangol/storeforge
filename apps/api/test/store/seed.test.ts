/** `bun run db:seed` (apps/api/src/seed.ts): sample business, idempotent, development only. */
import { SAMPLE_STORE, SeedRefusedError } from '@storeforge/db/seed';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PG_POOL } from '../../src/platform/db/index.js';
import { runSeed } from '../../src/seed.js';
import { AuthTestEnv, PASSWORD } from '../support/auth.js';

const DEV = { NODE_ENV: 'development' };

describe('db:seed on an empty development database', () => {
  const env = new AuthTestEnv();
  let pool: pg.Pool;

  beforeAll(async () => {
    await env.start('single', []);
    pool = env.app.get(PG_POOL);
  }, 120_000);

  afterAll(async () => {
    await env.stop();
  });

  it('runs twice without error and creates the sample business once', async () => {
    const first = await runSeed(env.config, pool, DEV);
    const second = await runSeed(env.config, pool, DEV);
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.businessId).toBe(first.businessId);

    expect(await env.sql('select slug, name from app.organization')).toEqual([
      { slug: SAMPLE_STORE.slug, name: SAMPLE_STORE.businessName },
    ]);
    expect(await env.sql('select email, email_verified from app."user"')).toEqual([
      { email: SAMPLE_STORE.ownerEmail, email_verified: true },
    ]);
    expect(await env.sql('select role from app.member')).toEqual([{ role: 'owner' }]);
    expect(await env.sql('select host from app.tenant_domain')).toEqual([
      { host: env.config.storeHost },
    ]);
    expect(
      await env.sql('select store_name, contact_email, contact_phone from app.tenant_settings'),
    ).toEqual([
      {
        store_name: SAMPLE_STORE.businessName,
        contact_email: SAMPLE_STORE.contactEmail,
        contact_phone: SAMPLE_STORE.contactPhone,
      },
    ]);
  });

  it('serves the sample store on the store host', async () => {
    const r = await env.call('GET', '/api/v1/store/storefront', {
      host: env.config.storeHost,
      origin: null,
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      name: SAMPLE_STORE.businessName,
      contact: { email: SAMPLE_STORE.contactEmail, phone: SAMPLE_STORE.contactPhone },
    });
  });

  it('gives a set-password link that lets the sample owner sign in', async () => {
    const { setPasswordUrl } = await runSeed(env.config, pool, DEV);
    const set = await env.setPassword(setPasswordUrl, PASSWORD);
    expect(set.status).toBe(200);
    const actor = await env.signIn(SAMPLE_STORE.ownerEmail);
    expect(actor.cookie).toMatch(/^__Host-staff_session=/);
  });

  it('refuses to run when NODE_ENV is production', async () => {
    await expect(runSeed(env.config, pool, { NODE_ENV: 'production' })).rejects.toBeInstanceOf(
      SeedRefusedError,
    );
    await expect(
      runSeed({ ...env.config, nodeEnv: 'production' }, pool, DEV),
    ).rejects.toBeInstanceOf(SeedRefusedError);
  });
});

describe('db:seed on a single-store database that already has a real business', () => {
  const env = new AuthTestEnv();

  beforeAll(async () => {
    await env.start('single', []);
    await env.createOwner('owner@real-shop.test', 'Real Shop');
  }, 120_000);

  afterAll(async () => {
    await env.stop();
  });

  it('refuses and adds nothing', async () => {
    await expect(runSeed(env.config, env.app.get(PG_POOL), DEV)).rejects.toBeInstanceOf(
      SeedRefusedError,
    );
    expect(await env.sql('select slug from app.organization')).toEqual([{ slug: 'real-shop' }]);
    expect(
      await env.sql('select 1 from app."user" where email = $1', [SAMPLE_STORE.ownerEmail]),
    ).toEqual([]);
  });
});
