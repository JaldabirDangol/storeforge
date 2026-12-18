import { describe, expect, it, vi } from 'vitest';
import { createApiClient, type ProblemDetails } from '../src/index.js';

function jsonResponse(body: unknown, status = 200, type = 'application/json'): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': type } });
}

describe('createApiClient', () => {
  it('calls /api/v1/health/live on the base URL and returns typed data', async () => {
    const fetch = vi.fn(async (_req: Request) => jsonResponse({ status: 'ok' }));
    const api = createApiClient({ baseUrl: 'https://admin.example.com/', fetch });

    const { data, error } = await api.GET('/api/v1/health/live');

    expect(fetch).toHaveBeenCalledTimes(1);
    const req = fetch.mock.calls[0]![0];
    expect(req.method).toBe('GET');
    expect(req.url).toBe('https://admin.example.com/api/v1/health/live');
    expect(error).toBeUndefined();
    const status: 'ok' | undefined = data?.status;
    expect(status).toBe('ok');
  });

  it('returns problem details as the error on a 503', async () => {
    const problem: ProblemDetails = {
      type: 'about:blank',
      title: 'Service not ready',
      status: 503,
      code: 'NOT_READY',
      requestId: 'req-12345678',
    };
    const fetch = vi.fn(async () => jsonResponse(problem, 503, 'application/problem+json'));
    const api = createApiClient({ baseUrl: 'https://admin.example.com', fetch });

    const { data, error, response } = await api.GET('/api/v1/health/ready');

    expect(response.status).toBe(503);
    expect(data).toBeUndefined();
    expect(error).toEqual(problem);
  });
});
