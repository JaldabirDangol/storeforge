import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  connectSources,
  createReporter,
  parseDsn,
  parseStack,
  scrubPath,
  scrubText,
} from '../src/monitoring.js';

const DSN = 'https://publickey@errors.example.com/42';

describe('parseDsn', () => {
  it('derives the envelope endpoint and the origin', () => {
    expect(parseDsn(DSN)).toEqual({
      url: 'https://errors.example.com/api/42/envelope/?sentry_key=publickey&sentry_version=7&sentry_client=storeforge/1.0',
      origin: 'https://errors.example.com',
    });
    expect(parseDsn('http://k@host:9000/sentry/7')?.url).toContain(
      'http://host:9000/sentry/api/7/envelope/?',
    );
  });

  it('is off for unset or wrong values', () => {
    for (const bad of [undefined, '', 'nonsense', 'https://errors.example.com/1', 'ftp://k@h/1']) {
      expect(parseDsn(bad)).toBeNull();
    }
  });
});

describe('connectSources', () => {
  it('adds only the origin of a valid DSN', () => {
    expect(connectSources(undefined)).toBe("'self'");
    expect(connectSources('garbage; script-src *')).toBe("'self'");
    expect(connectSources(DSN)).toBe("'self' https://errors.example.com");
  });
});

describe('scrubbing', () => {
  it('removes addresses, numbers, tokens, ids and input quoted by errors', () => {
    const out = scrubText(
      'user sita@example.com phone 9841234567 (+977 984-1234567) ' +
        'token=abc123secretvalue Bearer eyJhbGciOi.eyJzdWIi.sig ' +
        'order 01900000-0000-7000-8000-000000000000 at postgres://app:hunter2@db/x ' +
        'for "Sita Sharma, Baneshwor" /reset?code=998877',
    );
    for (const secret of [
      'sita@',
      '9841234567',
      '984-1234567',
      'abc123secretvalue',
      'eyJ',
      '01900000',
      'hunter2',
      'Sita',
      '998877',
    ]) {
      expect(out).not.toContain(secret);
    }
  });

  it('keeps identifiers that make a message useful', () => {
    expect(scrubText("Cannot read properties of undefined (reading 'name')")).toContain("'name'");
    expect(scrubText('invalid input: "Ram"', { everyQuote: true })).not.toContain('Ram');
  });

  it('drops the statement and values of a failed query', () => {
    expect(
      scrubText('Failed query: insert into customer values ($1)\nparams: Sita,Baneshwor'),
    ).toBe('Failed query (statement and values removed)');
  });

  it('cleans paths', () => {
    expect(scrubPath('/admin/accept-invitation/abc?x=1#y')).toBe('/admin/accept-invitation/:id');
    expect(scrubPath('/orders/01900000-0000-7000-8000-000000000000?token=1')).toBe('/orders/:id');
    expect(scrubPath('/p/blue-cotton-shirt-summer-edition')).toBe(
      '/p/blue-cotton-shirt-summer-edition',
    );
  });

  it('reads V8 and Gecko frames without the message', () => {
    const v8 = parseStack(
      'Error: boom at x:1:2\n    at save (/srv/app/apps/api/dist/a.js:10:5)\n    at node:internal/x:1:1',
      'boom at x:1:2',
    );
    expect(v8.at(-1)).toEqual({
      filename: 'apps/api/dist/a.js',
      function: 'save',
      lineno: 10,
      colno: 5,
      in_app: true,
    });
    expect(parseStack('go@https://shop.test/assets/a.js?v=1:3:9')[0]).toMatchObject({
      filename: 'https://shop.test/assets/a.js',
      function: 'go',
      lineno: 3,
    });
  });
});

describe('createReporter', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stub = (status = 200) => {
    const fetch = vi.fn<(url: string, init: { body: string }) => Promise<unknown>>(async () => ({
      status,
      headers: { get: () => '120' },
    }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('does nothing without a DSN', async () => {
    const fetch = stub();
    const reporter = createReporter({ dsn: undefined, runtime: 'api' });
    reporter.capture(new Error('x'));
    await reporter.flush(10);
    expect(reporter.enabled).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends one envelope with a scrubbed event and nothing else', async () => {
    const fetch = stub();
    const reporter = createReporter({ dsn: DSN, runtime: 'api', release: '1.2.3' });
    const error = new Error('no customer for sita@example.com', {
      cause: new TypeError('नेपाल 9841234567'),
    });
    reporter.capture(error, { tags: { requestId: 'r1' }, transaction: '/x?email=a@b.co' });
    await reporter.flush(100);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toContain('/api/42/envelope/');
    const [header, item, payload] = init.body.split('\n');
    const event = JSON.parse(payload!) as Record<string, unknown>;
    expect(JSON.parse(header!).event_id).toBe(event.event_id);
    expect(JSON.parse(item!)).toEqual({ type: 'event', length: Buffer.byteLength(payload!) });
    expect(event).toMatchObject({
      release: '1.2.3',
      transaction: '/x',
      tags: { runtime: 'api', requestId: 'r1' },
    });
    expect(init.body).not.toContain('sita@');
    expect(init.body).not.toContain('9841234567');
    expect(event).not.toHaveProperty('user');
    expect(event).not.toHaveProperty('request');
  });

  it('caps events per minute and backs off when told to', async () => {
    let fetch = stub();
    const capped = createReporter({ dsn: DSN, runtime: 'api', maxPerMinute: 2 });
    for (let i = 0; i < 5; i += 1) capped.capture(new Error('x'));
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch = stub(429);
    const limited = createReporter({ dsn: DSN, runtime: 'api' });
    limited.capture(new Error('x'));
    await limited.flush(100);
    limited.capture(new Error('y'));
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
