/**
 * Store host resolution and GET /api/v1/store/storefront (docs/architecture/multi-tenancy.md,
 * "Store host resolution"): the store comes from the request host through tenant_domain, an
 * unknown host is a 404, X-Forwarded-Host counts only from a trusted proxy, and one store's
 * response never carries another's data.
 */
import { Controller, Get, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Public } from '../../src/platform/auth/index.js';
import { currentRequestContext } from '../../src/platform/http/index.js';
import { Idempotent } from '../../src/platform/idempotency/index.js';
import {
  CurrentStore,
  StoreRoute,
  StoreTenantResolver,
  type StoreContext,
} from '../../src/platform/tenancy/index.js';
import { AuthTestEnv, type Actor } from '../support/auth.js';

const PATH = '/api/v1/store/storefront';
const STOREFRONT_KEYS = [
  'analytics',
  'appearance',
  'brandColor',
  'categories',
  'contact',
  'footerLinks',
  'headingFont',
  'logoUrl',
  'name',
  'pages',
  'promo',
  'returnsUrl',
  'social',
  'theme',
];

let storeWrites = 0;

/** Test-only store routes: what the guard puts in the request context, and @Idempotent(). */
@Public()
@StoreRoute()
@Controller('store/__test')
class StoreTestController {
  @Get('context')
  context(@CurrentStore() store: StoreContext) {
    return { store, logTenantId: currentRequestContext()?.tenantId ?? null };
  }

  @Post('orders')
  @Idempotent()
  order(@CurrentStore() store: StoreContext) {
    storeWrites += 1;
    return { tenantId: store.tenantId, run: storeWrites };
  }
}

/**
 * Sends one request into the app as if it came from `remoteAddress`, which supertest cannot do
 * (it always connects over loopback, a trusted proxy address).
 */
