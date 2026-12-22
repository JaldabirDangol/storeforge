// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { keepReferralCode, keptReferralCode, forgetReferralCode } from './referral-code';

describe('referral links', () => {
  beforeEach(() => forgetReferralCode());

  it('keeps a well-formed code and nothing else', () => {
    keepReferralCode('?ref=abcd2345');
    expect(keptReferralCode()).toBe('ABCD2345');
    keepReferralCode('?ref=%3Cscript%3E');
    keepReferralCode('?q=1');
    expect(keptReferralCode()).toBe('ABCD2345');
  });
});
