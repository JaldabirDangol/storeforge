// Throwaway spike: tenant-scoped shopper sign-in. Not Phase 1 code.
import http from 'node:http';
import crypto from 'node:crypto';
import { withTenant } from './db.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const SESSION_IDLE_MS = 7 * 24 * 3600 * 1000;
const SESSION_ABSOLUTE_MS = 30 * 24 * 3600 * 1000;
const STATUS_LINK_TTL_MS = 30 * 24 * 3600 * 1000;
const SESSION_COOKIE = '__Host-store_session';
const CART_COOKIE = '__Host-store_cart';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest();
const randomToken = () => crypto.randomBytes(32).toString('base64url');
const normEmail = (e) => String(e ?? '').trim().toLowerCase();
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;

// Fixed-window limiter. In production this lives in Postgres or Redis so all
// API instances share it; in-memory is enough to show the behaviour.
export class Limiter {
  constructor() { this.hits = new Map(); }
  take(key, limit, windowMs, now = Date.now()) {
    const h = this.hits.get(key);
    if (!h || now - h.start >= windowMs) { this.hits.set(key, { start: now, n: 1 }); return true; }
    if (h.n >= limit) return false;
    h.n += 1; return true;
  }
  count(key) { return this.hits.get(key)?.n ?? 0; }
}

