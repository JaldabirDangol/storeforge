import { describe, expect, it } from 'vitest';
import {
  applyPriceToAll,
  buildProductCreate,
  emptyDraft,
  errorsFromApi,
  parseValues,
  syncVariants,
  type ProductDraft,
} from './product-draft';
import { formatPriceInput, parsePrice } from './money-input';

const option = (name: string, valuesText: string) => ({ key: name, name, valuesText });

describe('parsePrice and formatPriceInput', () => {
  it('turns typed major units into whole minor units without floats', () => {
    expect(parsePrice('1250', 'NPR')).toBe(125000);
    expect(parsePrice('1,250.5', 'NPR')).toBe(125050);
    expect(parsePrice('0.07', 'NPR')).toBe(7);
    expect(parsePrice('19.99', 'NPR')).toBe(1999);
  });
  it('refuses anything that is not a non-negative amount', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '1e3', '1.', '.5']) {
      expect(parsePrice(bad, 'NPR')).toBeNull();
    }
  });
  it('round-trips to the text shown in a field', () => {
    expect(formatPriceInput(125050, 'NPR')).toBe('1250.5');
    expect(formatPriceInput(125000, 'NPR')).toBe('1250');
    expect(formatPriceInput(7, 'NPR')).toBe('0.07');
    expect(formatPriceInput(0, 'NPR')).toBe('0');
  });
});

describe('parseValues', () => {
  it('trims, drops blanks and repeats', () => {
    expect(parseValues(' S, M ,,m, L ')).toEqual(['S', 'M', 'L']);
  });
});

describe('syncVariants', () => {
  it('builds every combination, first option slowest', () => {
    const rows = syncVariants([option('Size', 'S, M'), option('Colour', 'Red, Blue')], []);
    expect(rows.map((r) => Object.values(r.optionValues).join('/'))).toEqual([
      'S/Red',
      'S/Blue',
      'M/Red',
      'M/Blue',
    ]);
  });
  it('keeps what was typed for combinations that still exist', () => {
    const first = syncVariants([option('Size', 'S, M')], []);
    const typed = first.map((v, i) => ({ ...v, price: String(100 + i) }));
    const next = syncVariants([option('Size', 'M, L')], typed);
    expect(next.map((v) => [v.optionValues.Size, v.price])).toEqual([
      ['M', '101'],
      ['L', ''],
    ]);
  });
  it('keeps what was typed when an option is renamed or its name is being retyped', () => {
    const typed = applyPriceToAll(syncVariants([option('Size', 'S, M')], []), '5', '');
    const retyping = syncVariants([option('', 'S, M')], typed);
    const renamed = syncVariants([option('Fit', 'S, M')], retyping);
    expect(renamed.map((v) => [v.optionValues, v.price])).toEqual([
      [{ Fit: 'S' }, '5'],
      [{ Fit: 'M' }, '5'],
    ]);
  });
  it('gives a product without options its single row', () => {
    const rows = syncVariants(
      [],
      [{ optionValues: { Size: 'S' }, sku: 'A', price: '5', compareAt: '', cost: '' }],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ optionValues: {}, sku: 'A', price: '5' });
  });
  it('ignores an option that is not complete yet', () => {
    expect(syncVariants([option('Size', '')], [])).toHaveLength(1);
  });
});

describe('applyPriceToAll', () => {
  it('copies the price onto every row', () => {
    const rows = applyPriceToAll(syncVariants([option('Size', 'S, M')], []), '10', '12');
    expect(rows.every((r) => r.price === '10' && r.compareAt === '12')).toBe(true);
  });
});

function valid(): ProductDraft {
  const options = [option('Size', 'S, M')];
  return {
    ...emptyDraft(),
    title: ' Hemp bag ',
    options,
    variants: applyPriceToAll(syncVariants(options, []), '1250.50', ''),
  };
}

describe('buildProductCreate', () => {
  it('builds the request body in minor units', () => {
    const result = buildProductCreate(valid(), 'NPR');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body.title).toBe('Hemp bag');
    expect(result.body.slug).toBeUndefined();
    expect(result.body.options).toEqual([{ name: 'Size', values: ['S', 'M'] }]);
    expect(result.body.variants[0]).toEqual({
      sku: null,
      price: { amount: 125050, currency: 'NPR' },
      compareAtPrice: null,
      optionValues: { Size: 'S' },
    });
  });
  it('sends a cost price in minor units only when one is typed, and refuses a bad one', () => {
    const draft = valid();
    draft.variants[0] = { ...draft.variants[0]!, cost: '800.25' };
    const ok = buildProductCreate(draft, 'NPR');
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.body.variants[0]!.costPrice).toEqual({ amount: 80025, currency: 'NPR' });
    expect('costPrice' in ok.body.variants[1]!).toBe(false);
    draft.variants[1] = { ...draft.variants[1]!, cost: 'abc' };
    const bad = buildProductCreate(draft, 'NPR');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.variants[1]?.cost).toBeTruthy();
  });
  it('reports a missing title, a bad price and a compare-at price that is not higher', () => {
    const draft = valid();
    draft.title = '';
    draft.variants[0] = { ...draft.variants[0]!, price: '' };
    draft.variants[1] = { ...draft.variants[1]!, compareAt: '10' };
    const result = buildProductCreate(draft, 'NPR');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.title).toBeTruthy();
    expect(result.errors.variants[0]?.price).toBeTruthy();
    expect(result.errors.variants[1]?.compareAt).toBe('Must be higher than the price.');
  });
  it('refuses duplicate SKUs, duplicate options and bad slugs', () => {
    const draft = valid();
    draft.slug = 'Not A Slug';
    draft.variants = draft.variants.map((v) => ({ ...v, sku: 'BAG-1' }));
    draft.options = [option('Size', 'S, M'), option('size', 'X')];
    const result = buildProductCreate(draft, 'NPR');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.slug).toBeTruthy();
    expect(result.errors.variants[1]?.sku).toBe('Two variants have this SKU.');
    expect(result.errors.options[1]?.name).toBe('Two options have this name.');
  });
  it('refuses more than 100 variants', () => {
    const draft = valid();
    draft.variants = Array.from({ length: 101 }, () => draft.variants[0]!);
    const result = buildProductCreate(draft, 'NPR');
    expect(result.ok).toBe(false);
  });
});

describe('errorsFromApi', () => {
  it('maps API paths onto form fields', () => {
    const errors = errorsFromApi(
      { title: 'too_small', 'variants[2].price.amount': 'too_big', 'options[0].name': 'custom' },
      (code) => `msg:${code}`,
    );
    expect(errors.title).toBe('msg:too_small');
    expect(errors.variants[2]?.price).toBe('msg:too_big');
    expect(errors.options[0]?.name).toBe('msg:custom');
  });
});
