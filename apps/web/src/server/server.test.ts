// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Route as HealthRoute } from '../routes/healthz';
import { DEFAULT_API_INTERNAL_URL, apiBaseUrl, buildApiRequest } from './api';
import { healthResponse } from './health';

describe('/healthz', () => {
  it('answers 200 "ok" as plain text', async () => {
    const res = healthResponse();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(await res.text()).toBe('ok');
  });

  it('is wired to the GET handler of the /healthz server route', async () => {
    const handlers = HealthRoute.options.server?.handlers;
    const get =
      typeof handlers === 'object' && handlers && 'GET' in handlers ? handlers.GET : undefined;
    expect(typeof get).toBe('function');
    const res = await (get as () => Response | Promise<Response>)();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });
});

describe('API helper', () => {
  it('reads the base URL from API_INTERNAL_URL with a local default', () => {
    expect(apiBaseUrl({})).toBe(DEFAULT_API_INTERNAL_URL);
    expect(apiBaseUrl({ API_INTERNAL_URL: 'http://api:3000/' })).toBe('http://api:3000');
  });

  it('forwards the cookie and asks for JSON', () => {
    const req = buildApiRequest('/api/v1/products?limit=20', {
      baseUrl: 'http://api:3000',
      cookie: '__Host-sf_session=abc',
    });
    expect(req.url).toBe('http://api:3000/api/v1/products?limit=20');
    expect(req.headers.get('cookie')).toBe('__Host-sf_session=abc');
    expect(req.headers.get('accept')).toBe('application/json');
  });

  it('sends no cookie header when the request had none', () => {
    const req = buildApiRequest('/api/v1/health', {
      baseUrl: 'http://api:3000',
      cookie: undefined,
    });
    expect(req.headers.has('cookie')).toBe(false);
  });

  it('refuses paths that could point at another host', () => {
    const opts = { baseUrl: 'http://api:3000' };
    expect(() => buildApiRequest('https://evil.example/x', opts)).toThrow(TypeError);
    expect(() => buildApiRequest('//evil.example/x', opts)).toThrow(TypeError);
    expect(() => buildApiRequest('api/v1/x', opts)).toThrow(TypeError);
  });
});
