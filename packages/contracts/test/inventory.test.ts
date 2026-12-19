import { describe, expect, it } from 'vitest';
import { StockAdjust, StockListQuery } from '../src/index.js';

describe('StockAdjust', () => {
  it('takes exactly one of delta and quantity, and a staff reason', () => {
    expect(StockAdjust.safeParse({ delta: 5, reason: 'received' }).success).toBe(true);
    expect(StockAdjust.safeParse({ delta: -2, reason: 'damaged', note: 'Dropped' }).success).toBe(
      true,
    );
    expect(StockAdjust.safeParse({ quantity: 0, reason: 'recount' }).success).toBe(true);
    for (const bad of [
      { reason: 'received' },
      { delta: 1, quantity: 1, reason: 'received' },
      { delta: 0, reason: 'received' },
      { delta: 1.5, reason: 'received' },
      { delta: 1_000_000_001, reason: 'received' },
      { quantity: -1, reason: 'recount' },
      { delta: 1, reason: 'order_placed' },
      { delta: 1, reason: 'received', note: '   ' },
      { delta: 1 },
    ]) {
      expect(StockAdjust.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('StockListQuery', () => {
  it('coerces the limit and rejects a non-uuid product id', () => {
    expect(StockListQuery.parse({ limit: '10' }).limit).toBe(10);
    expect(StockListQuery.safeParse({ productId: 'nope' }).success).toBe(false);
  });
});
