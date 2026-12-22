import { ModulesContainer } from '@nestjs/core';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv } from '../support/auth.js';

const API_HOST = 'api.test.example';
const env = new AuthTestEnv();
const routes: { method: string; path: string }[] = [];

beforeAll(async () => {
  await env.start('single', [], { config: { apiHost: API_HOST } });
  // The store of STORE_HOST, so a route that finds its store can answer.
  await env.createOwner('owner@audience.test', 'Audience Shop');
  for (const module of env.app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (!metatype) continue;
      const base = String(Reflect.getMetadata(PATH_METADATA, metatype) ?? '');
      const proto = metatype.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        const sub = String(Reflect.getMetadata(PATH_METADATA, handler) ?? '');
        routes.push({
          method: RequestMethod[method].toLowerCase(),
          path: [base, sub]
            .join('/')
            .split('/')
            .filter(Boolean)
            .join('/')
            .replace(/:[^/]+/g, '00000000-0000-4000-8000-000000000000'),
        });
      }
    }
  }
}, 120_000);

afterAll(async () => {
  await env.stop();
});

/** No Origin, cookie or session: what comes back is decided by the host and the route. */
async function status(method: string, path: string, host: string, forwarded?: string) {
  let req = request(env.app.getHttpServer())[method as 'get'](`/api/v1/${path}`).set('Host', host);
  if (forwarded) req = req.set('X-Forwarded-Host', forwarded);
  return (await req).status;
}

const area = (name: string) => routes.filter((r) => r.path.startsWith(`${name}/`));

describe('SEC-AUTHZ-05 host audience', () => {
  it('SEC-AUTHZ-05 every admin route is 404 on a store or unknown host', async () => {
    expect(area('admin').length).toBeGreaterThan(20);
    for (const r of area('admin')) {
      for (const host of [env.config.storeHost, 'evil.example', 'api:3000']) {
        expect(await status(r.method, r.path, host), `${r.method} ${r.path} ${host}`).toBe(404);
      }
    }
  });

  it('SEC-AUTHZ-05 admin routes answer on the dashboard and api hosts', async () => {
    for (const host of [env.config.adminHost, `${env.config.adminHost}:8443`, API_HOST]) {
      expect(await status('get', 'admin/me', host), host).toBe(401);
    }
  });

  it('SEC-AUTHZ-05 every store route is 404 on the dashboard host, and on the api host without a store id', async () => {
    expect(area('store').length).toBeGreaterThan(10);
    for (const r of area('store')) {
      for (const host of [env.config.adminHost, API_HOST]) {
        expect(await status(r.method, r.path, host), `${r.method} ${r.path} ${host}`).toBe(404);
      }
    }
  });

  it('SEC-AUTHZ-05 store routes answer on the api host for the store named in X-Store-Id, never on the dashboard host', async () => {
    const [store] = await env.sql<{ tenant_id: string }>('select tenant_id from app.tenant_domain');
    const named = (host: string) =>
      request(env.app.getHttpServer())
        .get('/api/v1/store/storefront')
        .set('Host', host)
        .set('X-Store-Id', store!.tenant_id);
    expect((await named(API_HOST)).status).toBe(200);
    expect((await named(env.config.adminHost)).status).toBe(404);
  });

  it('SEC-AUTHZ-05 X-Forwarded-Host counts only from the internal network', async () => {
    // The web server's SSR call: internal address, the browser's host forwarded.
    expect(await status('get', 'admin/me', 'api:3000', env.config.adminHost)).toBe(401);
    expect(await status('get', 'admin/me', env.config.adminHost, env.config.storeHost)).toBe(404);
  });

  it('SEC-AUTHZ-05 health answers on any host', async () => {
    expect(await status('get', 'health/live', 'evil.example')).toBe(200);
  });
});

describe('SEC-HDR-03 no CORS', () => {
  it('SEC-HDR-03 a foreign origin gets no Access-Control-Allow header', async () => {
    for (const [path, host] of [
      ['admin/me', env.config.adminHost],
      ['auth/get-session', env.config.adminHost],
      ['store/storefront', env.config.storeHost],
      ['health/live', API_HOST],
    ] as const) {
      for (const method of ['options', 'get'] as const) {
        const r = await request(env.app.getHttpServer())
          [method](`/api/v1/${path}`)
          .set('Host', host)
          .set('Origin', 'https://evil.example')
          .set('Access-Control-Request-Method', 'POST');
        const cors = Object.keys(r.headers).filter((h) => h.startsWith('access-control-'));
        expect(cors, `${method} ${path}`).toEqual([]);
      }
    }
  });
});
