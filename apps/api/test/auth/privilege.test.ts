/** SEC-PRIV-01 to SEC-PRIV-03 and the input checks on Better Auth's organization routes. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, type Actor } from '../support/auth.js';

const env = new AuthTestEnv();
let owner: Actor & { businessId: string };
let admin: Actor;
let admin2: Actor;
let manager: Actor;
let staff: Actor;
let org = '';
const memberIds: Record<string, string> = {};

async function memberId(actor: Actor): Promise<string> {
  const [row] = await env.sql<{ id: string }>(
    'select id from app.member where user_id = $1 and organization_id = $2',
    [actor.userId, org],
  );
  return row!.id;
}

async function roleOf(id: string): Promise<string | undefined> {
  const [row] = await env.sql<{ role: string }>('select role from app.member where id = $1', [id]);
  return row?.role;
}

function changeRole(by: Actor, target: string, role: unknown) {
  return env.call('POST', '/api/v1/auth/organization/update-member-role', {
    cookie: by.cookie,
    body: { memberId: target, role, organizationId: org },
  });
}

beforeAll(async () => {
  await env.start('multi');
  owner = await env.createOwner('owner@p.test', 'Privilege shop');
  org = owner.businessId;
  admin = await env.join(owner, 'admin@p.test', 'admin', org);
  admin2 = await env.join(owner, 'admin2@p.test', 'admin', org);
  manager = await env.join(owner, 'manager@p.test', 'manager', org);
  staff = await env.join(owner, 'staff@p.test', 'staff', org);
  for (const [k, a] of Object.entries({ owner, admin, admin2, manager, staff })) {
    memberIds[k] = await memberId(a);
  }
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('SEC-PRIV-02 role changes follow the rank rule', () => {
  it('a staff member cannot raise their own role', async () => {
    const r = await changeRole(staff, memberIds.staff!, 'admin');
    expect(r.status).toBe(403);
    expect(await roleOf(memberIds.staff!)).toBe('staff');
  });

  it('a manager cannot change anyone (no member:update), even downwards', async () => {
    const r = await changeRole(manager, memberIds.staff!, 'manager');
    expect(r.status).toBe(403);
    expect(await roleOf(memberIds.staff!)).toBe('staff');
  });

  it('an admin cannot change another admin, and nobody changes their own role', async () => {
    expect((await changeRole(admin, memberIds.admin2!, 'staff')).status).toBe(403);
    expect(await roleOf(memberIds.admin2!)).toBe('admin');
    const self = await changeRole(admin, memberIds.admin!, 'staff');
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('CANNOT_CHANGE_OWN_ROLE');
  });

  it('an admin may move a member below them up to their own role and back', async () => {
    expect((await changeRole(admin, memberIds.staff!, 'manager')).status).toBe(200);
    expect(await roleOf(memberIds.staff!)).toBe('manager');
    expect((await changeRole(admin, memberIds.staff!, 'staff')).status).toBe(200);
    const audit = await env.sql<{ data: { from: string; to: string } }>(
      `select data from app.audit_log where tenant_id = $1 and action = 'staff.member_role_changed' order by created_at`,
      [org],
    );
    expect(audit.map((a) => `${a.data.from}->${a.data.to}`)).toEqual([
      'staff->manager',
      'manager->staff',
    ]);
  });

  it('refuses role lists and unknown roles with a 4xx, never a 500', async () => {
    for (const role of ['staff,admin', ['staff', 'admin'], 'superuser']) {
      const r = await changeRole(owner, memberIds.staff!, role);
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(r.status).toBeLessThan(500);
    }
    expect(await roleOf(memberIds.staff!)).toBe('staff');
  });
});

describe('SEC-PRIV-03 the owner role only moves by ownership transfer', () => {
  it('an admin cannot make themselves or anyone else owner, or demote the owner', async () => {
    expect((await changeRole(admin, memberIds.admin!, 'owner')).status).toBe(403);
    expect((await changeRole(admin, memberIds.staff!, 'owner')).status).toBe(403);
    expect((await changeRole(admin, memberIds.owner!, 'staff')).status).toBe(403);
    expect(await roleOf(memberIds.owner!)).toBe('owner');
  });

  it('even the owner cannot hand out the owner role through a role change', async () => {
    const r = await changeRole(owner, memberIds.admin!, 'owner');
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('OWNER_ROLE_NOT_GRANTABLE');
    expect(await roleOf(memberIds.admin!)).toBe('admin');
  });

  it('an admin cannot remove the owner or another admin', async () => {
    for (const email of ['owner@p.test', 'admin2@p.test']) {
      const r = await env.call('POST', '/api/v1/auth/organization/remove-member', {
        cookie: admin.cookie,
        body: { memberIdOrEmail: email, organizationId: org },
      });
      expect(r.status).toBe(403);
    }
    expect(await roleOf(memberIds.owner!)).toBe('owner');
    expect(await roleOf(memberIds.admin2!)).toBe('admin');
  });

  it('each refusal leaves an audit row with the actor and the reason', async () => {
    const rows = await env.sql<{ actor_user_id: string; data: { reason: string } }>(
      `select actor_user_id, data from app.audit_log where tenant_id = $1 and action = 'staff.privilege_refused'`,
      [org],
    );
    const reasons = rows.map((r) => r.data.reason);
    expect(reasons).toContain('OWNER_ROLE_NOT_GRANTABLE');
    expect(reasons).toContain('TARGET_NOT_OUTRANKED');
    expect(rows.every((r) => typeof r.actor_user_id === 'string')).toBe(true);
  });
});

describe('SEC-PRIV-01 invitations', () => {
  it('nobody invites an owner, an admin invites at most an admin', async () => {
    expect((await env.invite(owner, 'o2@p.test', 'owner', org)).status).toBeGreaterThanOrEqual(400);
    expect((await env.invite(admin, 'a3@p.test', 'admin', org)).status).toBe(200);
    expect((await env.invite(admin, 'o3@p.test', 'owner', org)).status).toBeGreaterThanOrEqual(400);
    expect(
      await env.sql('select 1 from app.invitation where email in ($1, $2)', [
        'o2@p.test',
        'o3@p.test',
      ]),
    ).toEqual([]);
  });
});

describe('input checks on Better Auth routes', () => {
  it('a malformed id is a 400, not a database error', async () => {
    const cases: [string, Record<string, unknown>][] = [
      ['/api/v1/auth/organization/set-active', { organizationId: 'not-a-uuid' }],
      ['/api/v1/auth/organization/accept-invitation', { invitationId: "1' or '1'='1" }],
      ['/api/v1/auth/organization/remove-member', { memberIdOrEmail: 'abc' }],
    ];
    for (const [path, body] of cases) {
      const r = await env.call('POST', path, { cookie: owner.cookie, body });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('INVALID_ID');
    }
  });
});
