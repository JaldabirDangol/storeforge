// Throwaway Phase 0 spike. Real HTTP calls against a NestJS app on a random port, real PostgreSQL 16.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { getMigrations } from "better-auth/db/migration";
import { auth, outbox, pool, ADMIN_ORIGIN } from "../src/auth.js";
import { start } from "../src/app.js";

let base = "";
let app: any;
type Opts = { body?: unknown; cookie?: string; bearer?: string; apiKey?: string; origin?: string | null };

async function call(method: string, path: string, o: Opts = {}) {
  const headers: Record<string, string> = {};
  if (o.body !== undefined) headers["content-type"] = "application/json";
  if (o.cookie) headers.cookie = o.cookie;
  if (o.bearer) headers.authorization = `Bearer ${o.bearer}`;
  if (o.apiKey) headers["x-api-key"] = o.apiKey;
  const origin = o.origin === undefined ? ADMIN_ORIGIN : o.origin;
  if (origin) headers.origin = origin;
  const res = await fetch(base + path, {
    method, headers, redirect: "manual",
    body: o.body === undefined ? undefined : JSON.stringify(o.body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, setCookies: res.headers.getSetCookie(), headers: res.headers };
}
const sessionCookie = (setCookies: string[]) => {
  const c = setCookies.find((s) => s.startsWith("__Host-staff_session="));
  return c ? c.split(";")[0] : undefined;
};
const lastMail = (kind: string, to: string) => [...outbox].reverse().find((m) => m.kind === kind && m.to === to);

async function signUpVerifyIn(email: string) {
  const up = await call("POST", "/api/auth/sign-up/email", { body: { email, password: "correct horse battery 9", name: email } });
  assert.equal(up.status, 200, JSON.stringify(up.json));
  const mail = lastMail("verify", email)!;
  const u = new URL(mail.url!);
  const v = await call("GET", u.pathname + u.search);
  assert.ok([200, 302].includes(v.status), `verify ${v.status}`);
  const signIn = await call("POST", "/api/auth/sign-in/email", { body: { email, password: "correct horse battery 9" } });
  assert.equal(signIn.status, 200, JSON.stringify(signIn.json));
  return { cookie: sessionCookie(signIn.setCookies)!, token: signIn.headers.get("set-auth-token")!, userId: signIn.json.user.id, signIn };
}

const ctx: Record<string, any> = {};

before(async () => {
  await pool.query("drop schema public cascade; create schema public;");
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
  ({ app, url: base } = await start());
});
after(async () => { await app.close(); await pool.end(); });

// 1. Sign-up, verification, sign-in, cookie, sign-out
test("1a sign-in is refused until the email is verified", async () => {
  const up = await call("POST", "/api/auth/sign-up/email", { body: { email: "owner@a.test", password: "correct horse battery 9", name: "Owner" } });
  assert.equal(up.status, 200);
  assert.equal(sessionCookie(up.setCookies), undefined, "no session before verification");
  const early = await call("POST", "/api/auth/sign-in/email", { body: { email: "owner@a.test", password: "correct horse battery 9" } });
  assert.equal(early.status, 403);
  assert.equal(early.json.code, "EMAIL_NOT_VERIFIED");
});
test("1b verification link works, then sign-in sets a __Host- cookie with the right attributes", async () => {
  const mail = lastMail("verify", "owner@a.test")!;
  const u = new URL(mail.url!);
  const v = await call("GET", u.pathname + u.search);
  assert.ok([200, 302].includes(v.status));
  const r = await call("POST", "/api/auth/sign-in/email", { body: { email: "owner@a.test", password: "correct horse battery 9" } });
  assert.equal(r.status, 200);
  const raw = r.setCookies.find((s) => s.startsWith("__Host-staff_session="))!;
  ctx.cookieHeader = raw;
  assert.ok(raw, "cookie named __Host-staff_session");
  assert.match(raw, /;\s*HttpOnly/i);
  assert.match(raw, /;\s*Secure/i);
  assert.match(raw, /;\s*SameSite=Lax/i);
  assert.match(raw, /;\s*Path=\/(;|$)/);
  assert.doesNotMatch(raw, /Domain=/i, "__Host- cookies must not carry Domain");
  ctx.owner = { cookie: sessionCookie(r.setCookies)!, token: r.headers.get("set-auth-token")!, userId: r.json.user.id };
  const me = await call("GET", "/api/v1/me", { cookie: ctx.owner.cookie });
  assert.equal(me.status, 200);
  assert.equal(me.json.email, "owner@a.test");
});
test("1c password is stored as Argon2id", async () => {
  const { rows } = await pool.query(`select password from account where "userId" = $1`, [ctx.owner.userId]);
  assert.match(rows[0].password, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
});
test("1d sign-out revokes the session server-side (old cookie and old bearer stop working)", async () => {
  const s = await call("POST", "/api/auth/sign-in/email", { body: { email: "owner@a.test", password: "correct horse battery 9" } });
  const cookie = sessionCookie(s.setCookies)!;
  const out = await call("POST", "/api/auth/sign-out", { cookie, body: {} });
  assert.equal(out.status, 200);
  assert.equal((await call("GET", "/api/v1/me", { cookie })).status, 401);
  assert.equal((await call("GET", "/api/v1/me", { bearer: s.headers.get("set-auth-token")! })).status, 401);
});
test("1e unauthenticated request to a protected route is 401 (global guard)", async () => {
  assert.equal((await call("GET", "/api/v1/me")).status, 401);
});

// 2. Organizations and membership
test("2a owner creates org A; bob creates org B", async () => {
  const a = await call("POST", "/api/auth/organization/create", { cookie: ctx.owner.cookie, body: { name: "Shop A", slug: "shop-a" } });
  assert.equal(a.status, 200, JSON.stringify(a.json));
  ctx.orgA = a.json.id;
  ctx.bob = await signUpVerifyIn("bob@b.test");
  const b = await call("POST", "/api/auth/organization/create", { cookie: ctx.bob.cookie, body: { name: "Shop B", slug: "shop-b" } });
  assert.equal(b.status, 200);
  ctx.orgB = b.json.id;
});
test("2b set-active works for own org, is refused for someone else's, and the refusal clears the active org", async () => {
  const ok = await call("POST", "/api/auth/organization/set-active", { cookie: ctx.owner.cookie, body: { organizationId: ctx.orgA } });
  assert.equal(ok.status, 200);
  const me = await call("GET", "/api/v1/me", { cookie: ctx.owner.cookie });
  assert.equal(me.json.activeOrganizationId, ctx.orgA);
  const bad = await call("POST", "/api/auth/organization/set-active", { cookie: ctx.owner.cookie, body: { organizationId: ctx.orgB } });
  assert.ok(bad.status >= 400, `got ${bad.status}`);
  ctx.setActiveForeign = bad.status;
  // Better Auth clears the active org when set-active is refused (crud-org.mjs). Fail-safe, but it
  // means a bad request drops the user out of their current shop until they pick it again.
  const after = await call("GET", "/api/v1/me", { cookie: ctx.owner.cookie });
  assert.equal(after.json.activeOrganizationId, null);
  await call("POST", "/api/auth/organization/set-active", { cookie: ctx.owner.cookie, body: { organizationId: ctx.orgA } });
});
test("2c membership guard: own org 200, other org 404", async () => {
  const own = await call("GET", `/api/v1/orgs/${ctx.orgA}/products`, { cookie: ctx.owner.cookie });
  assert.equal(own.status, 200);
  assert.equal(own.json.role, "owner");
  const other = await call("GET", `/api/v1/orgs/${ctx.orgB}/products`, { cookie: ctx.owner.cookie });
  assert.equal(other.status, 404);
});

// 3 + 4. Invitations and permissions
test("4a invite as manager, accept, role applied", async () => {
  const inv = await call("POST", "/api/auth/organization/invite-member", { cookie: ctx.owner.cookie, body: { email: "dave@a.test", role: "manager", organizationId: ctx.orgA } });
  assert.equal(inv.status, 200, JSON.stringify(inv.json));
  const mail = lastMail("invite", "dave@a.test")!;
  assert.ok(mail.url?.startsWith(ADMIN_ORIGIN + "/accept-invitation/"));
  ctx.dave = await signUpVerifyIn("dave@a.test");
  const acc = await call("POST", "/api/auth/organization/accept-invitation", { cookie: ctx.dave.cookie, body: { invitationId: mail.invitationId } });
  assert.equal(acc.status, 200, JSON.stringify(acc.json));
  const { rows } = await pool.query(`select role from member where "userId"=$1 and "organizationId"=$2`, [ctx.dave.userId, ctx.orgA]);
  assert.equal(rows[0].role, "manager");
});
test("4b a cancelled invitation cannot be accepted", async () => {
  await call("POST", "/api/auth/organization/invite-member", { cookie: ctx.owner.cookie, body: { email: "erin@a.test", role: "staff", organizationId: ctx.orgA } });
  const mail = lastMail("invite", "erin@a.test")!;
  const c = await call("POST", "/api/auth/organization/cancel-invitation", { cookie: ctx.owner.cookie, body: { invitationId: mail.invitationId } });
  assert.equal(c.status, 200);
  const erin = await signUpVerifyIn("erin@a.test");
  const acc = await call("POST", "/api/auth/organization/accept-invitation", { cookie: erin.cookie, body: { invitationId: mail.invitationId } });
  assert.ok(acc.status >= 400, `got ${acc.status}`);
});
test("4c an expired invitation cannot be accepted", async () => {
  await call("POST", "/api/auth/organization/invite-member", { cookie: ctx.owner.cookie, body: { email: "frank@a.test", role: "staff", organizationId: ctx.orgA } });
  const mail = lastMail("invite", "frank@a.test")!;
  await pool.query(`update invitation set "expiresAt" = now() - interval '1 hour' where id = $1`, [mail.invitationId]);
  const frank = await signUpVerifyIn("frank@a.test");
  const acc = await call("POST", "/api/auth/organization/accept-invitation", { cookie: frank.cookie, body: { invitationId: mail.invitationId } });
  assert.ok(acc.status >= 400, `got ${acc.status}`);
});
test("4d an invitation cannot be accepted by a different signed-in user", async () => {
  await call("POST", "/api/auth/organization/invite-member", { cookie: ctx.owner.cookie, body: { email: "gina@a.test", role: "admin", organizationId: ctx.orgA } });
  const mail = lastMail("invite", "gina@a.test")!;
  const acc = await call("POST", "/api/auth/organization/accept-invitation", { cookie: ctx.bob.cookie, body: { invitationId: mail.invitationId } });
  assert.ok(acc.status >= 400, `got ${acc.status}`);
});
test("4e a staff member cannot invite (no invitation:create)", async () => {
  await call("POST", "/api/auth/organization/invite-member", { cookie: ctx.owner.cookie, body: { email: "carol@a.test", role: "staff", organizationId: ctx.orgA } });
  ctx.carol = await signUpVerifyIn("carol@a.test");
  const mail = lastMail("invite", "carol@a.test")!;
  assert.equal((await call("POST", "/api/auth/organization/accept-invitation", { cookie: ctx.carol.cookie, body: { invitationId: mail.invitationId } })).status, 200);
  await call("POST", "/api/auth/organization/set-active", { cookie: ctx.carol.cookie, body: { organizationId: ctx.orgA } });
  const inv = await call("POST", "/api/auth/organization/invite-member", { cookie: ctx.carol.cookie, body: { email: "x@a.test", role: "owner", organizationId: ctx.orgA } });
  assert.equal(inv.status, 403);
});
test("4f a manager cannot invite an owner or an admin, but can invite staff (rank rule)", async () => {
  await call("POST", "/api/auth/organization/set-active", { cookie: ctx.dave.cookie, body: { organizationId: ctx.orgA } });
  const inv = await call("POST", "/api/auth/organization/invite-member", { cookie: ctx.dave.cookie, body: { email: "y@a.test", role: "owner", organizationId: ctx.orgA } });
  ctx.managerInvitesOwner = `${inv.status} ${inv.json?.code}`;
  const adm = await call("POST", "/api/auth/organization/invite-member", { cookie: ctx.dave.cookie, body: { email: "z@a.test", role: "admin", organizationId: ctx.orgA } });
  ctx.managerInvitesAdmin = `${adm.status} ${adm.json?.code ?? ""}`;
  // Before our beforeCreateInvitation hook this returned 200: a manager could invite an admin.
  assert.equal(adm.status, 403, "manager must not invite above their own role");
  const peer = await call("POST", "/api/auth/organization/invite-member", { cookie: ctx.dave.cookie, body: { email: "w@a.test", role: "staff", organizationId: ctx.orgA } });
  assert.equal(peer.status, 200, "manager can still invite staff");
  assert.ok(inv.status >= 400, `manager invited an owner: ${inv.status} ${JSON.stringify(inv.json)}`);
});
test("3a RequirePermission: staff denied refund, manager and owner allowed, staff can read orders", async () => {
  assert.equal((await call("POST", "/api/v1/orders/42/refund", { cookie: ctx.carol.cookie, body: {} })).status, 403);
  assert.equal((await call("GET", "/api/v1/orders", { cookie: ctx.carol.cookie })).status, 200);
  assert.equal((await call("POST", "/api/v1/orders/42/refund", { cookie: ctx.dave.cookie, body: {} })).status, 201);
  const o = await call("POST", "/api/v1/orders/42/refund", { cookie: ctx.owner.cookie, body: {} });
  assert.equal(o.status, 201);
  assert.equal(o.json.orgId, ctx.orgA);
});
test("3b permission checks follow the active org: bob (owner of B) gets a refund scoped to B, never A", async () => {
  await call("POST", "/api/auth/organization/set-active", { cookie: ctx.bob.cookie, body: { organizationId: ctx.orgB } });
  const r = await call("POST", "/api/v1/orders/42/refund", { cookie: ctx.bob.cookie, body: {} });
  assert.equal(r.status, 201);
  assert.equal(r.json.orgId, ctx.orgB, "bob's refund lands in B, never A");
});
test("3c a removed member loses access on the next request", async () => {
  const rm = await call("POST", "/api/auth/organization/remove-member", { cookie: ctx.owner.cookie, body: { memberIdOrEmail: "carol@a.test", organizationId: ctx.orgA } });
  assert.equal(rm.status, 200, JSON.stringify(rm.json));
  assert.equal((await call("GET", `/api/v1/orgs/${ctx.orgA}/products`, { cookie: ctx.carol.cookie })).status, 404);
  const ord = await call("GET", "/api/v1/orders", { cookie: ctx.carol.cookie });
  ctx.removedMemberOrders = ord.status;
  assert.equal(ord.status, 403);
});

// 5. API access without cookies
test("5a bearer token from sign-in works with no cookie", async () => {
  const r = await call("GET", "/api/v1/me", { bearer: ctx.owner.token, origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.email, "owner@a.test");
});
test("5b org-scoped API key: created by owner, works, cannot act as a user, dies on delete", async () => {
  const k = await call("POST", "/api/auth/api-key/create", { cookie: ctx.owner.cookie, body: { configId: "org", organizationId: ctx.orgA, name: "pos" } });
  assert.equal(k.status, 200, JSON.stringify(k.json));
  assert.match(k.json.key, /^sk_org_/);
  ctx.keyId = k.json.id;
  const { rows } = await pool.query(`select key from apikey where id=$1`, [ctx.keyId]);
  assert.notEqual(rows[0].key, k.json.key, "key is stored hashed");
  const ok = await call("GET", "/api/v1/integrations/products", { apiKey: k.json.key, origin: null });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.orgId, ctx.orgA);
  assert.equal((await call("GET", "/api/v1/me", { apiKey: k.json.key, origin: null })).status, 401, "API key is not a user session");
  const v = await auth.api.verifyApiKey({ body: { key: k.json.key, configId: "org", permissions: { products: ["write"] } } });
  assert.equal(v.valid, false, "key scoped to products:read cannot write");
  ctx.permDeniedCode = v.error?.code;
  const del = await call("POST", "/api/auth/api-key/delete", { cookie: ctx.owner.cookie, body: { keyId: ctx.keyId, configId: "org" } });
  assert.equal(del.status, 200, JSON.stringify(del.json));
  assert.equal((await call("GET", "/api/v1/integrations/products", { apiKey: k.json.key, origin: null })).status, 401);
});
test("5c a staff-level member cannot mint an org API key", async () => {
  // dave is a manager: manager has no apiKey permissions
  const k = await call("POST", "/api/auth/api-key/create", { cookie: ctx.dave.cookie, body: { configId: "org", organizationId: ctx.orgA, name: "x" } });
  assert.equal(k.status, 403);
  // bob is not a member of A at all
  const k2 = await call("POST", "/api/auth/api-key/create", { cookie: ctx.bob.cookie, body: { configId: "org", organizationId: ctx.orgA, name: "x" } });
  assert.equal(k2.status, 403);
});
test("5d CSRF: Better Auth refuses a cookie-bearing auth POST from an untrusted Origin", async () => {
  const r = await call("POST", "/api/auth/organization/create", { cookie: ctx.owner.cookie, origin: "https://evil.test", body: { name: "Evil", slug: "evil" } });
  assert.equal(r.status, 403);
  const so = await call("POST", "/api/auth/sign-out", { cookie: ctx.owner.cookie, origin: "https://evil.test", body: {} });
  assert.equal(so.status, 403);
});
test("5e CSRF on our own routes: Better Auth does not cover them; our middleware does", async () => {
  const gap = await call("POST", "/api/v1/unprotected-demo", { cookie: ctx.owner.cookie, origin: "https://evil.test", body: {} });
  ctx.unprotectedDemo = gap.status;
  assert.equal(gap.status, 201, "without our middleware, an evil-origin cookie POST goes through");
  const blocked = await call("POST", "/api/v1/orders/42/refund", { cookie: ctx.owner.cookie, origin: "https://evil.test", body: {} });
  assert.equal(blocked.status, 403);
  const noOrigin = await call("POST", "/api/v1/orders/42/refund", { cookie: ctx.owner.cookie, origin: null, body: {} });
  assert.equal(noOrigin.status, 403, "cookie POST with no Origin is refused too");
});
test("5f auth POST with a cookie and no Origin header (what does Better Auth do?)", async () => {
  const r = await call("POST", "/api/auth/organization/create", { cookie: ctx.owner.cookie, origin: null, body: { name: "NoOrigin", slug: "no-origin" } });
  ctx.authNoOrigin = r.status;
  // Recorded, not asserted: see README.
  assert.ok(true);
});
test("zz summary of observed statuses", () => {
  console.log("OBSERVED", JSON.stringify({
    setActiveForeign: ctx.setActiveForeign, managerInvitesOwner: ctx.managerInvitesOwner, permDeniedCode: ctx.permDeniedCode, managerInvitesAdmin: ctx.managerInvitesAdmin,
    removedMemberOrders: ctx.removedMemberOrders, unprotectedDemo: ctx.unprotectedDemo, authNoOrigin: ctx.authNoOrigin,
    cookie: ctx.cookieHeader?.replace(/=[^;]+/, "=<redacted>"),
  }));
});
