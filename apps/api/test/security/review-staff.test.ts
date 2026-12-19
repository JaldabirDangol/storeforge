/**
 * Regression tests for the staff findings of docs/security/review-phase2.md: H1 (invitations of
 * a removed member), M3 (a lower role acting on a higher invitation), M5 (audit gaps) and L1
 * (targeted sign-in lockout). M1 is in review-signup.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT_SIGN_IN_LIMIT } from '../../src/platform/auth/index.js';
import { AuthTestEnv, PASSWORD, nextIp, sessionCookie, type Actor } from '../support/auth.js';

const env = new AuthTestEnv();
let owner: Actor & { businessId: string };
let org = '';

const ORG = '/api/v1/auth/organization';
const post = (by: Actor, path: string, body: unknown, ip?: string) =>
  env.call('POST', `${ORG}/${path}`, { cookie: by.cookie, body, ...(ip ? { ip } : {}) });

async function memberIdOf(actor: Actor): Promise<string> {
  const [row] = await env.sql<{ id: string }>(
    'select id from app.member where user_id = $1 and organization_id = $2',
    [actor.userId, org],
  );
  return row!.id;
}

async function invitation(email: string) {
  const rows = await env.sql<{ id: string; role: string; status: string; expires_at: Date }>(
    'select id, role, status, expires_at from app.invitation where email = $1 order by created_at, id',
    [email],
  );
  return rows;
}

interface AuditRow {
  actor_user_id: string | null;
  entity_id: string | null;
  data: Record<string, unknown>;
  ip: string | null;
}

const auditRows = (action: string) =>
  env.sql<AuditRow>(
    `select actor_user_id, entity_id, data, ip from app.audit_log
      where tenant_id = $1 and action = $2 order by created_at, id`,
    [org, action],
  );

/** Signs up, verifies and tries to accept: the way a second address is used to come back. */
async function tryJoin(email: string, invitationId: string) {
  const actor = await env.signUpVerifyIn(email, invitationId);
  const accept = await post(actor, 'accept-invitation', { invitationId });
  const me = await env.call('GET', '/api/v1/admin/me', { cookie: actor.cookie });
  return { accept, me };
}

