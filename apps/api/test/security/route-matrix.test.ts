/**
 * Route-wide cases of docs/security/security-tests.md, generated from Nest's route metadata, so a
 * new route is covered without anyone remembering to add it: SEC-AUTHZ-01, 02, 03, SEC-IDOR-01,
 * 05, SEC-CSRF-02, 03, SEC-INPUT-03 (extra fields), 04 and 05.
 */
import { RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { STAFF_ROLES, type Permission } from '@storeforge/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { roleHasPermissions } from '../../src/platform/auth/access-control.js';
import { PUBLIC_ROUTE, REQUIRED_PERMISSIONS } from '../../src/platform/auth/decorators.js';
import { AuthTestEnv, nextIp } from '../support/auth.js';
import {
  api,
  createTeam,
  must,
  npr,
  simpleProduct,
  type Owner,
  type Team,
} from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Team;
let b: Owner;
/** Ids of store B's records, by the URL segment that precedes them. */
const theirs: Record<string, string> = {};

interface Route {
  method: string;
  path: string;
  isPublic: boolean;
  permissions: Permission[] | undefined;
}
let routes: Route[] = [];

function discoverRoutes(): Route[] {
  const found: Route[] = [];
  for (const module of env.app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (!metatype) continue;
      const base = String(Reflect.getMetadata('path', metatype) ?? '');
      const prototype = metatype.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata('method', handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        const sub = String(Reflect.getMetadata('path', handler) ?? '');
        const path = [base, sub].join('/').split('/').filter(Boolean).join('/');
        const read = <T>(key: string) =>
          (Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, metatype)) as T;
        found.push({
          method: RequestMethod[method],
          path,
          isPublic: read<boolean | undefined>(PUBLIC_ROUTE) === true,
          permissions: read<Permission[] | undefined>(REQUIRED_PERMISSIONS),
        });
      }
    }
  }
  // The test env mounts stand-in routes of its own; they are not the product.
  return found.filter((r) => !r.path.includes('__test'));
}

const adminRoutes = () => routes.filter((r) => r.path.startsWith('admin/'));
const label = (r: Route) => `${r.method} /${r.path}`;
const writes = (r: Route) => r.method !== 'GET';

/** Fills `:params` with `pick(segment before it, name)`. */
function url(route: Route, pick: (previous: string, name: string) => string): string {
  const parts = route.path.split('/');
  return `/api/v1/${parts
    .map((part, i) => (part.startsWith(':') ? pick(parts[i - 1]!, part.slice(1)) : part))
    .join('/')}`;
}
const random = () => randomUUID();

/** Every row of store B, so "nothing changed" is checked in the database, not in a response. */
async function snapshotOfB(): Promise<string> {
  const tables = await env.sql<{ name: string }>(
    `select table_name as name from information_schema.columns
      where table_schema = 'app' and column_name = 'tenant_id' order by 1`,
  );
  const out: string[] = [];
  for (const { name } of tables) {
    const [row] = await env.sql<{ sum: string }>(
      `select md5(coalesce(string_agg(t::text, ',' order by t::text), '')) as sum
         from app."${name}" t where tenant_id = $1`,
      [b.businessId],
    );
    out.push(`${name}:${row!.sum}`);
  }
  return out.join('\n');
}

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'matrix-a');
  b = await env.createOwner('owner-b@matrix.test', 'Matrix B');
  routes = discoverRoutes();

  const post = async (path: string, body: unknown) =>
    must(await api(env, b, 'POST', path, body), 201).body;
  const product = await post(
    '/products',
    simpleProduct({
      options: [{ name: 'Size', values: ['S'] }],
      variants: [{ price: npr(1000), sku: 'B-1', optionValues: { Size: 'S' } }],
    }),
  );
  theirs.products = product.id;
  theirs.variants = product.variants[0].id;
  theirs.options = product.options[0].id;
  theirs.categories = (await post('/categories', { name: 'B category' })).id;
  theirs.discounts = (
    await post('/discounts', { code: 'BONLY', type: 'percent', percentOff: 10 })
  ).id;
  const zone = await post('/shipping-zones', {
    name: 'All',
    regions: [],
    rates: [{ name: 'Standard', amount: npr(100) }],
  });
  theirs['shipping-zones'] = zone.id;

  // A guest order gives store B an order and a customer.
  const host = 'b-matrix.test.example';
  await env.sql(
    'insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())',
    [b.businessId, host],
  );
  must(await api(env, b, 'POST', `/products/${product.id}/publish`), 200);
  must(
    await api(env, b, 'POST', `/inventory/variants/${theirs.variants}/adjustments`, {
      delta: 5,
      reason: 'received',
    }),
    201,
  );
  const store = (path: string, o: Record<string, unknown>) =>
    env.call('POST', `/api/v1/store${path}`, {
      host,
      origin: `https://${host}`,
      ip: nextIp(),
      ...o,
    });
  const added = must(
    await store('/cart/items', { body: { variantId: theirs.variants, quantity: 1 } }),
    201,
  );
  const placed = must(
    await store('/checkout', {
      cookie: added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0],
      headers: { 'idempotency-key': random() },
      body: {
        email: 'b-buyer@shop.test',
        name: 'Sita Sharma',
        phone: '9800000001',
        province: 'Bagmati',
        district: 'Kathmandu',
        municipality: 'Kathmandu',
        street: 'Ward 4',
        rateId: zone.rates[0].id,
        paymentMethod: 'cod',
      },
    }),
    201,
  );
  theirs.orders = placed.body.orderId;
  const [customer] = await env.sql<{ id: string }>(
    `insert into app.customer (id, tenant_id, email, email_verified_at) values (gen_random_uuid(), $1, 'b-buyer@shop.test', now()) returning id`,
    [b.businessId],
  );
  theirs.customers = customer!.id;
}, 240_000);

