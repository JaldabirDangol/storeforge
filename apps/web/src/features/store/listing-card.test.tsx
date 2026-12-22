import type { StoreListingCard } from '@storeforge/contracts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { ListingCard } from './listing-card';

afterEach(cleanup);

const base: StoreListingCard = {
  slug: 'thing',
  title: 'Thing',
  priceFrom: { amount: 100_00, currency: 'NPR' },
  priceVaries: false,
  compareAtPrice: null,
  inStock: true,
  image: null,
  brand: null,
  subcategory: 'Footwear',
  summary: 'Hand stitched in Patan.',
  options: [],
  quickAddVariantId: null,
  rating: null,
};

async function show(card: Partial<StoreListingCard>) {
  render(<TestRouter ui={<ListingCard card={{ ...base, ...card }} eager={false} />} />);
  await screen.findByRole('heading', { name: 'Thing' });
}

describe('listing card details', () => {
  it('shows the category and the description when there are no options', async () => {
    await show({});
    expect(screen.getByText('Footwear')).toBeTruthy();
    expect(screen.getByText('Hand stitched in Patan.')).toBeTruthy();
  });

  it('names whatever options the product has, instead of the description', async () => {
    await show({
      options: [
        { name: 'Storage', values: ['64 GB', '128 GB'] },
        { name: 'Size', values: ['38', '39', '40', '41', '42', '43'] },
      ],
    });
    expect(screen.getByText('Storage: 64 GB, 128 GB')).toBeTruthy();
    expect(screen.getByText('Size: 38, 39, 40, 41 +2')).toBeTruthy();
    expect(screen.queryByText('Hand stitched in Patan.')).toBeNull();
  });

  it('draws colours as swatches, or lists them when one has no known colour', async () => {
    await show({ options: [{ name: 'Colour', values: ['Navy', 'Deep Indigo'] }] });
    expect(screen.getByRole('button', { name: 'Deep Indigo' })).toBeTruthy();
    cleanup();
    await show({ options: [{ name: 'Colour', values: ['Navy', 'Oatmeal'] }] });
    expect(screen.queryByRole('button', { name: 'Navy' })).toBeNull();
    expect(screen.getByText('Colour: Navy, Oatmeal')).toBeTruthy();
  });
});

describe('listing card offers', () => {
  it('states conditional offers without touching the price', async () => {
    await show({
      deals: [
        { kind: 'buy_x_get_y', name: 'Third free', text: 'Buy 2, get 1 free' },
        { kind: 'quantity_tier', name: 'Multi-buy', text: 'Buy 3+, save 10%' },
      ],
    });
    expect(screen.getByText('Buy 2, get 1 free')).toBeTruthy();
    expect(screen.getByText('Buy 3+, save 10%')).toBeTruthy();
    expect(screen.queryByText(/% off/)).toBeNull();
    expect(screen.getByText(/100/)).toBeTruthy();
  });
});

describe('listing card actions', () => {
  it('saves to the wishlist and takes it off again', async () => {
    localStorage.clear();
    await show({});
    const heart = screen.getByRole('button', { name: 'Save Thing to wishlist' });
    expect(heart.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(heart);
    expect(heart.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('storeforge.wishlist')).toBe('["thing"]');
    fireEvent.click(heart);
    expect(localStorage.getItem('storeforge.wishlist')).toBe('[]');
  });

  it('adds a single version straight to the bag, and sends others to the product page', async () => {
    await show({ quickAddVariantId: '0198f000-0000-7000-8000-000000000001' });
    expect(screen.getByRole('button', { name: 'Add Thing to bag' })).toBeTruthy();
    cleanup();
    await show({});
    const link = screen.getByRole('link', { name: 'Choose options for Thing' });
    expect(link.getAttribute('href')).toBe('/p/thing');
  });
});
