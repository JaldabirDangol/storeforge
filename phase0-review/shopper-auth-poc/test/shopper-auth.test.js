import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, A, B } from './helpers.js';
import { withTenant } from '../src/db.js';

let h;
before(async () => { h = await setup(); });
after(async () => { await h.teardown(); });

const wrong = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const guestOrder = async (store, email) => {
  const cart = await h.call(store, 'POST', '/api/store/cart', { body: { items: [{ sku: 'tea', price_minor: 45000, qty: 1 }] } });
  const cartCookie = h.cookieFrom(cart, '__Host-store_cart');
  const res = await h.call(store, 'POST', '/api/store/checkout', { body: { email }, cookie: cartCookie });
  return { ...res.json, status: res.status, cartCookie };
};

test('same email at two stores is two separate customers', async () => {
  const a = await h.signIn(A, 'same@example.com');
  const b = await h.signIn(B, 'same@example.com');
  assert.equal(a.res.status, 200); assert.equal(b.res.status, 200);
  assert.notEqual(a.res.json.customerId, b.res.json.customerId);
  const rows = await h.admin.query(`SELECT tenant_id FROM shop.customer WHERE lower(email) = 'same@example.com' ORDER BY tenant_id`);
  assert.deepEqual(rows.rows.map((r) => r.tenant_id), [A.id, B.id]);
});

test('email is unique per store regardless of case', async () => {
  const a1 = await h.signIn(A, 'Case@Example.com');
  const a2 = await h.signIn(A, 'case@example.COM');
  assert.equal(a1.res.json.customerId, a2.res.json.customerId);
});

test('one-time code happy path sets a host-only, secure session cookie', async () => {
  const { res, cookie } = await h.signIn(A, 'happy@example.com');
  assert.equal(res.status, 200);
  const sc = [].concat(res.headers['set-cookie'])[0];
  assert.match(sc, /^__Host-store_session=[A-Za-z0-9_-]{43};/);
  for (const attr of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax']) assert.ok(sc.includes(attr), attr);
  assert.ok(!/Domain=/i.test(sc), 'no Domain attribute');
  const me = await h.call(A, 'GET', '/api/store/me', { cookie });
  assert.equal(me.status, 200); assert.equal(me.json.email, 'happy@example.com'); assert.ok(me.json.email_verified_at);
});

test('the code and session token are never stored in plain form', async () => {
  await h.call(A, 'POST', '/api/store/auth/code', { body: { email: 'stored@example.com' } });
  const code = h.lastCode(A, 'stored@example.com');
  const ch = await h.admin.query(`SELECT code_mac FROM shop.login_challenge WHERE email_norm = 'stored@example.com'`);
  assert.ok(!ch.rows[0].code_mac.includes(code)); assert.equal(ch.rows[0].code_mac.length, 64);
  const v = await h.call(A, 'POST', '/api/store/auth/verify', { body: { email: 'stored@example.com', code } });
  const token = h.cookieFrom(v, '__Host-store_session').split('=')[1];
  const s = await h.admin.query(`SELECT count(*)::int n FROM shop.customer_session WHERE token_hash = convert_to($1, 'UTF8')`, [token]);
  assert.equal(s.rows[0].n, 0);
});

test('five wrong codes lock the challenge; the right code then fails', async () => {
  const email = 'brute@example.com';
  await h.call(A, 'POST', '/api/store/auth/code', { body: { email } });
  const code = h.lastCode(A, email);
  for (let i = 0; i < 5; i++) {
    const r = await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code: wrong(code) } });
    assert.equal(r.status, 400);
  }
  const r = await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code } });
  assert.equal(r.status, 400); assert.equal(r.json.error, 'invalid_or_expired_code');
});

test('an expired code is rejected', async () => {
  const email = 'late@example.com';
  await h.call(A, 'POST', '/api/store/auth/code', { body: { email } });
  const code = h.lastCode(A, email);
  h.clock.t += 10 * 60 * 1000 + 1;
  const r = await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code } });
  h.clock.t = Date.now();
  assert.equal(r.status, 400);
});

