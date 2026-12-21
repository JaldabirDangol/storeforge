import { describe, expect, it } from 'vitest';
import { addressKey, phoneKey } from '../../src/modules/loyalty/checkout.js';
import {
  canRedeem,
  fraction,
  maxRedeemable,
  partOf,
  restOf,
} from '../../src/modules/loyalty/rules.js';

const rules = { pointValue: 100, minRedeemPoints: 10, maxRedeemPercent: 50 };

describe('points arithmetic', () => {
  it('caps by balance and by the share of the goods', () => {
    expect(maxRedeemable(1000, 10_000, rules)).toBe(50);
    expect(maxRedeemable(30, 10_000, rules)).toBe(30);
    expect(maxRedeemable(9, 10_000, rules)).toBe(0);
    expect(maxRedeemable(-5, 10_000, rules)).toBe(0);
    expect(canRedeem(51, 1000, 10_000, rules)).toBe(false);
    expect(canRedeem(9, 1000, 10_000, rules)).toBe(false);
    expect(canRedeem(10, 1000, 10_000, rules)).toBe(true);
  });

  it('splits a fraction without losing or making points', () => {
    const third = fraction(1, 3);
    expect(partOf(10, third)).toBe(3);
    expect(restOf(10, third)).toBe(6);
    expect(restOf(10, fraction(5, 3))).toBe(0);
    expect(partOf(10, fraction(1, 0))).toBe(0);
  });

  it('sees through spacing and punctuation', () => {
    expect(phoneKey('+977 984-1234567')).toBe(phoneKey('9841234567'));
    const address = { province: 'Bagmati', district: 'Kathmandu', municipality: 'Kathmandu' };
    expect(addressKey({ ...address, street: 'Ward 4, Baneshwor' })).toBe(
      addressKey({ ...address, street: 'ward-4  baneshwor' }),
    );
  });
});
