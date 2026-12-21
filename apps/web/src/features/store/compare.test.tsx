import type { StoreProduct } from '@storeforge/contracts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { COMPARE_LIMIT, compareSlugs, readCompare, toggleCompare } from './compare-client';
import { CompareView } from './compare-page';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const product = (slug: string, title: string, amount: number, material: string): StoreProduct => ({
  slug,
  title,
  description: null,
  seoTitle: null,
  seoDescription: null,
  images: [],
  brand: null,
  specifications: [{ name: 'Material', value: material }],
  video: null,
  options: [],
  variants: [
    {
      id: '00000000-0000-4000-8000-000000000000',
      values: [],
      price: { amount, currency: 'NPR' },
      compareAtPrice: null,
      inStock: true,
      left: null,
    },
  ],
  category: null,
  related: [],
  delivery: [],
  reviews: { summary: null, items: [] } as unknown as StoreProduct['reviews'],
});

describe('comparison', () => {
  it('keeps at most four products, once each', () => {
    expect(compareSlugs(['a', 'a', '../x', 3, 'b'])).toEqual(['a', 'b']);
    for (const slug of ['a', 'b', 'c', 'd']) expect(toggleCompare(slug)).toBe(true);
    expect(toggleCompare('e')).toBe(false);
    expect(readCompare()).toHaveLength(COMPARE_LIMIT);
    toggleCompare('a');
    expect(readCompare()).toEqual(['b', 'c', 'd']);
  });

  it('puts products side by side and removes one', async () => {
    const onRemove = vi.fn();
    render(
      <TestRouter
        ui={
          <CompareView
            products={[product('a', 'Shawl', 100, 'Wool'), product('b', 'Scarf', 200, 'Silk')]}
            onRemove={onRemove}
          />
        }
      />,
    );
    const row = (await screen.findByRole('rowheader', { name: 'Material' })).closest('tr')!;
    expect(row.textContent).toBe('MaterialWoolSilk');
    expect(screen.getAllByRole('columnheader')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Scarf' }));
    expect(onRemove).toHaveBeenCalledWith('b');
  });
});