export function createApp({ pool, pepper, trustProxy = false, now = () => Date.now() }) {
  const outbox = [];            // stands in for the mail provider
  const limiter = new Limiter();
  const codeMac = (challengeId, code) =>
    crypto.createHmac('sha256', pepper).update(`${challengeId}:${code}`).digest('hex');

  async function tenantForHost(host) {
    const name = String(host ?? '').split(':')[0].toLowerCase();
    const r = await pool.query('SELECT id FROM shop.tenant WHERE host = $1', [name]);
    return r.rows[0]?.id ?? null;
  }

  function clientIp(req) {
    if (trustProxy && req.headers['x-forwarded-for']) return req.headers['x-forwarded-for'].split(',')[0].trim();
    return req.socket.remoteAddress;
  }

  function cookies(req) {
    const out = {};
    for (const part of String(req.headers.cookie ?? '').split(';')) {
      const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    return out;
  }

  const setCookie = (name, value, maxAgeS) =>
    `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}`;

  // Looks the session up inside the request's tenant transaction. RLS hides
  // other stores' sessions; the explicit tenant_id check is a second guard.
  async function currentSession(db, tenantId, req) {
    const token = cookies(req)[SESSION_COOKIE] ?? bearer(req);
    if (!token) return null;
    const r = await db.query(
      `SELECT tenant_id, customer_id, last_seen_at, expires_at, revoked_at
         FROM shop.customer_session WHERE token_hash = $1`, [sha256(token)]);
    const s = r.rows[0];
    const t = now();
    if (!s || s.tenant_id !== tenantId || s.revoked_at) return null;
    if (s.expires_at.getTime() <= t || t - s.last_seen_at.getTime() > SESSION_IDLE_MS) return null;
    await db.query('UPDATE shop.customer_session SET last_seen_at = $2 WHERE token_hash = $1',
      [sha256(token), new Date(t)]);
    return { customerId: s.customer_id, tokenHash: sha256(token) };
  }
  function bearer(req) {
    const h = req.headers.authorization ?? '';
    return h.startsWith('Bearer ') ? h.slice(7) : null;
  }

  const routes = {
    // 1. Ask for a code. Same answer whether or not the email has an account,
    //    and whether or not the per-email limit silently held the mail back.
    'POST /api/store/auth/code': async ({ tenantId, body, req }) => {
      const email = normEmail(body.email);
      if (!validEmail(email)) return [400, { error: 'invalid_email' }];
      if (!limiter.take(`ip:${clientIp(req)}`, 10, 10 * 60 * 1000, now())) return [429, { error: 'too_many_requests' }];
      const allowed = limiter.take(`issue:${tenantId}:${email}`, 3, 15 * 60 * 1000, now());
      if (allowed) {
        await withTenant(pool, tenantId, async (db) => {
          await db.query(`DELETE FROM shop.login_challenge WHERE email_norm = $1 AND consumed_at IS NULL`, [email]);
          const id = crypto.randomUUID();
          const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
          await db.query(
            `INSERT INTO shop.login_challenge (tenant_id, id, email_norm, code_mac, expires_at)
             VALUES ($1, $2, $3, $4, $5)`,
            [tenantId, id, email, codeMac(id, code), new Date(now() + OTP_TTL_MS)]);
          outbox.push({ tenantId, to: email, code });
        });
      }
      return [202, { status: 'if_valid_code_sent' }];
    },

    // 2. Verify the code. Success creates or finds the customer, marks the
    //    email verified, claims guest orders for that email in this store,
    //    revokes any session the browser already held and issues a new one.
    'POST /api/store/auth/verify': async ({ tenantId, body, req }) => {
      const email = normEmail(body.email);
      const code = String(body.code ?? '');
      const fail = [400, { error: 'invalid_or_expired_code' }];
      if (!validEmail(email) || !/^\d{6}$/.test(code)) return fail;
      if (!limiter.take(`fail:${tenantId}:${email}`, 10, 60 * 60 * 1000, now()) ) return [429, { error: 'too_many_requests' }];
      return withTenant(pool, tenantId, async (db) => {
        const r = await db.query(
          `SELECT id, code_mac, expires_at, attempts FROM shop.login_challenge
            WHERE email_norm = $1 AND consumed_at IS NULL FOR UPDATE`, [email]);
        const ch = r.rows[0];
        if (!ch || ch.expires_at.getTime() <= now() || ch.attempts >= OTP_MAX_ATTEMPTS) return fail;
        const ok = crypto.timingSafeEqual(Buffer.from(ch.code_mac, 'hex'), Buffer.from(codeMac(ch.id, code), 'hex'));
        if (!ok) {
          const a = ch.attempts + 1;
          await db.query(
            `UPDATE shop.login_challenge SET attempts = $2::int, consumed_at = CASE WHEN $2::int >= $3::int THEN now() END WHERE id = $1`,
            [ch.id, a, OTP_MAX_ATTEMPTS]);
          return fail;
        }
        // Correct code: success does not count against the failure budget.
        limiter.hits.delete(`fail:${tenantId}:${email}`);
        await db.query('UPDATE shop.login_challenge SET consumed_at = now() WHERE id = $1', [ch.id]);
        const c = await db.query(
          `INSERT INTO shop.customer (tenant_id, email, email_verified_at) VALUES ($1, $2, now())
           ON CONFLICT (tenant_id, lower(email)) DO UPDATE SET email_verified_at = coalesce(shop.customer.email_verified_at, now())
           RETURNING id`, [tenantId, email]);
        const customerId = c.rows[0].id;
        const claimed = await db.query(
          `UPDATE shop.orders SET customer_id = $1 WHERE customer_id IS NULL AND lower(email) = $2 RETURNING id`,
          [customerId, email]);
        // Session fixation: whatever session cookie came in is revoked.
        const old = cookies(req)[SESSION_COOKIE];
        if (old) await db.query('UPDATE shop.customer_session SET revoked_at = now() WHERE token_hash = $1', [sha256(old)]);
        const token = randomToken();
        await db.query(
          `INSERT INTO shop.customer_session (tenant_id, token_hash, customer_id, expires_at, last_seen_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [tenantId, sha256(token), customerId, new Date(now() + SESSION_ABSOLUTE_MS), new Date(now())]);
        // Attach the guest cart, if any, to the customer.
        const cart = cookies(req)[CART_COOKIE];
        if (cart) await db.query('UPDATE shop.cart SET customer_id = $1 WHERE token_hash = $2', [customerId, sha256(cart)]);
        const native = req.headers['x-client'] === 'native';
        return [200, { customerId, claimedOrders: claimed.rows.map((o) => o.id), ...(native ? { token } : {}) },
          native ? {} : { 'set-cookie': setCookie(SESSION_COOKIE, token, SESSION_ABSOLUTE_MS / 1000) }];
      });
    },

    'GET /api/store/me': async ({ tenantId, req }) => withTenant(pool, tenantId, async (db) => {
      const s = await currentSession(db, tenantId, req);
      if (!s) return [401, { error: 'unauthenticated' }];
      const c = await db.query('SELECT id, email, email_verified_at FROM shop.customer WHERE id = $1', [s.customerId]);
      return [200, c.rows[0]];
    }),

    'GET /api/store/orders': async ({ tenantId, req }) => withTenant(pool, tenantId, async (db) => {
      const s = await currentSession(db, tenantId, req);
      if (!s) return [401, { error: 'unauthenticated' }];
      const o = await db.query('SELECT id, total_minor FROM shop.orders WHERE customer_id = $1 ORDER BY created_at', [s.customerId]);
      return [200, o.rows];
    }),

    'POST /api/store/auth/logout': async ({ tenantId, req }) => withTenant(pool, tenantId, async (db) => {
      const s = await currentSession(db, tenantId, req);
      if (s) await db.query('UPDATE shop.customer_session SET revoked_at = now() WHERE token_hash = $1', [s.tokenHash]);
      return [204, null, { 'set-cookie': setCookie(SESSION_COOKIE, '', 0) }];
    }),

    // Guest cart: opaque random token in a host-only cookie; only its hash is stored.
    'POST /api/store/cart': async ({ tenantId, body }) => withTenant(pool, tenantId, async (db) => {
      const token = randomToken();
      await db.query('INSERT INTO shop.cart (tenant_id, token_hash, items) VALUES ($1, $2, $3)',
        [tenantId, sha256(token), JSON.stringify(body.items ?? [])]);
      return [201, { ok: true }, { 'set-cookie': setCookie(CART_COOKIE, token, 30 * 24 * 3600) }];
    }),

    // Checkout: guest orders keep the email and customer_id NULL. A signed-in
    // shopper's order is tied to the account. Either way the response carries a
    // status-link token, shown once and stored hashed.
    'POST /api/store/checkout': async ({ tenantId, body, req }) => withTenant(pool, tenantId, async (db) => {
      const cartToken = cookies(req)[CART_COOKIE];
      if (!cartToken) return [400, { error: 'no_cart' }];
      const cart = (await db.query('SELECT id, items FROM shop.cart WHERE token_hash = $1', [sha256(cartToken)])).rows[0];
      if (!cart) return [400, { error: 'no_cart' }];
      const s = await currentSession(db, tenantId, req);
      let email = normEmail(body.email), customerId = null;
      if (s) {
        customerId = s.customerId;
        email = (await db.query('SELECT email FROM shop.customer WHERE id = $1', [customerId])).rows[0].email;
      } else if (!validEmail(email)) return [400, { error: 'invalid_email' }];
      const total = cart.items.reduce((n, i) => n + i.price_minor * i.qty, 0);
      const statusToken = randomToken();
      const o = await db.query(
        `INSERT INTO shop.orders (tenant_id, email, customer_id, total_minor, status_token_hash, status_token_expires_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, email, customerId, total, sha256(statusToken), new Date(now() + STATUS_LINK_TTL_MS)]);
      return [201, { orderId: o.rows[0].id, statusToken }];
    }),

    // Guest order view via the emailed link: order id + token, both required.
    'GET /api/store/order-status': async ({ tenantId, url }) => withTenant(pool, tenantId, async (db) => {
      const id = url.searchParams.get('order'), t = url.searchParams.get('t') ?? '';
      if (!/^[0-9a-f-]{36}$/.test(id ?? '')) return [404, { error: 'not_found' }];
      const r = await db.query(
        `SELECT id, total_minor FROM shop.orders WHERE id = $1 AND status_token_hash = $2 AND status_token_expires_at > $3`,
        [id, sha256(t), new Date(now())]);
      return r.rows[0] ? [200, r.rows[0]] : [404, { error: 'not_found' }];
    }),
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const handler = routes[`${req.method} ${url.pathname}`];
      if (!handler) return send(res, 404, { error: 'not_found' });
      const tenantId = await tenantForHost(req.headers.host);
      if (!tenantId) return send(res, 404, { error: 'unknown_store' });
      let raw = ''; for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};
      const [status, payload, headers] = await handler({ tenantId, body, req, url });
      send(res, status, payload, headers);
    } catch (err) {
      send(res, 500, { error: 'internal', detail: process.env.NODE_ENV === 'test' ? String(err) : undefined });
    }
  });
  function send(res, status, payload, headers = {}) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(payload == null ? '' : JSON.stringify(payload));
  }
  return { server, outbox, limiter };
}
