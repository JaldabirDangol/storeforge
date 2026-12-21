// @vitest-environment jsdom
import { afterAll, describe, expect, it, vi } from 'vitest';
import { configFromEnv } from '../../server/monitoring';

const DSN = 'https://publickey@errors.example.com/3';

describe('browser error reporting', () => {
  afterAll(() => vi.unstubAllGlobals());

  it('is off without a valid DSN', () => {
    expect(configFromEnv({})).toBeNull();
    expect(configFromEnv({ SENTRY_DSN: 'nope' })).toBeNull();
    expect(configFromEnv({ SENTRY_DSN: DSN, NODE_ENV: 'production' })).toEqual({
      dsn: DSN,
      environment: 'production',
    });
  });

  it('reports window errors without cookies, referrer or query strings', async () => {
    const fetch = vi.fn<(url: string, init: Record<string, string>) => Promise<unknown>>(
      async () => ({ status: 200, headers: { get: () => null } }),
    );
    vi.stubGlobal('fetch', fetch);
    vi.doMock('../../server/monitoring', () => ({
      readReportingContent: () => JSON.stringify({ dsn: DSN }),
    }));
    const { initBrowserMonitoring } = await import('./browser');
    window.history.replaceState(null, '', '/checkout?phone=9841234567');
    initBrowserMonitoring();
    window.dispatchEvent(
      new ErrorEvent('error', { error: new Error('bad sita@example.com 9841234567') }),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    const init = fetch.mock.calls[0]![1];
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(init.body).toContain('"transaction":"/checkout"');
    expect(init.body).not.toContain('9841234567');
    expect(init.body).not.toContain('sita@');
  });
});
