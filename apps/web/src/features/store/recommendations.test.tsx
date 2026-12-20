import type { StoreListingCard } from '@storeforge/contracts';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { flush, track } from './activity';
import { Recommended } from './recommendations';
import { toggleWishlist } from './wishlist-client';

const card = (slug: string): StoreListingCard => ({
  slug,
  title: `Product ${slug}`,
  priceFrom: { amount: 100000, currency: 'NPR' },
  priceVaries: false,
  compareAtPrice: null,
  inStock: true,
  image: null,
  brand: null,
  subcategory: null,
  summary: null,
  options: [],
  quickAddVariantId: null,
  rating: null,
});

let calls: { url: string; method: string; body: { events?: { type: string }[] } | undefined }[];
let answer: () => Response;
const sent = () => calls.filter((c) => c.method === 'POST').flatMap((c) => c.body!.events!);

beforeEach(() => {
  calls = [];
  answer = () =>
    Response.json({
      personalised: true,
      sections: [{ strategy: 'trending', title: 'Trending now', products: [card('a'), card('b')] }],
    });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    calls.push({
      url,
      method: init.method ?? 'GET',
      body: init.body ? JSON.parse(init.body as string) : undefined,
    });
    if (url.endsWith('/activity')) {
      return init.method
        ? new Response(null, { status: 204 })
        : Response.json({ personalised: true, offBecause: null, hasHistory: true });
    }
    return answer();
  });
});
afterEach(async () => {
  cleanup();
  await flush();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'globalPrivacyControl');
  localStorage.clear();
});

describe('activity', () => {
  it('goes together, each event with its own id', async () => {
    track({ type: 'product_view', product: 'a' });
    toggleWishlist('a');
    toggleWishlist('a');
    await flush();
    expect(calls).toHaveLength(1);
    const events = sent() as { id: string; type: string }[];
    expect(events.map((e) => e.type)).toEqual(['product_view', 'wishlist_add', 'wishlist_remove']);
    expect(new Set(events.map((e) => e.id)).size).toBe(3);
  });

  it('is not sent when the browser asks not to be tracked', async () => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });
    track({ type: 'product_view', product: 'a' });
    await flush();
    expect(calls).toEqual([]);
  });
});

describe('suggested products', () => {
  it('saves what was just done, then shows the lists and notes what is opened', async () => {
    track({ type: 'product_view', product: 'x' });
    render(<TestRouter ui={<Recommended placement="product" products={['x']} />} />);
    await screen.findByRole('heading', { name: 'Trending now' });
    expect(calls.map((c) => c.url)).toEqual([
      '/api/v1/store/activity',
      '/api/v1/store/recommendations?placement=product&product=x',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Save Product a to wishlist' }));
    await userEvent.click(screen.getByRole('link', { name: 'Product b' }));
    await flush();
    expect(sent().slice(1)).toEqual([
      expect.objectContaining({ type: 'wishlist_add', product: 'a' }),
      expect.objectContaining({
        type: 'recommendation_click',
        placement: 'product',
        strategy: 'trending',
        product: 'b',
      }),
    ]);
  });

  it('leaves the page alone when the api fails', async () => {
    answer = () => new Response('broken', { status: 500 });
    render(
      <TestRouter
        ui={
          <>
            <h1>Shop</h1>
            <Recommended placement="product" />
          </>
        }
      />,
    );
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Loading suggestions…')).toBeNull());
    expect(screen.getByRole('heading', { name: 'Shop' })).toBeTruthy();
    expect(screen.queryAllByRole('heading')).toHaveLength(1);
  });

  it('lets the shopper turn it off on the home page', async () => {
    render(<TestRouter ui={<Recommended placement="home" />} />);
    const choice = await screen.findByRole('switch', { name: /Suggestions from/ });
    expect(choice.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(choice);
    await waitFor(() => expect(choice.getAttribute('aria-checked')).toBe('false'));
    expect(calls).toContainEqual({
      url: '/api/v1/store/activity',
      method: 'PUT',
      body: { personalised: false },
    });
    // The lists are asked for again, now without the activity.
    await waitFor(() =>
      expect(calls.filter((c) => c.url.includes('/recommendations?'))).toHaveLength(2),
    );
  });
});
