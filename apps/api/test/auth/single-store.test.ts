/**
 * DEPLOYMENT_MODE=single (acceptance criterion 1): one business, created by the first-owner
 * setup exactly once; staff join only by invitation.
 */
import { createDb } from '@storeforge/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FirstOwnerError, createFirstOwner } from '../../src/platform/auth/index.js';
import { PG_POOL } from '../../src/platform/db/index.js';
import { AuthTestEnv, PASSWORD, type Actor } from '../support/auth.js';

const env = new AuthTestEnv();
let owner: Actor & { businessId: string };

beforeAll(async () => {
  await env.start('single');
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('first-owner setup (create-admin)', () => {
  it('creates the business, its settings, the verified owner and a working set-password link', async () => {
    owner = await env.createOwner('Owner@Single.test', 'Single shop');
    const [org] = await env.sql<{ id: string; slug: string }>(
      'select id, slug from app.organization',
    );
    expect(org).toEqual({ id: owner.businessId, slug: 'single-shop' });
    expect(await env.sql('select store_name, currency, timezone from app.tenant_settings')).toEqual(
      [{ store_name: 'Single shop', currency: 'NPR', timezone: 'Asia/Kathmandu' }],
    );
    expect(await env.sql('select email, email_verified from app."user"')).toEqual([
      { email: 'owner@single.test', email_verified: true },
    ]);
    const me = await env.call('GET', '/api/v1/admin/me', { cookie: owner.cookie });
    expect(me.body).toMatchObject({ role: 'owner', business: { id: owner.businessId } });
    expect(me.body.permissions).toContain('billing:manage');
    expect(
      await env.sql(`select action from app.audit_log where tenant_id = $1`, [owner.businessId]),
    ).toEqual([{ action: 'business.created' }]);
  });

  it('runs once: a second run is refused and changes nothing', async () => {
    const run = createFirstOwner(
      {
        db: createDb(env.app.get(PG_POOL)),
        auth: env.auth,
        mailer: env.mailer,
        config: env.config,
      },
      { email: 'attacker@single.test', name: 'Mallory', businessName: 'Takeover' },
    );
    await expect(run).rejects.toBeInstanceOf(FirstOwnerError);
    await expect(run).rejects.toMatchObject({ code: 'ALREADY_SET_UP' });
    expect(
      await env.sql('select 1 from app."user" where email = $1', ['attacker@single.test']),
    ).toEqual([]);
    expect((await env.sql('select 1 from app.organization')).length).toBe(1);
  });
});

describe('sign-up is by invitation only', () => {
  it('refuses a sign-up without a pending invitation', async () => {
    const r = await env.call('POST', '/api/v1/auth/sign-up/email', {
      body: { email: 'stranger@single.test', password: PASSWORD, name: 'Stranger' },
    });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('SIGN_UP_REQUIRES_INVITATION');
    expect(
      await env.sql('select 1 from app."user" where email = $1', ['stranger@single.test']),
    ).toEqual([]);
  });

  it('lets an invited address sign up, verify and join', async () => {
    const staff = await env.join(owner, 'staff@single.test', 'staff', owner.businessId);
    const me = await env.call('GET', '/api/v1/admin/me', { cookie: staff.cookie });
    expect(me.body).toMatchObject({ role: 'staff', business: { id: owner.businessId } });
  });

  it('refuses the address again once its invitation is canceled', async () => {
    const inv = await env.invite(owner, 'late@single.test', 'staff', owner.businessId);
    await env.call('POST', '/api/v1/auth/organization/cancel-invitation', {
      cookie: owner.cookie,
      body: { invitationId: inv.body.id },
    });
    const r = await env.call('POST', '/api/v1/auth/sign-up/email', {
      body: {
        email: 'late@single.test',
        password: PASSWORD,
        name: 'Late',
        invitationId: inv.body.id,
      },
    });
    expect(r.status).toBe(403);
  });
});
