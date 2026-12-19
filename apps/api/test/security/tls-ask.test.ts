/**
 * SEC-HDR-04 (docs/security/review-phase2.md, H2): Caddy asks `/internal/tls/ask` before it
 * requests a certificate for a store host. Only a verified store host of this install gets 200,
 * and only a caller on the internal hop is answered at all.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { AuthTestEnv } from '../support/auth.js';

const env = new AuthTestEnv();
const single = new AuthTestEnv();

/** As Caddy calls it: straight to the api container, no forwarding headers. */
const ask = (e: AuthTestEnv, domain: string | undefined, headers: Record<string, string> = {}) => {
  let req = request(e.app.getHttpServer()).get('/internal/tls/ask').set('Host', 'api:3000');
  if (domain !== undefined) req = req.query({ domain });
  for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
  return req;
};

async function addHost(e: AuthTestEnv, tenantId: string, host: string, verified: boolean) {
  await e.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, $2, case when $3 then now() end)
     on conflict do nothing`,
    [tenantId, host, verified],
  );
}

beforeAll(async () => {
  await env.start('multi');
  const owner = await env.createOwner('owner@tls.test', 'TLS shop');
  await addHost(env, owner.businessId, 'verified.example.org', true);
  await addHost(env, owner.businessId, 'pending.example.org', false);
  await addHost(env, owner.businessId, 'admin.test.example', true);
  await single.start('single');
  const one = await single.createOwner('owner@tls1.test', 'One shop');
  await addHost(single, one.businessId, 'shop.test.example', true);
  await addHost(single, one.businessId, 'second.example.org', true);
}, 120_000);

afterAll(async () => {
  await env.stop();
  await single.stop();
});

describe('SEC-TEN-05 SEC-HDR-04 /internal/tls/ask', () => {
  it('approves a verified store host', async () => {
    expect((await ask(env, 'verified.example.org')).status).toBe(200);
    expect((await ask(env, 'Verified.Example.org')).status).toBe(200);
  });

  it('refuses unknown, unverified, dashboard and malformed names', async () => {
    for (const domain of [
      'unknown.example.org',
      'pending.example.org',
      'admin.test.example',
      'bad domain',
      'a\u0000b',
      '',
      undefined,
    ]) {
      expect((await ask(env, domain)).status).toBe(404);
    }
    expect((await ask(env, 'x')).status).toBe(404);
  });

  it('approves only STORE_HOST in a single-store install', async () => {
    expect((await ask(single, 'shop.test.example')).status).toBe(200);
    expect((await ask(single, 'second.example.org')).status).toBe(404);
  });

  it('does not answer a request that came through a proxy', async () => {
    for (const header of [
      'X-Forwarded-For',
      'X-Forwarded-Host',
      'X-Forwarded-Proto',
      'Forwarded',
    ]) {
      const r = await ask(env, 'verified.example.org', { [header]: '203.0.113.5' });
      expect(r.status).toBe(404);
    }
  });
});
