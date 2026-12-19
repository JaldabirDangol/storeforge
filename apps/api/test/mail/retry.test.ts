import { describe, expect, it } from 'vitest';
import { REDACTED } from '../../src/platform/logging/index.js';
import {
  DEFAULT_RETRY_POLICY,
  describeFailure,
  isPermanentFailure,
  nextAttemptAt,
  renderMail,
  retryDelayMs,
  secretsOf,
} from '../../src/platform/mail/index.js';

const policy = { maxAttempts: 5, baseDelayMs: 1_000, maxDelayMs: 10_000 };
const T0 = new Date('2026-12-19T10:00:00.000Z');

describe('retry backoff', () => {
  it('doubles from the base delay and stops at the cap', () => {
    const top = () => 1;
    expect([1, 2, 3, 4, 5, 6].map((n) => retryDelayMs(n, policy, top))).toEqual([
      1_000, 2_000, 4_000, 8_000, 10_000, 10_000,
    ]);
  });

  it('jitters between half and all of the delay', () => {
    expect(retryDelayMs(3, policy, () => 0)).toBe(2_000);
    expect(retryDelayMs(3, policy, () => 0.5)).toBe(3_000);
    expect(retryDelayMs(3, policy, () => 0.999_999)).toBe(4_000);
    // A broken random source cannot push the delay outside the range.
    expect(retryDelayMs(3, policy, () => 7)).toBe(4_000);
    expect(retryDelayMs(3, policy, () => -1)).toBe(2_000);
  });

  it('schedules the next attempt until the last one, then gives up', () => {
    expect(nextAttemptAt(1, false, T0, policy, () => 1)).toEqual(new Date(T0.getTime() + 1_000));
    expect(nextAttemptAt(4, false, T0, policy, () => 1)).toEqual(new Date(T0.getTime() + 8_000));
    expect(nextAttemptAt(5, false, T0, policy, () => 1)).toBeNull();
    expect(nextAttemptAt(9, false, T0, policy, () => 1)).toBeNull();
  });

  it('gives up at once on a permanent failure', () => {
    expect(nextAttemptAt(1, true, T0, policy)).toBeNull();
  });

  it('spreads the default policy over about an hour', () => {
    let total = 0;
    for (let n = 1; n < DEFAULT_RETRY_POLICY.maxAttempts; n += 1) {
      total += retryDelayMs(n, DEFAULT_RETRY_POLICY, () => 1);
    }
    expect(total).toBeGreaterThanOrEqual(60 * 60_000);
    expect(total).toBeLessThanOrEqual(2 * 60 * 60_000);
  });
});

describe('failure classification', () => {
  it('treats a refused recipient as permanent and everything else as worth retrying', () => {
    expect(isPermanentFailure({ code: 'EENVELOPE', responseCode: 550 })).toBe(true);
    expect(isPermanentFailure({ responseCode: 553, command: 'RCPT TO' })).toBe(true);
    expect(isPermanentFailure({ code: 'EENVELOPE', responseCode: 451 })).toBe(false);
    expect(isPermanentFailure({ code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN' })).toBe(
      false,
    );
    expect(isPermanentFailure({ code: 'ECONNECTION' })).toBe(false);
    expect(isPermanentFailure(new Error('socket hang up'))).toBe(false);
    expect(isPermanentFailure(undefined)).toBe(false);
  });
});

describe('failure redaction', () => {
  const payload = {
    to: 'erin.private@shop.test',
    url: 'https://admin.test/api/v1/auth/verify-email?token=eyJhbGciOi.secretpart&callbackURL=%2F',
  };

  it('cuts the address, the link and its token out of the error text', () => {
    const token = 'eyJhbGciOi.secretpart';
    const err = Object.assign(
      new Error(
        `550 5.1.1 <${payload.to}>: rejected while sending ${payload.url} (token ${token})`,
      ),
      { code: 'EENVELOPE', responseCode: 550 },
    );
    const text = describeFailure(err, secretsOf(payload));
    expect(text).not.toContain('erin.private');
    expect(text).not.toContain(token);
    expect(text).not.toContain('admin.test/api');
    expect(text).toContain(REDACTED);
    expect(text).toContain('550');
    expect(text).toContain('EENVELOPE');
  });

  it('also redacts other addresses, credentials and connection strings', () => {
    const text = describeFailure(
      new Error('login failed for someone@else.test password=hunter2 at postgres://app:pw@db/app'),
      [],
    );
    expect(text).not.toMatch(/someone@else|hunter2|:pw@/);
  });

  it('collects the invitation id from a path as a secret', () => {
    const id = '01a28cfa-e436-7455-877a-d300574c8d8f';
    expect(
      secretsOf({ to: 'a@b.test', url: `https://admin.test/accept-invitation/${id}` }),
    ).toContain(id);
  });

  it('caps the stored text', () => {
    expect(describeFailure(new Error('x'.repeat(5_000)), []).length).toBeLessThanOrEqual(500);
  });
});

describe('mail templates', () => {
  it('puts the link in the body and nothing from the business name in a second header line', () => {
    const mail = renderMail('invitation', {
      to: 'dave@shop.test',
      url: 'https://admin.test/accept-invitation/abc',
      businessName: 'Evil\r\nBcc: victim@else.test',
    });
    expect(mail.subject).toBe('You are invited to join Evil Bcc: victim@else.test');
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.text).toContain('https://admin.test/accept-invitation/abc');
  });

  it('renders verification and reset mail with their link lifetimes', () => {
    const verify = renderMail('verify-email', { to: 'a@b.test', url: 'https://x/v' });
    const reset = renderMail('reset-password', { to: 'a@b.test', url: 'https://x/r' });
    expect(verify.text).toContain('24 hours');
    expect(reset.text).toContain('1 hour');
  });
});
