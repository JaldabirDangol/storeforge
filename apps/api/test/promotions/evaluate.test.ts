import { describe, expect, it } from 'vitest';
import type { PromotionInput } from '@storeforge/contracts';
import {
  applyOffers,
  deduct,
  distribute,
  unitOffer,
  type PriceLine,
  type Rule,
} from '../../src/modules/promotions/evaluate.js';
import { paidPerLine } from '../../src/modules/returns/amounts.js';

const npr = (amount: number) => ({ amount, currency: 'NPR' });
const base = { active: true, startsAt: null, endsAt: null, perCustomerLimit: null };
const rule = (
  id: string,
  settings: Record<string, unknown>,
  remaining: number | null = null,
): Rule => ({
  id,
  remaining,
  settings: { ...base, name: id, ...settings } as PromotionInput,
});
const percent = (percentOff: number) => ({ type: 'percent', percentOff });
const all = { type: 'all' };
const line = (
  productId: string,
  unitPrice: number,
  quantity = 1,
  extra: Partial<PriceLine> = {},
) => ({
  productId,
  unitPrice,
  quantity,
  brand: null,
  categoryIds: [],
  ...extra,
});
const discounts = (lines: PriceLine[], rules: Rule[]) =>
  applyOffers(lines, rules).lines.map((l) => l.discount);
const flash = (percentOff: number, remaining: number | null = null, target: unknown = all) =>
  rule('flash', { kind: 'flash_sale', target, value: percent(percentOff) }, remaining);

describe('item offers', () => {
  it('gives each line its best single offer, never two', () => {
    const rules = [
      flash(10),
      rule('brand', {
        kind: 'product_discount',
        target: { type: 'brands', brands: ['Acme'] },
        value: percent(30),
      }),
    ];
    expect(discounts([line('a', 1000, 1, { brand: 'acme' }), line('b', 999)], rules)).toEqual([
      300, 99,
    ]);
  });

  it('targets categories and caps a fixed amount at the price', () => {
    const rules = [
      rule('c', {
        kind: 'product_discount',
        target: { type: 'categories', categoryIds: ['cat'] },
        value: { type: 'fixed', amountOff: npr(500) },
      }),
    ];
    expect(discounts([line('a', 300, 2, { categoryIds: ['cat'] }), line('b', 300)], rules)).toEqual(
      [600, 0],
    );
  });

  it('sells only what a flash sale has left, across lines', () => {
    const priced = applyOffers([line('a', 1000, 3), line('b', 100, 2)], [flash(50, 4)]);
    expect(priced.lines.map((l) => l.discount)).toEqual([1500, 50]);
    expect(priced.applied).toMatchObject([{ amount: 1550, units: 4 }]);
  });

  it('applies quantity tiers over all matching lines', () => {
    const tiers = rule('tier', {
      kind: 'quantity_tier',
      target: all,
      tiers: [
        { minQuantity: 3, percentOff: 10 },
        { minQuantity: 5, percentOff: 20 },
      ],
    });
    expect(discounts([line('a', 100, 2)], [tiers])).toEqual([0]);
    expect(discounts([line('a', 100, 2), line('b', 200)], [tiers])).toEqual([20, 20]);
    expect(discounts([line('a', 100, 4), line('b', 200)], [tiers])).toEqual([80, 40]);
  });

  it('gives the cheaper units of buy X get Y, spread over the units that earned it', () => {
    const bxgy = rule('bxgy', {
      kind: 'buy_x_get_y',
      target: all,
      buyQuantity: 2,
      getQuantity: 1,
      percentOff: 100,
    });
    expect(discounts([line('a', 100, 3)], [bxgy])).toEqual([100]);
    expect(discounts([line('a', 100, 2)], [bxgy])).toEqual([0]);
    const mixed = discounts([line('a', 300, 2), line('b', 150)], [bxgy]);
    expect(mixed[0]! + mixed[1]!).toBe(150);
    expect(mixed).toEqual([120, 30]);
  });

  it('prices complete bundles and leaves the rest', () => {
    const bundle = rule('bundle', {
      kind: 'bundle',
      items: [
        { productId: 'a', quantity: 1 },
        { productId: 'b', quantity: 2 },
      ],
      price: npr(500),
    });
    const priced = applyOffers([line('a', 400, 2), line('b', 100, 3)], [bundle]);
    expect(priced.applied[0]!.amount).toBe(100);
    expect(discounts([line('a', 400)], [bundle])).toEqual([0]);
  });

  it('uses a multi-line offer only when it beats the single offers together', () => {
    const bxgy = rule('bxgy', {
      kind: 'buy_x_get_y',
      target: all,
      buyQuantity: 1,
      getQuantity: 1,
      percentOff: 100,
    });
    const lines = [line('a', 1000), line('b', 100)];
    expect(applyOffers(lines, [bxgy, flash(50)]).applied.map((a) => a.id)).toEqual(['flash']);
    expect(applyOffers(lines, [bxgy, flash(5)]).applied.map((a) => a.id)).toEqual(['bxgy']);
  });
});

describe('order offers, delivery and codes', () => {
  const spend = (min: number, percentOff: number, id = `spend-${percentOff}`) =>
    rule(id, { kind: 'order_discount', minimumSubtotal: npr(min), value: percent(percentOff) });
  const free = rule('free', { kind: 'free_shipping', minimumSubtotal: npr(800) });

  it('takes the largest order discount after item offers, then judges free delivery', () => {
    const priced = applyOffers(
      [line('a', 1000)],
      [flash(10), spend(900, 5), spend(901, 50), spend(100, 3), free],
    );
    // 900 after the sale: the 50% offer needs 901, so 5% of 900.
    expect(priced.lines[0]!.discount).toBe(145);
    expect(priced.freeShipping).toEqual({ id: 'free', name: 'free' });
    expect(applyOffers([line('a', 799)], [free]).freeShipping).toBeNull();
  });

  it('spreads order-level amounts exactly and never below zero', () => {
    const priced = applyOffers([line('a', 333), line('b', 667)], []);
    deduct(priced, { kind: 'code', id: null, name: 'X', amount: 100 });
    deduct(priced, { kind: 'points', id: null, name: 'P', amount: 5000 });
    expect(priced.lines.map((l) => l.discount)).toEqual([333, 667]);
    expect(priced.applied.map((a) => a.amount)).toEqual([100, 900]);
    expect(distribute(100, [1, 1, 1])).toEqual([33, 33, 34]);
  });

  it('prices a single unit for listings from sales and product discounts only', () => {
    const tier = rule('t', {
      kind: 'quantity_tier',
      target: all,
      tiers: [{ minQuantity: 2, percentOff: 90 }],
    });
    expect(unitOffer(line('a', 1000), [tier, flash(25)])?.price).toBe(750);
    expect(unitOffer(line('a', 1000), [flash(25, 0), tier])).toBeNull();
  });

  it('refunds a returned line by its own recorded share', () => {
    const lines = [
      { id: 'a', lineTotal: 1000, quantity: 1, discountAmount: 500 },
      { id: 'b', lineTotal: 1000, quantity: 1, discountAmount: 0 },
    ];
    expect([...paidPerLine(lines, 500).values()]).toEqual([500, 1000]);
  });
});
