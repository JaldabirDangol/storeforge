import http from 'node:http';
import pg from 'pg';
import { makePool } from '../src/db.js';
import { createApp } from '../src/server.js';

export const A = { id: '00000000-0000-7000-8000-00000000000a', host: 'store-a.test' };
export const B = { id: '00000000-0000-7000-8000-00000000000b', host: 'store-b.test' };

export async function setup() {
  const admin = new pg.Pool({ connectionString: 'postgres://postgres@localhost:5444/postgres?host=/tmp' });
  await admin.query('TRUNCATE shop.customer_session, shop.login_challenge, shop.orders, shop.cart, shop.customer, shop.tenant CASCADE');
  await admin.query('INSERT INTO shop.tenant (id, host, name) VALUES ($1,$2,$3), ($4,$5,$6)',
    [A.id, A.host, 'Store A', B.id, B.host, 'Store B']);
  const pool = makePool('postgres://app_user:app_user@localhost:5444/postgres?host=/tmp');
  const clock = { t: Date.now() };
  const app = createApp({ pool, pepper: 'test-pepper', trustProxy: true, now: () => clock.t });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;
  let ipSeq = 0;
  // Each test gets its own client IP unless it sets one, so the per-IP limit
  // only bites in the test that is about it.
  const call = (store, method, path, { body, cookie, ip, headers = {} } = {}) => new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: {
      host: store.host, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data),
      'x-forwarded-for': ip ?? `10.0.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`,
      ...(cookie ? { cookie } : {}), ...headers } }, (res) => {
      let raw = ''; res.on('data', (c) => (raw += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, raw, json: raw ? JSON.parse(raw) : null }));
    });
    req.on('error', reject); req.end(data);
  });
  const lastCode = (store, email) => [...app.outbox].reverse().find((m) => m.tenantId === store.id && m.to === email)?.code;
  const cookieFrom = (res, name) => {
    const sc = [].concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(name + '='));
    return sc ? sc.split(';')[0] : null;
  };
  async function signIn(store, email, extra = {}) {
    await call(store, 'POST', '/api/store/auth/code', { body: { email } });
    const res = await call(store, 'POST', '/api/store/auth/verify', { body: { email, code: lastCode(store, email) }, ...extra });
    return { res, cookie: cookieFrom(res, '__Host-store_session') };
  }
  async function teardown() {
    await new Promise((r) => app.server.close(r));
    await pool.end(); await admin.end();
  }
  return { admin, pool, app, clock, call, lastCode, cookieFrom, signIn, teardown };
}
