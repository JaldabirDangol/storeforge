/**
 * The staff auth suite: the 24 cases of the Phase 0 Better Auth spike
 * (phase0-review/better-auth-poc/test/auth.test.ts), ported to the real api, the real schema and
 * the real database roles (the api connects as app_user). Case numbers match the spike. Run in
 * multi mode so two businesses exist; single-store rules are in single-store.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, PASSWORD, nextIp, sessionCookie, type Actor } from '../support/auth.js';

const env = new AuthTestEnv();
let alice: Actor & { businessId: string }; // owner of A
let bob: Actor & { businessId: string }; // owner of B
let dave: Actor; // manager of A
let carol: Actor; // staff of A
let orgA = '';
let orgB = '';

beforeAll(async () => {
  await env.start('multi');
  alice = await env.createOwner('alice@a.test', 'Shop A');
  bob = await env.createOwner('bob@b.test', 'Shop B');
  orgA = alice.businessId;
  orgB = bob.businessId;
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('1. sign-up, verification, sign-in, cookie, sign-out', () => {
  it('SEC-AUTH-02 1a sign-in is refused until the email is verified', async () => {
    const up = await env.call('POST', '/api/v1/auth/sign-up/email', {
      body: { email: 'erin@a.test', password: PASSWORD, name: 'Erin' },
    });
    expect(up.status).toBe(200);
    expect(sessionCookie(up.setCookies)).toBeUndefined();
    const early = await env.call('POST', '/api/v1/auth/sign-in/email', {
      body: { email: 'erin@a.test', password: PASSWORD },
    });
    expect(early.status).toBe(403);
    expect(early.body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('1b the verification link works, then sign-in sets a __Host- cookie with the right attributes', async () => {
    const mail = env.mailer.last('verify-email', 'erin@a.test')!;
    expect(mail.url.startsWith(`${env.config.adminOrigin}/api/v1/auth/verify-email?token=`)).toBe(
      true,
    );
    const v = await env.follow(mail.url);
    expect([200, 302]).toContain(v.status);
    const r = await env.call('POST', '/api/v1/auth/sign-in/email', {
      body: { email: 'erin@a.test', password: PASSWORD },
    });
    expect(r.status).toBe(200);
    const raw = r.setCookies.find((s) => s.startsWith('__Host-staff_session='))!;
    expect(raw).toBeDefined();
    expect(raw).toMatch(/;\s*HttpOnly/i);
    expect(raw).toMatch(/;\s*Secure/i);
    expect(raw).toMatch(/;\s*SameSite=Lax/i);
    expect(raw).toMatch(/;\s*Path=\/(;|$)/);
    expect(raw).not.toMatch(/Domain=/i);
    expect(raw).toMatch(/Max-Age=604800/);
    // Every cookie Better Auth sets carries the __Host- prefix.
    for (const c of r.setCookies) expect(c.startsWith('__Host-')).toBe(true);
    const me = await env.call('GET', '/api/v1/admin/me', { cookie: sessionCookie(r.setCookies) });
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      user: { email: 'erin@a.test', emailVerified: true },
      business: null,
      role: null,
      permissions: [],
    });
  });

  it('1c the password is stored as Argon2id at the OWASP floor', async () => {
    const rows = await env.sql<{ password: string }>(
      `select a.password from app.account a join app."user" u on u.id = a.user_id where u.email = $1`,
      ['erin@a.test'],
    );
    expect(rows[0]!.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('1d sign-out revokes the session server-side: the old cookie and the old bearer stop working', async () => {
    const s = await env.signIn('erin@a.test');
    const out = await env.call('POST', '/api/v1/auth/sign-out', { cookie: s.cookie, body: {} });
    expect(out.status).toBe(200);
    expect((await env.call('GET', '/api/v1/admin/me', { cookie: s.cookie })).status).toBe(401);
    expect(
      (await env.call('GET', '/api/v1/admin/me', { bearer: s.token, origin: null })).status,
    ).toBe(401);
  });

  it('1e an unauthenticated request to a protected route is a 401 problem', async () => {
    const r = await env.call('GET', '/api/v1/admin/me');
    expect(r.status).toBe(401);
    expect(r.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(r.body.code).toBe('UNAUTHENTICATED');
    const forged = await env.call('GET', '/api/v1/admin/me', {
      cookie: '__Host-staff_session=forged.value',
    });
    expect(forged.status).toBe(401);
  });
});

describe('2. businesses and membership', () => {
  it('2a businesses come from the first-owner setup only: organization/create over HTTP is refused', async () => {
    expect(orgA).not.toBe(orgB);
    const settings = await env.sql<{ tenant_id: string; store_name: string }>(
      'select tenant_id, store_name from app.tenant_settings order by store_name',
    );
    expect(settings).toEqual([
      { tenant_id: orgA, store_name: 'Shop A' },
      { tenant_id: orgB, store_name: 'Shop B' },
    ]);
    const r = await env.call('POST', '/api/v1/auth/organization/create', {
      cookie: alice.cookie,
      body: { name: 'Shop C', slug: 'shop-c' },
    });
    expect(r.status).toBe(403);
    expect(await env.sql('select 1 from app.organization where slug = $1', ['shop-c'])).toEqual([]);
  });

  it("SEC-TEN-01 2b set-active works for your own business, is refused for someone else's, and the refusal clears the active one", async () => {
    const me = await env.call('GET', '/api/v1/admin/me', { cookie: alice.cookie });
    expect(me.body.business).toMatchObject({ id: orgA, name: 'Shop A' });
    expect(me.body.role).toBe('owner');
    const bad = await env.call('POST', '/api/v1/auth/organization/set-active', {
      cookie: alice.cookie,
      body: { organizationId: orgB },
    });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(bad.status).toBeLessThan(500);
    // Better Auth drops the active business on a refused switch (Phase 0 finding 4).
    const after = await env.call('GET', '/api/v1/admin/me', { cookie: alice.cookie });
    expect(after.body.business).toBeNull();
    const back = await env.call('POST', '/api/v1/auth/organization/set-active', {
      cookie: alice.cookie,
      body: { organizationId: orgA },
    });
    expect(back.status).toBe(200);
  });

  it("2c another business's id is a 404, not a 403", async () => {
    const own = await env.call('GET', `/api/v1/admin/__test/settings/${orgA}`, {
      cookie: alice.cookie,
    });
    expect(own.status).toBe(200);
    expect(own.body).toEqual({ storeName: 'Shop A' });
    const other = await env.call('GET', `/api/v1/admin/__test/settings/${orgB}`, {
      cookie: alice.cookie,
    });
    const random = await env.call(
      'GET',
      '/api/v1/admin/__test/settings/0193f9a0-0000-7000-8000-000000000000',
      { cookie: alice.cookie },
    );
    expect(other.status).toBe(404);
    expect(random.status).toBe(404);
    const strip = ({ requestId: _r, ...rest }: Record<string, unknown>) => rest;
    expect(strip(other.body)).toEqual(strip(random.body));
  });
});

describe('3 and 4. invitations and permissions', () => {
  it('4a invite as manager, accept, role applied; the link points at the dashboard', async () => {
    const inv = await env.invite(alice, 'dave@a.test', 'manager', orgA);
    expect(inv.status).toBe(200);
    const mail = env.mailer.last('invitation', 'dave@a.test')!;
    expect(mail.url).toBe(`${env.config.adminOrigin}/admin/accept-invitation/${inv.body.id}`);
    expect(mail.businessName).toBe('Shop A');
    dave = await env.signUpVerifyIn('dave@a.test');
    const acc = await env.call('POST', '/api/v1/auth/organization/accept-invitation', {
      cookie: dave.cookie,
      body: { invitationId: inv.body.id },
    });
    expect(acc.status).toBe(200);
    const rows = await env.sql<{ role: string }>(
      'select role from app.member where user_id = $1 and organization_id = $2',
      [dave.userId, orgA],
    );
    expect(rows).toEqual([{ role: 'manager' }]);
    const audit = await env.sql<{ action: string }>(
      `select action from app.audit_log where tenant_id = $1 and action like 'staff.invitation_%' order by created_at`,
      [orgA],
    );
    expect(audit.map((a) => a.action)).toEqual([
      'staff.invitation_created',
      'staff.invitation_accepted',
    ]);
  });

  it('SEC-PRIV-04 4b a cancelled invitation cannot be accepted', async () => {
    const inv = await env.invite(alice, 'frank@a.test', 'staff', orgA);
    const c = await env.call('POST', '/api/v1/auth/organization/cancel-invitation', {
      cookie: alice.cookie,
      body: { invitationId: inv.body.id },
    });
    expect(c.status).toBe(200);
    const frank = await env.signUpVerifyIn('frank@a.test');
    const acc = await env.call('POST', '/api/v1/auth/organization/accept-invitation', {
      cookie: frank.cookie,
      body: { invitationId: inv.body.id },
    });
    expect(acc.status).toBeGreaterThanOrEqual(400);
    expect(await env.sql('select 1 from app.member where user_id = $1', [frank.userId])).toEqual(
      [],
    );
  });

  it('SEC-PRIV-04 4c an expired invitation (48 hours) cannot be accepted', async () => {
    const inv = await env.invite(alice, 'gina@a.test', 'staff', orgA);
    const [row] = await env.sql<{ hours: number }>(
      `select round(extract(epoch from expires_at - created_at) / 3600)::int as hours from app.invitation where id = $1`,
      [inv.body.id],
    );
    expect(row!.hours).toBe(48);
    await env.sql(
      `update app.invitation set expires_at = now() - interval '1 hour' where id = $1`,
      [inv.body.id],
    );
    const gina = await env.signUpVerifyIn('gina@a.test');
    const acc = await env.call('POST', '/api/v1/auth/organization/accept-invitation', {
      cookie: gina.cookie,
      body: { invitationId: inv.body.id },
    });
    expect(acc.status).toBeGreaterThanOrEqual(400);
  });

  it('SEC-PRIV-04 4d an invitation cannot be accepted by a different signed-in user', async () => {
    const inv = await env.invite(alice, 'hari@a.test', 'admin', orgA);
    const acc = await env.call('POST', '/api/v1/auth/organization/accept-invitation', {
      cookie: bob.cookie,
      body: { invitationId: inv.body.id },
    });
    expect(acc.status).toBeGreaterThanOrEqual(400);
    expect(
      await env.sql('select 1 from app.member where user_id = $1 and organization_id = $2', [
        bob.userId,
        orgA,
      ]),
    ).toEqual([]);
  });

  it('SEC-PRIV-04 an invitation cannot be accepted twice', async () => {
    const inv = await env.invite(alice, 'ivan@a.test', 'staff', orgA);
    const ivan = await env.signUpVerifyIn('ivan@a.test', inv.body.id);
    const accept = () =>
      env.call('POST', '/api/v1/auth/organization/accept-invitation', {
        cookie: ivan.cookie,
        body: { invitationId: inv.body.id },
      });
    expect((await accept()).status).toBe(200);
    expect((await accept()).status).toBeGreaterThanOrEqual(400);
    expect(
      await env.sql('select 1 from app.member where user_id = $1', [ivan.userId]),
    ).toHaveLength(1);
  });

  it('4e a staff member cannot invite', async () => {
    carol = await env.join(alice, 'carol@a.test', 'staff', orgA);
    const inv = await env.invite(carol, 'x@a.test', 'staff', orgA);
    expect(inv.status).toBe(403);
    expect(await env.sql('select 1 from app.invitation where email = $1', ['x@a.test'])).toEqual(
      [],
    );
  });

  it('4f a manager cannot invite an owner or an admin, but can invite staff (rank rule)', async () => {
    await env.call('POST', '/api/v1/auth/organization/set-active', {
      cookie: dave.cookie,
      body: { organizationId: orgA },
    });
    const owner = await env.invite(dave, 'y@a.test', 'owner', orgA);
    expect(owner.status).toBe(403);
    const adm = await env.invite(dave, 'z@a.test', 'admin', orgA);
    expect(adm.status).toBe(403);
    expect(adm.body.code).toBe('ROLE_ABOVE_ACTOR');
    const peer = await env.invite(dave, 'w@a.test', 'staff', orgA);
    expect(peer.status).toBe(200);
    expect(
      await env.sql('select email from app.invitation where email in ($1, $2)', [
        'y@a.test',
        'z@a.test',
      ]),
    ).toEqual([]);
    const refused = await env.sql<{ data: { reason: string; requestedRole: string } }>(
      `select data from app.audit_log where tenant_id = $1 and action = 'staff.privilege_refused' and actor_user_id = $2`,
      [orgA, dave.userId],
    );
    // Better Auth itself refuses the owner invitation before our hook runs; ours audits the admin one.
    expect(refused.map((r) => r.data.requestedRole)).toEqual(['admin']);
  });

  it('3a RequirePermission: staff denied a refund, manager and owner allowed, staff can read orders', async () => {
    const staffRefund = await env.call('POST', '/api/v1/admin/__test/orders/42/refund', {
      cookie: carol.cookie,
      body: {},
    });
    expect(staffRefund.status).toBe(403);
    expect(staffRefund.body.code).toBe('PERMISSION_DENIED');
    expect(
      (await env.call('GET', '/api/v1/admin/__test/orders', { cookie: carol.cookie })).status,
    ).toBe(200);
    expect(
      (
        await env.call('POST', '/api/v1/admin/__test/orders/42/refund', {
          cookie: dave.cookie,
          body: {},
        })
      ).status,
    ).toBe(201);
    const o = await env.call('POST', '/api/v1/admin/__test/orders/42/refund', {
      cookie: alice.cookie,
      body: {},
    });
    expect(o.status).toBe(201);
    expect(o.body.orgId).toBe(orgA);
  });

  it('3b permission checks follow the active business: bob gets a refund scoped to B, never A', async () => {
    const r = await env.call('POST', '/api/v1/admin/__test/orders/42/refund', {
      cookie: bob.cookie,
      body: {},
    });
    expect(r.status).toBe(201);
    expect(r.body.orgId).toBe(orgB);
  });

  it('3c a removed member loses access on the next request (403, not 500)', async () => {
    const rm = await env.call('POST', '/api/v1/auth/organization/remove-member', {
      cookie: alice.cookie,
      body: { memberIdOrEmail: 'carol@a.test', organizationId: orgA },
    });
    expect(rm.status).toBe(200);
    const settings = await env.call('GET', `/api/v1/admin/__test/settings/${orgA}`, {
      cookie: carol.cookie,
    });
    expect(settings.status).toBe(403);
    const orders = await env.call('GET', '/api/v1/admin/__test/orders', { cookie: carol.cookie });
    expect(orders.status).toBe(403);
    expect(orders.body.code).toBe('NOT_A_MEMBER');
    const me = await env.call('GET', '/api/v1/admin/me', { cookie: carol.cookie });
    expect(me.body).toMatchObject({ business: null, role: null, permissions: [] });
  });
});

describe('5. access without cookies, and CSRF', () => {
  it('5a the bearer token from sign-in works with no cookie', async () => {
    const r = await env.call('GET', '/api/v1/admin/me', { bearer: alice.token, origin: null });
    expect(r.status).toBe(200);
    expect(r.body.user.email).toBe('alice@a.test');
    const unsigned = alice.token.split('.')[0]!;
    expect(
      (await env.call('GET', '/api/v1/admin/me', { bearer: unsigned, origin: null })).status,
    ).toBe(401);
  });

  it('5b business API keys are not part of the MVP: the endpoints do not exist and a key-shaped bearer is no session', async () => {
    // The spike minted sk_org_ keys here; @better-auth/api-key moves to Phase 4 with
    // integrations (docs/product/features.md). Until then nothing can mint or accept one.
    const k = await env.call('POST', '/api/v1/auth/api-key/create', {
      cookie: alice.cookie,
      body: { configId: 'org', organizationId: orgA, name: 'pos' },
    });
    expect(k.status).toBe(404);
    const r = await env.call('GET', '/api/v1/admin/me', {
      bearer: 'sk_org_abcdefghijklmnopqrstuvwxyz',
      origin: null,
    });
    expect(r.status).toBe(401);
  });

  it('5c a manager or a non-member cannot act on the business through auth routes', async () => {
    // Spike: a manager and a non-member could not mint a key. Same rule for team management.
    const [owner] = await env.sql<{ id: string }>(
      'select id from app.member where user_id = $1 and organization_id = $2',
      [alice.userId, orgA],
    );
    const asManager = await env.call('POST', '/api/v1/auth/organization/update-member-role', {
      cookie: dave.cookie,
      body: { memberId: owner!.id, role: 'staff', organizationId: orgA },
    });
    expect(asManager.status).toBe(403);
    expect(await env.sql('select role from app.member where id = $1', [owner!.id])).toEqual([
      { role: 'owner' },
    ]);
    const asStranger = await env.invite(bob, 'q@a.test', 'staff', orgA);
    expect(asStranger.status).toBeGreaterThanOrEqual(400);
    expect(await env.sql('select 1 from app.invitation where email = $1', ['q@a.test'])).toEqual(
      [],
    );
  });

  it('5d CSRF: Better Auth refuses a cookie-bearing auth POST from an untrusted Origin', async () => {
    const r = await env.call('POST', '/api/v1/auth/organization/update', {
      cookie: alice.cookie,
      origin: 'https://evil.test',
      body: { data: { name: 'Evil' }, organizationId: orgA },
    });
    expect(r.status).toBe(403);
    const so = await env.call('POST', '/api/v1/auth/sign-out', {
      cookie: alice.cookie,
      origin: 'https://evil.test',
      body: {},
    });
    expect(so.status).toBe(403);
    expect((await env.call('GET', '/api/v1/admin/me', { cookie: alice.cookie })).status).toBe(200);
  });

  it('5e CSRF on our own routes: the Origin guard refuses another origin, no Origin, and same-site', async () => {
    const path = '/api/v1/admin/__test/orders/42/refund';
    const evil = await env.call('POST', path, {
      cookie: alice.cookie,
      origin: 'https://evil.test',
      body: {},
    });
    expect(evil.status).toBe(403);
    expect(evil.body.code).toBe('ORIGIN_NOT_ALLOWED');
    const none = await env.call('POST', path, { cookie: alice.cookie, origin: null, body: {} });
    expect(none.status).toBe(403);
    const sameSite = await env.call('POST', path, {
      cookie: alice.cookie,
      headers: { 'Sec-Fetch-Site': 'same-site' },
      body: {},
    });
    expect(sameSite.status).toBe(403);
    const bearer = await env.call('POST', path, { bearer: alice.token, origin: null, body: {} });
    expect(bearer.status).toBe(201);
  });

  it('5f an auth POST with a cookie and no Origin header is refused', async () => {
    const r = await env.call('POST', '/api/v1/auth/organization/update', {
      cookie: alice.cookie,
      origin: null,
      body: { data: { name: 'No origin' }, organizationId: orgA },
    });
    expect(r.status).toBe(403);
    expect(await env.sql('select name from app.organization where id = $1', [orgA])).toEqual([
      { name: 'Shop A' },
    ]);
  });

  it('5g the auth handler answers only on the dashboard host, so no staff cookie is set elsewhere', async () => {
    const r = await env.call('POST', '/api/v1/auth/sign-in/email', {
      host: env.config.storeHost,
      body: { email: 'alice@a.test', password: PASSWORD },
      ip: nextIp(),
    });
    expect(r.status).toBe(404);
    expect(r.setCookies).toEqual([]);
  });

  it('5h the web server reaches the auth handler on the internal address with X-Forwarded-Host', async () => {
    const ok = await env.call('POST', '/api/v1/auth/sign-in/email', {
      host: 'api:3000',
      headers: { 'X-Forwarded-Host': env.config.adminHost },
      body: { email: 'alice@a.test', password: PASSWORD },
      ip: nextIp(),
    });
    expect(ok.status).toBe(200);
    expect(sessionCookie(ok.setCookies)).toBeDefined();

    const store = await env.call('POST', '/api/v1/auth/sign-in/email', {
      host: 'api:3000',
      headers: { 'X-Forwarded-Host': env.config.storeHost },
      body: { email: 'alice@a.test', password: PASSWORD },
      ip: nextIp(),
    });
    expect(store.status).toBe(404);
    expect(store.setCookies).toEqual([]);
  });
});

describe('6. the business a new session opens in', () => {
  it('6a signing in opens the session in your business when you belong to only one', async () => {
    // No set-active call: the dashboard makes none, so the session must start in the business.
    const fresh = await env.signIn('alice@a.test');
    const me = await env.call('GET', '/api/v1/admin/me', { cookie: fresh.cookie });
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ business: { id: orgA, name: 'Shop A' }, role: 'owner' });
    const orders = await env.call('GET', '/api/v1/admin/__test/orders', { cookie: fresh.cookie });
    expect(orders.status).toBe(200);
  });

  it('6b a member of two businesses gets no business until they choose one', async () => {
    const frank = await env.join(alice, 'frank@a.test', 'staff', orgA);
    const inv = await env.invite(bob, 'frank@a.test', 'staff', orgB);
    expect(inv.status).toBe(200);
    const acc = await env.call('POST', '/api/v1/auth/organization/accept-invitation', {
      cookie: frank.cookie,
      body: { invitationId: inv.body.id },
    });
    expect(acc.status).toBe(200);
    const fresh = await env.signIn('frank@a.test');
    const me = await env.call('GET', '/api/v1/admin/me', { cookie: fresh.cookie });
    expect(me.body).toMatchObject({ business: null, role: null, permissions: [] });
    const pick = await env.call('POST', '/api/v1/auth/organization/set-active', {
      cookie: fresh.cookie,
      body: { organizationId: orgB },
    });
    expect(pick.status).toBe(200);
    const after = await env.call('GET', '/api/v1/admin/me', { cookie: fresh.cookie });
    expect(after.body).toMatchObject({ business: { id: orgB }, role: 'staff' });
  });
});
