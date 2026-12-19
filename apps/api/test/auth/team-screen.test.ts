/**
 * The calls the dashboard's Team screen makes (apps/web/src/features/team/api.ts), with the
 * response fields it reads. Better Auth owns these routes, so an upgrade that changes their
 * shape shows up here. The role rules themselves are in privilege.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, type Actor } from '../support/auth.js';

const env = new AuthTestEnv();
let owner: Actor & { businessId: string };
let sam: Actor;
const base = '/api/v1/auth/organization';

beforeAll(async () => {
  await env.start('multi');
  owner = await env.createOwner('owner@team.test', 'Team Shop');
  const invited = await env.invite(owner, 'sam@team.test', 'staff', owner.businessId);
  sam = await env.signUpVerifyIn('sam@team.test');
  await post(sam, 'accept-invitation', { invitationId: invited.body.id });
}, 120_000);

afterAll(async () => {
  await env.stop();
});

const post = (actor: Actor, path: string, body: Record<string, unknown>) =>
  env.call('POST', `${base}/${path}`, { cookie: actor.cookie, body });
const get = (actor: Actor, path: string) =>
  env.call('GET', `${base}/${path}`, { cookie: actor.cookie });

async function memberId(email: string): Promise<string | undefined> {
  const list = await get(owner, 'list-members');
  return (list.body.members as { id: string; user: { email: string } }[]).find(
    (m) => m.user.email === email,
  )?.id;
}

describe('Team screen calls', () => {
  it('lists members with name, email, role and user id', async () => {
    const list = await get(owner, 'list-members');
    expect(list.status).toBe(200);
    expect(list.body.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: expect.any(String),
          userId: sam.userId,
          role: 'staff',
          user: expect.objectContaining({ email: 'sam@team.test', name: expect.any(String) }),
        }),
      ]),
    );
  });

  it('lists an invitation, resends it with the same id and cancels it', async () => {
    const invited = await post(owner, 'invite-member', { email: 'new@team.test', role: 'manager' });
    const id = invited.body.id as string;
    const resent = await post(owner, 'invite-member', {
      email: 'new@team.test',
      role: 'manager',
      resend: true,
    });
    expect(resent.status).toBe(200);
    expect(resent.body.id).toBe(id);
    const pending = await get(owner, 'list-invitations');
    expect(pending.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id,
          email: 'new@team.test',
          role: 'manager',
          status: 'pending',
          expiresAt: expect.any(String),
        }),
      ]),
    );
    expect((await post(owner, 'cancel-invitation', { invitationId: id })).status).toBe(200);
  });

  it('shows pending invitations only to roles that may invite', async () => {
    await post(owner, 'invite-member', { email: 'hidden@team.test', role: 'staff' });
    const list = await get(sam, 'list-invitations');
    expect(list.status).toBe(403);
    const full = await get(sam, 'get-full-organization');
    expect(full.status).toBe(200);
    expect(full.body.invitations).toEqual([]);
  });

  it('changes a role, then removes the member by member id', async () => {
    const id = await memberId('sam@team.test');
    expect(
      (await post(owner, 'update-member-role', { memberId: id, role: 'manager' })).status,
    ).toBe(200);
    expect((await post(owner, 'remove-member', { memberIdOrEmail: id })).status).toBe(200);
    expect(await memberId('sam@team.test')).toBeUndefined();
  });
});
