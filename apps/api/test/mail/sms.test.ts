import { normalizeNepaliMobile } from '@storeforge/contracts';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, loadWorkerConfig } from '../../src/platform/config/index.js';
import { createLogSender, createSparrowSender, renderSms } from '../../src/platform/sms/index.js';

describe('Nepali mobile numbers', () => {
  it('are normalised to +977, and nothing else is accepted', () => {
    for (const value of [
      '9841234567',
      '+977 984-1234567',
      '9779841234567',
      '009779841234567',
      ' (984) 123 4567 ',
    ]) {
      expect(normalizeNepaliMobile(value)).toBe('+9779841234567');
    }
    expect(normalizeNepaliMobile('9741234567')).toBe('+9779741234567');
    for (const value of [
      '',
      '+9198412345678',
      '+9841234567',
      '014412345',
      '984123456',
      '98412345678',
      '9541234567',
      '984123456a',
      '9841234567,9841234568',
    ]) {
      expect(normalizeNepaliMobile(value), value).toBeNull();
    }
  });
});

describe('Sparrow SMS', () => {
  const settings = { token: 'tok-secret', from: 'Demo', url: 'https://api.sparrowsms.com/v2/' };
  function sender(status: number, body: unknown) {
    const calls: { url: string; init: RequestInit }[] = [];
    const send = createSparrowSender(settings, {
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(body), { status });
      }) as typeof fetch,
    });
    return { send, calls };
  }
  const message = { to: '+9779841234567', text: 'hello' };

  it('posts the documented fields, with a 10-digit number', async () => {
    const { send, calls } = sender(200, { count: 1, response_code: 200 });
    await send.send(message);
    expect(calls[0]!.url).toBe('https://api.sparrowsms.com/v2/sms/');
    expect(calls[0]!.init.method).toBe('POST');
    expect(Object.fromEntries(calls[0]!.init.body as URLSearchParams)).toEqual({
      token: 'tok-secret',
      from: 'Demo',
      to: '9841234567',
      text: 'hello',
    });
  });

  it('fails on a refusal, permanently only when the message itself is refused', async () => {
    for (const [code, permanent] of [
      [1002, false],
      [1013, false],
      [1007, true],
      [1011, true],
    ] as const) {
      const { send } = sender(403, { response_code: code, response: 'x' });
      await expect(send.send(message)).rejects.toMatchObject({ name: 'SmsError', permanent });
    }
    await expect(sender(200, 'not json at all').send.send(message)).rejects.toThrow('sparrow');
  });
});

describe('message texts', () => {
  it('stay ASCII and short whatever the store is called', () => {
    const { text } = renderSms('sms-order', {
      to: '+9779841234567',
      businessName: 'हिमाल Himal Handicrafts and Household Supplies',
      orderSms: { number: 1001, event: 'shipped', courier: 'Upaya', trackingNumber: 'T-1' },
    });
    expect(text).toBe(
      'Himal Handicrafts and Househol: order #1001 has been shipped by Upaya. Tracking: T-1.',
    );
    expect(text.length).toBeLessThanOrEqual(160);
  });

  it('are written to the log by the log driver, with the number cut', async () => {
    const lines: unknown[] = [];
    await createLogSender({ log: (line: unknown) => void lines.push(line) }).send({
      to: '+9779841234567',
      text: '123456 is your code',
    });
    expect(JSON.stringify(lines)).toContain('123456');
    expect(JSON.stringify(lines)).not.toContain('9841234567');
  });
});

describe('settings', () => {
  const api = {
    DATABASE_URL: 'postgres://u:p@db/x',
    ADMIN_HOST: 'admin.example.com',
    STORE_HOST: 'shop.example.com',
    BETTER_AUTH_SECRET: 'x'.repeat(32),
  };
  const worker = { DATABASE_URL: 'postgres://u:p@db/x' };

  it('leave text messages off when unset or empty', () => {
    expect(loadConfig({ ...api, SMS_DRIVER: '' }).sms).toBeUndefined();
    expect(loadWorkerConfig(worker).sms).toBeUndefined();
  });

  it('need the token and sender for Sparrow, in the worker only', () => {
    expect(loadConfig({ ...api, SMS_DRIVER: 'sparrow' }).sms).toEqual({
      driver: 'sparrow',
      hourlyLimit: 100,
      dailyLimit: 500,
    });
    expect(() => loadWorkerConfig({ ...worker, SMS_DRIVER: 'sparrow' })).toThrow(ConfigError);
    expect(
      loadWorkerConfig({
        ...worker,
        SMS_DRIVER: 'sparrow',
        SPARROW_SMS_TOKEN: 't',
        SPARROW_SMS_FROM: 'Demo',
      }).sms,
    ).toMatchObject({ url: 'https://api.sparrowsms.com/v2' });
  });

  it('refuse the log driver in production', () => {
    expect(() => loadConfig({ ...api, NODE_ENV: 'production', SMS_DRIVER: 'log' })).toThrow(
      ConfigError,
    );
  });
});
