import { describe, expect, it } from 'vitest';
import {
  discountStatus,
  evaluateDiscount,
  type DiscountRules,
} from '../../src/modules/discounts/evaluate.js';

const now = new Date('2026-12-19T12:00:00.000Z');
const at = (offsetMs: number) => new Date(now.getTime() + offsetMs);

const rules = (over: Partial<DiscountRules> = {}): DiscountRules => ({
  type: 'percent',
  percentOff: 10,
  amountOff: null,
  currency: 'NPR',
  minOrderAmount: null,
  startsAt: null,
  endsAt: null,
  usageLimit: null,
  usedCount: 0,
  active: true,
  ...over,
});
const fixed = (amountOff: number) => rules({ type: 'fixed', percentOff: null, amountOff });
const off = (r: DiscountRules, subtotal: number, currency = 'NPR') =>
  evaluateDiscount(r, { subtotal, currency }, now);

describe('evaluateDiscount amounts', () => {
  it('takes a percentage, rounded down to a whole minor unit', () => {
    expect(off(rules(), 250_000)).toEqual({ ok: true, amount: 25_000 });
    expect(off(rules({ percentOff: 15 }), 999)).toEqual({ ok: true, amount: 149 });
    expect(off(rules({ percentOff: 100 }), 999)).toEqual({ ok: true, amount: 999 });
  });

  it('stays exact for amounts whose product passes the safe integer range', () => {
    const subtotal = Number.MAX_SAFE_INTEGER;
    expect(off(rules({ percentOff: 99 }), subtotal)).toEqual({
      ok: true,
      amount: Number((BigInt(subtotal) * 99n) / 100n),
    });
  });

  it('takes a fixed amount, never more than the subtotal', () => {
    expect(off(fixed(5_000), 250_000)).toEqual({ ok: true, amount: 5_000 });
    expect(off(fixed(5_000), 3_000)).toEqual({ ok: true, amount: 3_000 });
  });

  it('refuses when nothing would come off', () => {
    expect(off(rules({ percentOff: 1 }), 99)).toEqual({ ok: false, reason: 'nothing_to_discount' });
    expect(off(fixed(5_000), 0)).toEqual({ ok: false, reason: 'nothing_to_discount' });
  });

  it('rejects a subtotal that is not a non-negative whole number', () => {
    for (const subtotal of [-1, 1.5, Number.NaN]) {
      expect(() => off(rules(), subtotal)).toThrow(RangeError);
    }
  });
});

describe('evaluateDiscount conditions', () => {
  it('needs the minimum order, inclusive', () => {
    const r = rules({ minOrderAmount: 100_000 });
    expect(off(r, 99_999)).toEqual({ ok: false, reason: 'below_minimum' });
    expect(off(r, 100_000)).toEqual({ ok: true, amount: 10_000 });
  });

  it('works from startsAt up to but not including endsAt', () => {
    expect(off(rules({ startsAt: at(1) }), 1000)).toEqual({ ok: false, reason: 'not_started' });
    expect(off(rules({ startsAt: now }), 1000).ok).toBe(true);
    expect(off(rules({ endsAt: at(1) }), 1000).ok).toBe(true);
    expect(off(rules({ endsAt: now }), 1000)).toEqual({ ok: false, reason: 'expired' });
  });

  it('stops at the usage limit, when disabled, and in another currency', () => {
    expect(off(rules({ usageLimit: 2, usedCount: 1 }), 1000).ok).toBe(true);
    expect(off(rules({ usageLimit: 2, usedCount: 2 }), 1000)).toEqual({
      ok: false,
      reason: 'used_up',
    });
    expect(off(rules({ active: false }), 1000)).toEqual({ ok: false, reason: 'disabled' });
    expect(off(rules(), 1000, 'USD')).toEqual({ ok: false, reason: 'currency_mismatch' });
  });

  it('reports the status a list shows', () => {
    expect(discountStatus(rules(), now)).toBe('active');
    expect(discountStatus(rules({ startsAt: at(1000) }), now)).toBe('scheduled');
    expect(discountStatus(rules({ endsAt: at(-1) }), now)).toBe('expired');
    expect(discountStatus(rules({ usageLimit: 1, usedCount: 1 }), now)).toBe('used_up');
    expect(discountStatus(rules({ active: false, endsAt: at(-1) }), now)).toBe('disabled');
  });
});