test('a code works once', async () => {
  const email = 'once@example.com';
  await h.call(A, 'POST', '/api/store/auth/code', { body: { email } });
  const code = h.lastCode(A, email);
  assert.equal((await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code } })).status, 200);
  assert.equal((await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code } })).status, 400);
});

test('a new code replaces the old one', async () => {
  const email = 'replace@example.com';
  await h.call(A, 'POST', '/api/store/auth/code', { body: { email } });
  const first = h.lastCode(A, email);
  await h.call(A, 'POST', '/api/store/auth/code', { body: { email } });
  const second = h.lastCode(A, email);
  if (first !== second) assert.equal((await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code: first } })).status, 400);
  assert.equal((await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code: second } })).status, 200);
});

test('a code from store A does not sign in on store B', async () => {
  const email = 'crosscode@example.com';
  await h.call(A, 'POST', '/api/store/auth/code', { body: { email } });
  const r = await h.call(B, 'POST', '/api/store/auth/verify', { body: { email, code: h.lastCode(A, email) } });
  assert.equal(r.status, 400);
});

test('asking for a code gives the same answer for known and unknown emails', async () => {
  await h.signIn(A, 'known@example.com');
  const known = await h.call(A, 'POST', '/api/store/auth/code', { body: { email: 'known@example.com' } });
  const unknown = await h.call(A, 'POST', '/api/store/auth/code', { body: { email: 'nobody-here@example.com' } });
  assert.equal(known.status, unknown.status);
  assert.equal(known.raw, unknown.raw);
  const strip = (hd) => Object.keys(hd).filter((k) => !['date', 'content-length'].includes(k)).sort().map((k) => `${k}:${hd[k]}`);
  assert.deepEqual(strip(known.headers), strip(unknown.headers));
  // Wrong-code answers are identical too.
  const k2 = await h.call(A, 'POST', '/api/store/auth/verify', { body: { email: 'known@example.com', code: '000000' } });
  const u2 = await h.call(A, 'POST', '/api/store/auth/verify', { body: { email: 'nobody-here@example.com', code: '000000' } });
  assert.equal(k2.status, u2.status); assert.equal(k2.raw, u2.raw);
});

test('timing of the code request does not reveal whether an account exists', async () => {
  const sample = async (email) => {
    const ts = [];
    for (let i = 0; i < 3; i++) {
      h.app.limiter.hits.clear();
      const t0 = performance.now();
      await h.call(A, 'POST', '/api/store/auth/code', { body: { email } });
      ts.push(performance.now() - t0);
    }
    return ts.sort((x, y) => x - y)[1];
  };
  const known = await sample('known@example.com');
  const unknown = await sample('nobody-here@example.com');
  console.log(`median ms known=${known.toFixed(2)} unknown=${unknown.toFixed(2)}`);
  assert.ok(Math.abs(known - unknown) < 15, 'both paths do the same database work');
});

test('the per-email limit holds the mail back but the answer does not change', async () => {
  h.app.limiter.hits.clear();
  const email = 'flood@example.com';
  const before = h.app.outbox.filter((m) => m.to === email).length;
  const answers = [];
  for (let i = 0; i < 5; i++) answers.push((await h.call(A, 'POST', '/api/store/auth/code', { body: { email } })).raw);
  assert.equal(new Set(answers).size, 1);
  assert.equal(h.app.outbox.filter((m) => m.to === email).length - before, 3);
});

test('the per-IP limit returns 429 after 10 code requests', async () => {
  h.app.limiter.hits.clear();
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await h.call(A, 'POST', '/api/store/auth/code', { body: { email: `ip${i}@example.com` }, ip: '203.0.113.9' })).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(202)); assert.equal(statuses[10], 429);
});

test('a session token from store A is rejected on store B, by cookie and by bearer', async () => {
  const { cookie } = await h.signIn(A, 'roam@example.com');
  assert.equal((await h.call(A, 'GET', '/api/store/me', { cookie })).status, 200);
  assert.equal((await h.call(B, 'GET', '/api/store/me', { cookie })).status, 401);
  const token = cookie.split('=')[1];
  assert.equal((await h.call(B, 'GET', '/api/store/me', { headers: { authorization: `Bearer ${token}` } })).status, 401);
  assert.equal((await h.call(A, 'GET', '/api/store/me', { headers: { authorization: `Bearer ${token}` } })).status, 200);
});