async function callFromPeer(
  app: NestExpressApplication,
  remoteAddress: string,
  path: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const socket = new Socket();
  Object.defineProperty(socket, 'remoteAddress', { value: remoteAddress });
  const req = new IncomingMessage(socket);
  req.method = 'GET';
  req.url = path;
  req.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  req.push(null);
  const res = new ServerResponse(req);
  const chunks: Buffer[] = [];
  const write = (chunk: unknown) => {
    if (chunk) chunks.push(Buffer.from(chunk as string));
    return true;
  };
  res.write = write as typeof res.write;
  const done = new Promise<void>((resolve) => {
    res.end = ((chunk?: unknown) => {
      write(chunk);
      resolve();
      return res;
    }) as typeof res.end;
  });
  app.getHttpServer().emit('request', req, res);
  await done;
  const text = Buffer.concat(chunks).toString('utf8');
  return {
    status: res.statusCode,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}

describe('single mode: STORE_HOST is the one store', () => {
  const env = new AuthTestEnv();
  let owner: Actor & { businessId: string };

  beforeAll(async () => {
    await env.start('single', [StoreTestController]);
    owner = await env.createOwner('owner@single-store.test', 'Single Shop');
  }, 120_000);

  afterAll(async () => {
    await env.stop();
  });

  it('first-owner setup records STORE_HOST as the business’s verified store host', async () => {
    expect(
      await env.sql(
        'select tenant_id, host, verified_at is not null as verified from app.tenant_domain',
      ),
    ).toEqual([{ tenant_id: owner.businessId, host: env.config.storeHost, verified: true }]);
  });

  it('answers the store shell on STORE_HOST, with only the declared fields', async () => {
    const r = await env.call('GET', PATH, { host: env.config.storeHost, origin: null });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      name: 'Single Shop',
      logoUrl: null,
      brandColor: null,
      headingFont: null,
      theme: null,
      promo: null,
      categories: [],
      contact: { phone: null, email: null },
      social: [],
      returnsUrl: null,
      footerLinks: [],
      pages: [],
      analytics: { gaMeasurementId: null, metaPixelId: null },
      appearance: { layout: 'standard', sections: 'plain', pageColor: null, highlightColor: null },
    });
  });

  it('returns the contact details from tenant_settings', async () => {
    await env.sql(
      "update app.tenant_settings set contact_email = 'shop@example.com', contact_phone = '+977 0000000000'",
    );
    const r = await env.call('GET', PATH, { host: env.config.storeHost, origin: null });
    expect(r.body.contact).toEqual({ phone: '+977 0000000000', email: 'shop@example.com' });
    // No owner email, ids or other settings columns.
    expect(Object.keys(r.body).sort()).toEqual(STOREFRONT_KEYS);
    expect(JSON.stringify(r.body)).not.toContain(owner.businessId);
    expect(JSON.stringify(r.body)).not.toContain('owner@single-store.test');
  });

  it('returns the promo bar, returns link and social links from tenant_settings', async () => {
    await env.sql(
      `update app.tenant_settings set promo_text = 'Free delivery this week', returns_url = '/returns',
         social_links = '[{"label":"Instagram","href":"https://example.com/ig"}]'`,
    );
    const r = await env.call('GET', PATH, { host: env.config.storeHost, origin: null });
    expect(r.body).toMatchObject({
      promo: 'Free delivery this week',
      returnsUrl: '/returns',
      social: [{ label: 'Instagram', href: 'https://example.com/ig' }],
    });
  });

  it('hides malformed social links instead of failing the page, and the database refuses bad values', async () => {
    await env.sql(`update app.tenant_settings set social_links = '[{"label":""}]'`);
    const r = await env.call('GET', PATH, { host: env.config.storeHost, origin: null });
    expect(r.status).toBe(200);
    expect(r.body.social).toEqual([]);
    await expect(
      env.sql(`update app.tenant_settings set returns_url = '//evil.example/x'`),
    ).rejects.toThrow(/returns_url_check/);
    await expect(env.sql(`update app.tenant_settings set social_links = '{}'`)).rejects.toThrow(
      /social_links_check/,
    );
    await env.sql(`update app.tenant_settings set social_links = '[]'`);
  });

  it('is a 404 problem on any other host, including the dashboard host', async () => {
    for (const host of [env.config.adminHost, 'other.test.example', 'localhost', '127.0.0.1']) {
      const r = await env.call('GET', PATH, { host, origin: null });
      expect(r.status, host).toBe(404);
      expect(r.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(r.body).toMatchObject({ status: 404, code: 'NOT_FOUND' });
      expect(JSON.stringify(r.body)).not.toContain('Single Shop');
    }
  });

  it('uses X-Forwarded-Host from a trusted proxy (the web server’s SSR call)', async () => {
    const r = await env.call('GET', PATH, {
      host: 'api:3000',
      origin: null,
      headers: { 'X-Forwarded-Host': env.config.storeHost },
    });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Single Shop');
    const admin = await env.call('GET', PATH, {
      host: 'api:3000',
      origin: null,
      headers: { 'X-Forwarded-Host': env.config.adminHost },
    });
    expect(admin.status).toBe(404);
  });

  it('ignores X-Forwarded-Host from an untrusted peer', async () => {
    const spoofed = await callFromPeer(env.app, '203.0.113.7', PATH, {
      Host: 'api.internal.example',
      'X-Forwarded-Host': env.config.storeHost,
    });
    expect(spoofed.status).toBe(404);
    const direct = await callFromPeer(env.app, '203.0.113.7', PATH, {
      Host: env.config.storeHost,
    });
    expect(direct.status).toBe(200);
    // From a private address (Caddy on the Docker network) the header counts.
    const proxied = await callFromPeer(env.app, '172.18.0.5', PATH, {
      Host: 'api:3000',
      'X-Forwarded-Host': env.config.storeHost,
    });
    expect(proxied.status).toBe(200);
  });

  it('sets the request tenant, so log lines and @Idempotent() see the store', async () => {
    const r = await env.call('GET', '/api/v1/store/__test/context', {
      host: env.config.storeHost,
      origin: null,
    });
    expect(r.body).toEqual({
      store: { tenantId: owner.businessId, host: env.config.storeHost },
      logTenantId: owner.businessId,
    });

    const before = storeWrites;
    const post = () =>
      env.call('POST', '/api/v1/store/__test/orders', {
        host: env.config.storeHost,
        origin: null,
        body: {},
        headers: { 'Idempotency-Key': 'store-order-1' },
      });
    const first = await post();
    const again = await post();
    expect(first.status).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(storeWrites - before).toBe(1);
    expect(await env.sql('select tenant_id from app.idempotency_key')).toEqual([
      { tenant_id: owner.businessId },
    ]);
  });

  it('stops answering once the host row is gone (after the cache expires)', async () => {
    await env.sql('update app.tenant_domain set verified_at = null');
    env.app.get(StoreTenantResolver).clear();
    expect((await env.call('GET', PATH, { host: env.config.storeHost, origin: null })).status).toBe(
      404,
    );
    await env.sql('update app.tenant_domain set verified_at = now()');
    env.app.get(StoreTenantResolver).clear();
  });
});

