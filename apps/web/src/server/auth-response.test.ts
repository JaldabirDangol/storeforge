// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  STAFF_AUTH_PATHS,
  invitationState,
  readAuthResponse,
  safeAdminRedirect,
  type Invitation,
} from './auth-response';
import { buildApiRequest } from './api';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

describe('readAuthResponse', () => {
  it('returns the body on success', async () => {
    expect(await readAuthResponse(json({ user: { id: 'u1' } }))).toEqual({
      ok: true,
      data: { user: { id: 'u1' } },
    });
    expect(await readAuthResponse(new Response(null, { status: 200 }))).toEqual({
      ok: true,
      data: null,
    });
  });

  it('keeps only the Better Auth code and the request id on failure', async () => {
    const result = await readAuthResponse(
      json({ code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }, 401, {
        'x-request-id': 'req_1',
      }),
    );
    expect(result).toEqual({
      ok: false,
      status: 401,
      code: 'INVALID_EMAIL_OR_PASSWORD',
      requestId: 'req_1',
    });
  });

  it('reads problem-details bodies and non-JSON errors', async () => {
    const problem = await readAuthResponse(
      json(
        { type: 'https://storeforge.dev/problems/forbidden-origin', status: 403, requestId: 'r2' },
        403,
      ),
    );
    expect(problem).toEqual({ ok: false, status: 403, code: 'forbidden-origin', requestId: 'r2' });
    const html = await readAuthResponse(new Response('<h1>Bad gateway</h1>', { status: 502 }));
    expect(html).toEqual({ ok: false, status: 502, code: 'HTTP_502' });
  });
});

describe('staff auth paths', () => {
  it('stay under /api/v1/auth and escape ids', () => {
    for (const path of Object.values(STAFF_AUTH_PATHS)) {
      const p = typeof path === 'function' ? path('a/b?c') : path;
      expect(p.startsWith('/api/v1/auth/')).toBe(true);
      expect(() => buildApiRequest(p, { baseUrl: 'http://api:3000' })).not.toThrow();
    }
    expect(STAFF_AUTH_PATHS.getInvitation('a/b?c')).toBe(
      '/api/v1/auth/organization/get-invitation?id=a%2Fb%3Fc',
    );
  });
});

describe('safeAdminRedirect', () => {
  it('allows dashboard paths only', () => {
    expect(safeAdminRedirect('/admin/orders?status=open')).toBe('/admin/orders?status=open');
    expect(safeAdminRedirect('https://evil.example/admin')).toBe('/admin');
    expect(safeAdminRedirect('//evil.example')).toBe('/admin');
    expect(safeAdminRedirect('/admin\\@evil')).toBe('/admin');
    expect(safeAdminRedirect('/')).toBe('/admin');
    expect(safeAdminRedirect(undefined)).toBe('/admin');
  });
});

describe('invitationState', () => {
  const base: Invitation = {
    id: 'i1',
    email: 'sita@example.com',
    role: 'manager',
    status: 'pending',
    expiresAt: '2026-12-20T00:00:00Z',
  };
  const now = new Date('2026-12-19T00:00:00Z');

  it('maps status and expiry to what the page shows', () => {
    expect(invitationState(base, now)).toBe('open');
    expect(invitationState({ ...base, expiresAt: '2026-12-18T00:00:00Z' }, now)).toBe('expired');
    expect(invitationState({ ...base, status: 'canceled' }, now)).toBe('cancelled');
    expect(invitationState({ ...base, status: 'accepted' }, now)).toBe('used');
  });
});