test('a native app gets a bearer token instead of a cookie', async () => {
  const email = 'native@example.com';
  await h.call(A, 'POST', '/api/store/auth/code', { body: { email } });
  const r = await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code: h.lastCode(A, email) }, headers: { 'x-client': 'native' } });
  assert.equal(r.headers['set-cookie'], undefined);
  assert.equal((await h.call(A, 'GET', '/api/store/me', { headers: { authorization: `Bearer ${r.json.token}` } })).status, 200);
});

test('signing in rotates the session: a planted session cookie is revoked', async () => {
  const planted = await h.signIn(A, 'attacker@example.com');
  const victim = await h.signIn(A, 'victim@example.com', { cookie: planted.cookie });
  assert.notEqual(victim.cookie, planted.cookie);
  assert.equal((await h.call(A, 'GET', '/api/store/me', { cookie: planted.cookie })).status, 401);
  assert.equal((await h.call(A, 'GET', '/api/store/me', { cookie: victim.cookie })).json.email, 'victim@example.com');
});

test('idle and absolute session expiry', async () => {
  const { cookie } = await h.signIn(A, 'idle@example.com');
  h.clock.t += 7 * 24 * 3600 * 1000 + 1000;
  assert.equal((await h.call(A, 'GET', '/api/store/me', { cookie })).status, 401);
  h.clock.t = Date.now();
  const s2 = await h.signIn(A, 'abs@example.com');
  for (let d = 0; d < 5; d++) { h.clock.t += 6 * 24 * 3600 * 1000; await h.call(A, 'GET', '/api/store/me', { cookie: s2.cookie }); }
  h.clock.t += 1 * 24 * 3600 * 1000;  // 31 days after sign-in, never idle for 7
  assert.equal((await h.call(A, 'GET', '/api/store/me', { cookie: s2.cookie })).status, 401);
  h.clock.t = Date.now();
});

test('logout revokes the session on the server, not only the cookie', async () => {
  const { cookie } = await h.signIn(A, 'bye@example.com');
  const out = await h.call(A, 'POST', '/api/store/auth/logout', { cookie });
  assert.equal(out.status, 204); assert.match([].concat(out.headers['set-cookie'])[0], /Max-Age=0/);
  assert.equal((await h.call(A, 'GET', '/api/store/me', { cookie })).status, 401);
});

test('guest checkout creates an order with no customer; the status link works only with its token', async () => {
  const o = await guestOrder(A, 'guest@example.com');
  assert.equal(o.status, 201);
  const row = await h.admin.query('SELECT customer_id, email, total_minor FROM shop.orders WHERE id = $1', [o.orderId]);
  assert.equal(row.rows[0].customer_id, null); assert.equal(row.rows[0].email, 'guest@example.com');
  assert.equal((await h.call(A, 'GET', `/api/store/order-status?order=${o.orderId}&t=${o.statusToken}`)).status, 200);
  assert.equal((await h.call(A, 'GET', `/api/store/order-status?order=${o.orderId}&t=wrong`)).status, 404);
  assert.equal((await h.call(B, 'GET', `/api/store/order-status?order=${o.orderId}&t=${o.statusToken}`)).status, 404);
  h.clock.t += 31 * 24 * 3600 * 1000;
  assert.equal((await h.call(A, 'GET', `/api/store/order-status?order=${o.orderId}&t=${o.statusToken}`)).status, 404);
  h.clock.t = Date.now();
});

test('a cart cookie from store A is useless on store B', async () => {
  const o = await guestOrder(A, 'cartroam@example.com');
  const r = await h.call(B, 'POST', '/api/store/checkout', { body: { email: 'cartroam@example.com' }, cookie: o.cartCookie });
  assert.equal(r.status, 400);
});