beforeAll(async () => {
  await env.start('multi');
  owner = await env.createOwner('owner@review.test', 'Review shop');
  org = owner.businessId;
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('H1 invitations die with the inviter', () => {
  it('cancels the pending invitations of a removed member', async () => {
    const admin = await env.join(owner, 'gone@review.test', 'admin', org);
    const inv = await env.invite(admin, 'alt@review.test', 'admin', org);
    expect(inv.status).toBe(200);
    const removed = await post(owner, 'remove-member', {
      memberIdOrEmail: 'gone@review.test',
      organizationId: org,
    });
    expect(removed.status).toBe(200);
    expect((await invitation('alt@review.test'))[0]!.status).toBe('canceled');
    const { accept, me } = await tryJoin('alt@review.test', inv.body.id as string);
    expect(accept.status).toBeGreaterThanOrEqual(400);
    expect(me.body.role ?? null).toBeNull();
  });

  it('cancels them on a demotion too', async () => {
    const admin = await env.join(owner, 'demoted@review.test', 'admin', org);
    const inv = await env.invite(admin, 'alt2@review.test', 'admin', org);
    const changed = await post(owner, 'update-member-role', {
      memberId: await memberIdOf(admin),
      role: 'staff',
      organizationId: org,
    });
    expect(changed.status).toBe(200);
    expect((await invitation('alt2@review.test'))[0]!.status).toBe('canceled');
    const { accept } = await tryJoin('alt2@review.test', inv.body.id as string);
    expect(accept.status).toBeGreaterThanOrEqual(400);
  });

  it('cancels them when the member leaves', async () => {
    const manager = await env.join(owner, 'leaver@review.test', 'manager', org);
    await env.invite(manager, 'alt3@review.test', 'manager', org);
    const left = await post(manager, 'leave', { organizationId: org });
    expect(left.status).toBe(200);
    expect((await invitation('alt3@review.test'))[0]!.status).toBe('canceled');
  });

  it('refuses at acceptance when the inviter is gone or outranked, however that happened', async () => {
    const admin = await env.join(owner, 'quiet@review.test', 'admin', org);
    const inv = await env.invite(admin, 'alt4@review.test', 'admin', org);
    // Changed behind the hooks' back (another path, an operator's SQL).
    await env.sql(`update app.member set role = 'manager' where user_id = $1`, [admin.userId]);
    const { accept, me } = await tryJoin('alt4@review.test', inv.body.id as string);
    expect(accept.status).toBe(403);
    expect(accept.body.code).toBe('INVITATION_NO_LONGER_VALID');
    expect(me.body.role ?? null).toBeNull();
    expect((await invitation('alt4@review.test'))[0]!.status).toBe('pending');
  });
});

describe('M3 a lower role cannot act on a higher invitation', () => {
  let manager: Actor;

  beforeAll(async () => {
    manager = await env.join(owner, 'mgr@review.test', 'manager', org);
  });

  it('refuses a resend and a silent replacement of an admin invitation', async () => {
    await env.invite(owner, 'boss@review.test', 'admin', org);
    await env.sql(
      `update app.invitation set expires_at = now() + interval '1 minute' where email = $1`,
      ['boss@review.test'],
    );
    const [before] = await invitation('boss@review.test');

    const resend = await post(manager, 'invite-member', {
      email: 'boss@review.test',
      role: 'staff',
      resend: true,
      organizationId: org,
    });
    expect(resend.status).toBe(403);
    const replace = await post(manager, 'invite-member', {
      email: 'Boss@review.test',
      role: 'staff',
      organizationId: org,
    });
    expect(replace.status).toBe(403);
    // Without organizationId the active business is used: same rule.
    expect(
      (await post(manager, 'invite-member', { email: 'boss@review.test', role: 'staff' })).status,
    ).toBe(403);

    expect(await invitation('boss@review.test')).toEqual([before]);
  });

  it('audits the implicit cancel and a resend by someone allowed to', async () => {
    const first = await env.invite(owner, 'again@review.test', 'staff', org);
    const resent = await post(manager, 'invite-member', {
      email: 'again@review.test',
      role: 'staff',
      resend: true,
      organizationId: org,
    });
    expect(resent.status).toBe(200);
    expect((await auditRows('staff.invitation_resent')).map((r) => r.entity_id)).toContain(
      first.body.id,
    );
    expect((await env.invite(owner, 'again@review.test', 'manager', org)).status).toBe(200);
    const canceled = await auditRows('staff.invitation_canceled');
    expect(canceled.filter((r) => r.entity_id === first.body.id)).toEqual([
      expect.objectContaining({ actor_user_id: owner.userId }),
    ]);
  });
});

describe('SEC-AUDIT-01 M5 the audit log says who, from where, and what', () => {
  it('names the actor and the address on role changes and removals', async () => {
    const staff = await env.join(owner, 'audited@review.test', 'staff', org);
    const memberId = await memberIdOf(staff);
    await post(
      owner,
      'update-member-role',
      { memberId, role: 'manager', organizationId: org },
      '203.0.113.7',
    );
    await post(
      owner,
      'remove-member',
      { memberIdOrEmail: memberId, organizationId: org },
      '203.0.113.8',
    );
    const changed = (await auditRows('staff.member_role_changed')).filter(
      (r) => r.entity_id === memberId,
    );
    expect(changed).toEqual([
      expect.objectContaining({ actor_user_id: owner.userId, ip: '203.0.113.7' }),
    ]);
    const removed = (await auditRows('staff.member_removed')).filter(
      (r) => r.entity_id === memberId,
    );
    expect(removed).toEqual([
      expect.objectContaining({ actor_user_id: owner.userId, ip: '203.0.113.8' }),
    ]);
  });

  it('records a business update and a member leaving', async () => {
    const staff = await env.join(owner, 'quitter@review.test', 'staff', org);
    const memberId = await memberIdOf(staff);
    const updated = await post(
      owner,
      'update',
      { data: { name: 'Review shop 2' }, organizationId: org },
      '203.0.113.9',
    );
    expect(updated.status).toBe(200);
    expect(await auditRows('business.updated')).toEqual([
      expect.objectContaining({
        actor_user_id: owner.userId,
        ip: '203.0.113.9',
        data: expect.objectContaining({ name: 'Review shop 2' }),
      }),
    ]);
    expect((await post(staff, 'leave', { organizationId: org })).status).toBe(200);
    expect((await auditRows('staff.member_left')).filter((r) => r.entity_id === memberId)).toEqual([
      expect.objectContaining({ actor_user_id: staff.userId }),
    ]);
  });

  it('records failed sign-ins and the lockout, once', async () => {
    const staff = await env.join(owner, 'guessed@review.test', 'staff', org);
    const ip = '198.51.100.20';
    const statuses: number[] = [];
    for (let i = 0; i < ACCOUNT_SIGN_IN_LIMIT.perAddress.max + 2; i += 1) {
      const r = await env.call('POST', '/api/v1/auth/sign-in/email', {
        body: { email: 'guessed@review.test', password: 'wrong password 1' },
        ip,
      });
      statuses.push(r.status);
    }
    expect(statuses.slice(-2)).toEqual([429, 429]);
    // Written after the response, so that sign-in timing says nothing about the account.
    await expect
      .poll(async () => (await auditRows('staff.sign_in_failed')).filter((r) => r.ip === ip).length)
      .toBe(ACCOUNT_SIGN_IN_LIMIT.perAddress.max);
    await expect
      .poll(async () => await auditRows('staff.sign_in_locked'))
      .toEqual([expect.objectContaining({ entity_id: staff.userId, ip })]);
  });
});

describe('L1 a stranger cannot lock a staff account out', () => {
  const signIn = (email: string, password: string, ip: string, cookie?: string) =>
    env.call('POST', '/api/v1/auth/sign-in/email', {
      body: { email, password },
      ip,
      ...(cookie ? { cookie } : {}),
    });
  const deviceCookie = (setCookies: string[]) =>
    setCookies.find((c) => c.startsWith('__Host-staff_device='));

  let device = '';

  beforeAll(async () => {
    await env.join(owner, 'target@review.test', 'staff', org);
    const r = await signIn('target@review.test', PASSWORD, nextIp());
    device = deviceCookie(r.setCookies)?.split(';')[0] ?? '';
  });

  it('marks a device that has signed in with a __Host- cookie', async () => {
    const r = await signIn('target@review.test', PASSWORD, nextIp());
    const cookie = deviceCookie(r.setCookies)!;
    for (const attribute of ['HttpOnly', 'Secure', 'Path=/', 'SameSite=Lax']) {
      expect(cookie).toContain(attribute);
    }
    expect(cookie).not.toContain('Domain=');
    expect(cookie).not.toContain('target');
    expect(sessionCookie(r.setCookies)).toBeDefined();
  });

  it('keeps the account open to others after ten wrong passwords from ten addresses', async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await signIn('target@review.test', 'wrong password 1', nextIp())).status).toBe(401);
    }
    expect((await signIn('target@review.test', PASSWORD, nextIp())).status).toBe(200);
  });

  it('still caps guesses from unknown devices, and never blocks the known device', async () => {
    let limited = 0;
    for (let i = 0; i < ACCOUNT_SIGN_IN_LIMIT.account.max + 5; i += 1) {
      if ((await signIn('target@review.test', 'wrong password 1', nextIp())).status === 429) {
        limited += 1;
      }
    }
    expect(limited).toBeGreaterThanOrEqual(5);
    expect((await signIn('target@review.test', PASSWORD, nextIp())).status).toBe(429);
    expect((await signIn('target@review.test', PASSWORD, nextIp(), device)).status).toBe(200);
    // A forged or altered cookie is worth nothing.
    const forged = `${device.slice(0, -6)}AAAAA=`;
    expect((await signIn('target@review.test', PASSWORD, nextIp(), forged)).status).toBe(429);
  });

  it('gives a known device its own, limited, number of tries', async () => {
    let limited = 0;
    for (let i = 0; i < ACCOUNT_SIGN_IN_LIMIT.perAddress.max + 2; i += 1) {
      const r = await signIn('target@review.test', 'wrong password 1', nextIp(), device);
      if (r.status === 429) limited += 1;
    }
    expect(limited).toBeGreaterThanOrEqual(2);
  });

  it("does not let one account's device cookie work for another account", async () => {
    await env.join(owner, 'other@review.test', 'staff', org);
    for (let i = 0; i < ACCOUNT_SIGN_IN_LIMIT.account.max; i += 1) {
      await signIn('other@review.test', 'wrong password 1', nextIp());
    }
    expect((await signIn('other@review.test', PASSWORD, nextIp(), device)).status).toBe(429);
  });

  it('lets a password reset, which proves control of the mailbox, mark the device', async () => {
    await env.call('POST', '/api/v1/auth/request-password-reset', {
      body: { email: 'other@review.test', redirectTo: `${env.config.adminOrigin}/reset-password` },
    });
    const url = env.mailer.last('reset-password', 'other@review.test')!.url;
    const reset = await env.setPassword(url, 'a brand new passphrase 2');
    expect(reset.status).toBe(200);
    const cookie = deviceCookie(reset.setCookies)?.split(';')[0];
    expect(cookie).toBeDefined();
    const r = await signIn('other@review.test', 'a brand new passphrase 2', nextIp(), cookie);
    expect(r.status).toBe(200);
  });
});