afterAll(async () => {
  await env.stop();
});

describe('unauthorized access', () => {
  it('SEC-AUTHZ-01 every route is public on purpose, or needs a session', () => {
    expect(adminRoutes().length).toBeGreaterThan(50);
    expect(routes.filter((r) => r.path.startsWith('admin/') && r.isPublic).map(label)).toEqual([]);
    // Only "who am I" may need a session without needing a permission.
    expect(
      adminRoutes()
        .filter((r) => !r.permissions)
        .map(label),
    ).toEqual(['GET /admin/me']);
    expect(
      routes.filter(
        (r) => !r.path.startsWith('admin/') && !r.path.startsWith('store/') && !r.isPublic,
      ),
    ).toEqual([]);
  });

  it('SEC-AUTHZ-01 no session, a malformed cookie and a signed-out session get 401', async () => {
    const gone = await env.signIn('admin@matrix-a.test');
    must(await env.call('POST', '/api/v1/auth/sign-out', { cookie: gone.cookie, body: {} }), 200);
    const cookies = [undefined, '__Host-staff_session=not-a-session', gone.cookie];
    const wrong: string[] = [];
    for (const r of routes.filter((x) => !x.isPublic)) {
      for (const [i, cookie] of cookies.entries()) {
        const res = await env.call(r.method, url(r, random), { ...(cookie ? { cookie } : {}) });
        if (res.status !== 401) wrong.push(`${label(r)} cookie#${i}: ${res.status}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('SEC-AUTHZ-02 each role reaches exactly the routes its permissions allow', async () => {
    const wrong: string[] = [];
    for (const role of STAFF_ROLES) {
      for (const r of adminRoutes().filter((x) => x.permissions)) {
        const res = await env.call(r.method, url(r, random), { cookie: a[role].cookie });
        const allowed = roleHasPermissions(role, r.permissions!);
        if ((res.status === 403) === allowed || res.status >= 500 || res.status === 401) {
          wrong.push(`${role} ${label(r)}: ${res.status}, allowed=${allowed}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('SEC-AUTHZ-03 a removed member keeps a session but loses every route', async () => {
    const leaver = await env.join(a.owner, 'leaver@matrix-a.test', 'admin', a.owner.businessId);
    await env.sql('delete from app.member where user_id = $1', [leaver.userId]);
    const wrong: string[] = [];
    for (const r of adminRoutes().filter((x) => x.permissions)) {
      const res = await env.call(r.method, url(r, random), { cookie: leaver.cookie });
      if (res.status !== 403) wrong.push(`${label(r)}: ${res.status}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});

describe('another store', () => {
  const withId = () =>
    adminRoutes().filter((r) => r.path.includes(':') && !r.path.includes(':file'));

  it("SEC-IDOR-01 store A's owner cannot read or change store B's records by id", async () => {
    const before = await snapshotOfB();
    const wrong: string[] = [];
    for (const r of withId()) {
      const path = url(r, (previous) => theirs[previous] ?? random());
      const res = await env.call(r.method, path, {
        cookie: a.owner.cookie,
        ...(writes(r) ? { body: {} } : {}),
      });
      // 422: the body is refused before the id is looked up. Never success, never a crash.
      const allowed = writes(r) ? [400, 404, 422] : [404];
      if (!allowed.includes(res.status)) wrong.push(`${label(r)}: ${res.status}`);
    }
    expect(wrong).toEqual([]);
    expect(await snapshotOfB()).toBe(before);
  }, 60_000);

  it("SEC-IDOR-05 B's id answers exactly like an id that does not exist", async () => {
    const differences: string[] = [];
    for (const r of withId().filter((x) => x.method === 'GET')) {
      const get = async (pick: (previous: string) => string) => {
        const res = await env.call('GET', url(r, pick), { cookie: a.owner.cookie });
        const { requestId: _, instance: __, ...body } = res.body;
        return JSON.stringify([res.status, body]);
      };
      const foreign = await get((previous) => theirs[previous] ?? random());
      const missing = await get(() => random());
      if (foreign !== missing) differences.push(`${label(r)}: ${foreign} / ${missing}`);
    }
    expect(differences).toEqual([]);
  }, 60_000);
});

describe('cross-site requests', () => {
  it.each([
    ['SEC-CSRF-02 without an Origin header', { origin: null }],
    ['SEC-CSRF-03 from a same-site sibling', { headers: { 'sec-fetch-site': 'same-site' } }],
    ['SEC-CSRF-01 from a foreign origin', { origin: 'https://evil.example' }],
  ])(
    '%s, no cookie-bearing write is accepted',
    async (_name, options) => {
      const wrong: string[] = [];
      for (const r of adminRoutes().filter(writes)) {
        const res = await env.call(r.method, url(r, random), {
          cookie: a.owner.cookie,
          body: {},
          ...options,
        });
        if (res.status !== 403) wrong.push(`${label(r)}: ${res.status}`);
      }
      expect(wrong).toEqual([]);
    },
    60_000,
  );
});

describe('hostile input', () => {
  const payloads = [
    "' or 1=1--",
    "'; drop table app.product; --",
    "x'); select set_config('app.tenant_id','" + randomUUID() + "',false); --",
    '\u0000',
    '\u2019 OR \u2019\u2019=\u2019',
    'a'.repeat(5000),
  ];
  const queryKeys = ['search', 'q', 'sort', 'status', 'cursor', 'limit', 'categoryId', 'payment'];

  it('SEC-INPUT-04 injection strings in queries and path ids never cause a 500', async () => {
    const wrong: string[] = [];
    const gets = adminRoutes().filter((r) => r.method === 'GET');
    for (const r of gets) {
      for (const payload of payloads) {
        const value = encodeURIComponent(payload);
        const paths = r.path.includes(':')
          ? [url(r, () => value)]
          : queryKeys.map((key) => `${url(r, random)}?${key}=${value}`);
        for (const path of paths) {
          const res = await env.call('GET', path, { cookie: a.owner.cookie });
          if (res.status >= 500) wrong.push(`${r.path} ${path.slice(0, 80)}: ${res.status}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    must(await api(env, a.owner, 'GET', '/products'), 200);
  }, 120_000);

  it('SEC-INPUT-03 a smuggled tenantId or role is refused, and nothing is written', async () => {
    const smuggled = { tenantId: b.businessId, role: 'owner' };
    const bodies: Array<[string, Record<string, unknown>]> = [
      ['/products', simpleProduct()],
      ['/categories', { name: 'Smuggled' }],
      ['/discounts', { code: 'SMUGGLE', type: 'percent', percentOff: 5 }],
      ['/shipping-zones', { name: 'Smuggled', regions: ['Koshi'], rates: [] }],
    ];
    const before = await snapshotOfB();
    for (const [path, body] of bodies) {
      const res = await api(env, a.owner, 'POST', path, { ...body, ...smuggled });
      expect([path, res.status]).toEqual([path, 422]);
    }
    expect(await snapshotOfB()).toBe(before);
  });

  it('SEC-INPUT-05 an oversized body, an oversized page and deep nesting are refused', async () => {
    const big = await api(env, a.owner, 'POST', '/categories', { name: 'x'.repeat(2_000_000) });
    expect(big.status).toBe(413);
    expect((await api(env, a.owner, 'GET', '/products?limit=1000')).status).toBe(422);
    let deep: unknown = 'x';
    for (let i = 0; i < 5000; i += 1) deep = [deep];
    const nested = await api(env, a.owner, 'POST', '/categories', { name: deep });
    expect(nested.status).toBeGreaterThanOrEqual(400);
    expect(nested.status).toBeLessThan(500);
  });
});
