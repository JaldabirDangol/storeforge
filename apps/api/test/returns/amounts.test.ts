import { describe, expect, it } from 'vitest';
import { paidPerLine, refundCap, unitsValue } from '../../src/modules/returns/amounts.js';

describe('what returned units are worth', () => {
  const lines = [
    { id: 'a', lineTotal: 1000, quantity: 3 },
    { id: 'b', lineTotal: 1000, quantity: 1 },
    { id: 'c', lineTotal: 1000, quantity: 7 },
  ];

  it('shares the discount so that the lines add up to what was paid', () => {
    const paid = paidPerLine(lines, 1000);
    expect([...paid.values()].reduce((a, b) => a + b, 0)).toBe(2000);
    expect([...paidPerLine(lines, 0).values()]).toEqual([1000, 1000, 1000]);
    expect([...paidPerLine(lines, 3000).values()]).toEqual([0, 0, 0]);
  });

  it('adds up to the line over several returns, without creating a paisa', () => {
    const parts = [0, 1, 2].map((before) => unitsValue(667, 3, before, 1));
    expect(parts.reduce((a, b) => a + b, 0)).toBe(667);
    expect(unitsValue(667, 3, 0, 3)).toBe(667);
  });

  it('caps a refund at the items, the delivery once, and what is left of the payment', () => {
    const base = { paid: 2100, delivery: 100 };
    expect(refundCap({ ...base, itemsAmount: 1000, earlier: [] })).toBe(1100);
    // The first refund included the delivery charge: the second cannot.
    const earlier = [{ amount: 1100, itemsAmount: 1000 }];
    expect(refundCap({ ...base, itemsAmount: 1000, earlier })).toBe(1000);
    expect(refundCap({ ...base, itemsAmount: 5000, earlier })).toBe(1000);
    expect(refundCap({ ...base, paid: 0, itemsAmount: 1000, earlier: [] })).toBe(0);
  });
});
