/**
 * docs/security/review-phase2.md, M1: knowing an invited address must not be enough to register
 * it and take the invited role. The invitation id, which only the mail holds, is the proof.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, PASSWORD, type Actor } from '../support/auth.js';

const env = new AuthTestEnv();
const multi = new AuthTestEnv();
let owner: Actor & { businessId: string };
let multiOwner: Actor & { businessId: string };

const signUp = (e: AuthTestEnv, email: string, invitationId?: string) =>
  e.call('POST', '/api/v1/auth/sign-up/email', {
    body: {
      email,
      password: PASSWORD,
      name: 'Someone',
      ...(invitationId === undefined ? {} : { invitationId }),
    },
  });

const users = (email: string) => env.sql('select 1 from app."user" where email = $1', [email]);

beforeAll(async () => {
  await env.start('single');
  owner = await env.createOwner('owner@m1.test', 'M1 shop');
  await multi.start('multi');
  multiOwner = await multi.createOwner('owner@m1m.test', 'M1 multi shop');
}, 120_000);

afterAll(async () => {
  await env.stop();
  await multi.stop();
});

describe('M1 sign-up for an invited address needs the invitation (single store)', () => {
  it('refuses every case without the right id, all with the same answer', async () => {
    const invited = await env.invite(owner, 'new@m1.test', 'admin', owner.businessId);
    const other = await env.invite(owner, 'else@m1.test', 'staff', owner.businessId);
    const answers = [
      await signUp(env, 'new@m1.test'),
      await signUp(env, 'new@m1.test', '01890000-0000-7000-8000-000000000000'),
      await signUp(env, 'new@m1.test', 'not-a-uuid'),
      await signUp(env, 'new@m1.test', other.body.id as string),
      await signUp(env, 'nobody@m1.test'),
      await signUp(env, 'nobody@m1.test', invited.body.id as string),
    ];
    for (const answer of answers) {
      expect(answer.status).toBe(403);
      expect(answer.body).toEqual(answers[0]!.body);
    }
    expect(await users('new@m1.test')).toEqual([]);
    expect((await signUp(env, 'New@m1.test', invited.body.id as string)).status).toBe(200);
    expect((await users('new@m1.test')).length).toBe(1);
  });
});

describe('M1 an account registered by someone else cannot find the invitation (hosted)', () => {
  it('does not list invitations to a signed-in address', async () => {
    const invited = await multi.invite(
      multiOwner,
      'victim@m1m.test',
      'admin',
      multiOwner.businessId,
    );
    // Sign-up is open here; the invitee then clicks the confirmation mail.
    const outsider = await multi.signUpVerifyIn('victim@m1m.test');
    const list = await multi.call('GET', '/api/v1/auth/organization/list-user-invitations', {
      cookie: outsider.cookie,
    });
    expect(list.status).toBe(403);
    expect(JSON.stringify(list.body)).not.toContain(invited.body.id);
  });
});