test('claiming: only after verification, only same store and same email', async () => {
  const email = 'claim@example.com';
  const mine1 = await guestOrder(A, email);
  const mine2 = await guestOrder(A, 'CLAIM@example.com');
  const otherEmail = await guestOrder(A, 'someone-else@example.com');
  const otherStore = await guestOrder(B, email);
  // Code requested and a wrong code tried: nothing is claimed.
  await h.call(A, 'POST', '/api/store/auth/code', { body: { email } });
  await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code: wrong(h.lastCode(A, email)) } });
  let n = await h.admin.query('SELECT count(*)::int n FROM shop.orders WHERE customer_id IS NOT NULL AND id = ANY($1)', [[mine1.orderId, mine2.orderId]]);
  assert.equal(n.rows[0].n, 0);
  const r = await h.call(A, 'POST', '/api/store/auth/verify', { body: { email, code: h.lastCode(A, email) } });
  assert.equal(r.status, 200);
  assert.deepEqual([...r.json.claimedOrders].sort(), [mine1.orderId, mine2.orderId].sort());
  const cookie = h.cookieFrom(r, '__Host-store_session');
  const list = await h.call(A, 'GET', '/api/store/orders', { cookie });
  assert.deepEqual(list.json.map((o) => o.id).sort(), [mine1.orderId, mine2.orderId].sort());
  const others = await h.admin.query('SELECT customer_id FROM shop.orders WHERE id = ANY($1)', [[otherEmail.orderId, otherStore.orderId]]);
  assert.ok(others.rows.every((x) => x.customer_id === null));
});

test('a signed-in checkout is tied to the account email, not the email in the form', async () => {
  const { cookie } = await h.signIn(A, 'owner@example.com');
  const cart = await h.call(A, 'POST', '/api/store/cart', { body: { items: [{ sku: 'x', price_minor: 100, qty: 2 }] } });
  const both = `${cookie}; ${h.cookieFrom(cart, '__Host-store_cart')}`;
  const o = await h.call(A, 'POST', '/api/store/checkout', { body: { email: 'spoof@example.com' }, cookie: both });
  const row = await h.admin.query('SELECT email, customer_id FROM shop.orders WHERE id = $1', [o.json.orderId]);
  assert.equal(row.rows[0].email, 'owner@example.com'); assert.ok(row.rows[0].customer_id);
});

test('RLS: cross-store reads return zero rows; no tenant set returns zero rows and blocks writes', async () => {
  await h.signIn(A, 'rls@example.com');
  const aRow = (await h.admin.query(`SELECT id FROM shop.customer WHERE tenant_id = $1 AND email = 'rls@example.com'`, [A.id])).rows[0];
  const inB = await withTenant(h.pool, B.id, (db) => db.query('SELECT * FROM shop.customer WHERE id = $1', [aRow.id]));
  assert.equal(inB.rowCount, 0);
  for (const t of ['customer', 'customer_session', 'orders', 'cart', 'login_challenge']) {
    const bOnly = await withTenant(h.pool, B.id, (db) => db.query(`SELECT count(*)::int n FROM shop.${t} WHERE tenant_id = $1`, [A.id]));
    assert.equal(bOnly.rows[0].n, 0, `${t} leaks across stores`);
  }
  const c = await h.pool.connect();
  try {
    const none = await c.query('SELECT count(*)::int n FROM shop.customer');
    assert.equal(none.rows[0].n, 0, 'no tenant context means no rows');
    await assert.rejects(c.query(`INSERT INTO shop.customer (tenant_id, email) VALUES ($1, 'x@example.com')`, [A.id]), /row-level security/);
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [B.id]);
    await assert.rejects(c.query(`INSERT INTO shop.customer (tenant_id, email) VALUES ($1, 'x@example.com')`, [A.id]), /row-level security/);
    await c.query('ROLLBACK');
    const after = await c.query(`SELECT coalesce(current_setting('app.tenant_id', true), '') v`);
    assert.equal(after.rows[0].v, '', 'tenant id does not outlive the transaction');
  } finally { c.release(); }
});