describe('multi mode: each host is its own store, and nothing crosses between them', () => {
  const env = new AuthTestEnv();
  let a: Actor & { businessId: string };
  let b: Actor & { businessId: string };
  const hostA = 'a-shop.test.example';
  const hostB = 'b-shop.test.example';

  beforeAll(async () => {
    await env.start('multi', [StoreTestController]);
    a = await env.createOwner('owner-a@multi-store.test', 'Shop A');
    b = await env.createOwner('owner-b@multi-store.test', 'Shop B');
    await env.sql(
      `insert into app.tenant_domain (tenant_id, host, verified_at)
       values ($1, $2, now()), ($3, $4, now()), ($3, 'pending-b.test.example', null)`,
      [a.businessId, hostA, b.businessId, hostB],
    );
    await env.sql(
      `update app.tenant_settings set contact_email = 'shop-b@example.com',
         contact_phone = '+977 0000000001' where tenant_id = $1`,
      [b.businessId],
    );
  }, 120_000);

  afterAll(async () => {
    await env.stop();
  });

  it('serves each store on its own host', async () => {
    const ra = await env.call('GET', PATH, { host: hostA, origin: null });
    const rb = await env.call('GET', PATH, { host: hostB.toUpperCase(), origin: null });
    expect(ra.body).toMatchObject({ name: 'Shop A', contact: { phone: null, email: null } });
    expect(rb.body).toMatchObject({
      name: 'Shop B',
      contact: { phone: '+977 0000000001', email: 'shop-b@example.com' },
    });
  });

  it('never shows store B’s data on store A’s host', async () => {
    const ra = await env.call('GET', PATH, { host: hostA, origin: null });
    const text = JSON.stringify(ra.body);
    for (const leak of ['Shop B', 'shop-b@example.com', '0000000001', b.businessId, hostB]) {
      expect(text).not.toContain(leak);
    }
    const ctx = await env.call('GET', '/api/v1/store/__test/context', {
      host: hostA,
      origin: null,
    });
    expect(ctx.body.store).toEqual({ tenantId: a.businessId, host: hostA });
  });

  it('cannot be pointed at another store by a header from an untrusted peer', async () => {
    const r = await callFromPeer(env.app, '198.51.100.20', PATH, {
      Host: hostA,
      'X-Forwarded-Host': hostB,
    });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Shop A');
  });

  it('is a 404 for an unknown or unverified host, and for the dashboard host', async () => {
    for (const host of [
      'unknown.test.example',
      'pending-b.test.example',
      env.config.adminHost,
      env.config.storeHost, // no row for it in multi mode
    ]) {
      const r = await env.call('GET', PATH, { host, origin: null });
      expect(r.status, host).toBe(404);
      expect(r.body.code).toBe('NOT_FOUND');
    }
  });

  it('keeps idempotency keys per store: the same key at another store is a new request', async () => {
    const post = (host: string) =>
      env.call('POST', '/api/v1/store/__test/orders', {
        host,
        origin: null,
        body: {},
        headers: { 'Idempotency-Key': 'multi-order-1' },
      });
    const ra = await post(hostA);
    const rb = await post(hostB);
    expect(ra.body.tenantId).toBe(a.businessId);
    expect(rb.body.tenantId).toBe(b.businessId);
    expect(rb.headers['idempotent-replayed']).toBeUndefined();
  });
});
