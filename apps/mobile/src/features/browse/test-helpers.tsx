/**
 * Test helpers for the discovery and product screens: the API mocked at the fetch level (every
 * request is recorded) and the app's providers around a screen. Not a test file itself.
 */
import { cleanup, render } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import type { StoreListingCard, StoreProduct } from '@/api';
import { AppProviders } from '@/state/providers';
import { guestWishlist } from '@/state/guest-wishlist';
import { tokens } from '@/state/token-store';
import { testQueryClient } from '../../../test/render';

export interface Call {
  method: string;
  url: URL;
  path: string;
  body: unknown;
}

export type Handler = (call: Call) => Response | Promise<Response> | undefined;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export function problem(status: number, code: string, title: string, detail?: string) {
  return new Response(JSON.stringify({ status, code, title, detail, requestId: 'req-1' }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });
}

export const emptyCart = {
  lines: [],
  itemCount: 0,
  subtotal: { amount: 0, currency: 'NPR' },
  readyForCheckout: false,
  expiresAt: null,
};

export const storefront = {
  name: 'Himal Store',
  logoUrl: null,
  brandColor: null,
  headingFont: null,
  theme: null,
  promo: null,
  categories: [],
  footerLinks: [],
  pages: [],
  analytics: { gaMeasurementId: null, metaPixelId: null },
  appearance: { layout: 'standard', sections: 'plain', pageColor: null, highlightColor: null },
  contact: { phone: null, email: null },
  social: [],
  returnsUrl: null,
};

/** Records every request and answers with the first handler that returns a response. */
export function mockApi(...handlers: Handler[]): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const request = input as Request;
    const url = new URL(request.url);
    const text = request.method === 'GET' ? '' : await request.text();
    const call: Call = {
      method: request.method,
      url,
      path: url.pathname,
      body: text ? JSON.parse(text) : null,
    };
    calls.push(call);
    for (const handler of handlers) {
      const response = await handler(call);
      if (response) return response;
    }
    if (call.path === '/api/v1/store/storefront') return json(storefront);
    if (call.path === '/api/v1/store/cart') return json(emptyCart);
    if (call.path === '/api/v1/store/recommendations') {
      return json({ sections: [], personalised: false });
    }
    return problem(404, 'NOT_FOUND', 'Not Found');
  }) as typeof fetch;
  return calls;
}

let client: QueryClient | null = null;

export async function renderScreen(ui: ReactElement) {
  client = testQueryClient();
  const result = await render(
    <AppProviders
      queryClient={client}
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      {ui}
    </AppProviders>,
  );
  return { ...result, client };
}

/** Call in afterEach: unmount, then drop the cache (long gcTime timers keep Jest alive). */
export async function cleanupScreen() {
  await cleanup();
  client?.clear();
  client = null;
}

export function resetDeviceState() {
  tokens.resetForTests();
  guestWishlist.resetForTests();
}

const image = (key: string) => ({
  alt: null,
  width: 800,
  height: 1000,
  files: [{ width: 640, format: 'webp' as const, url: `/api/v1/store/media/${key}/w640.webp` }],
});

export function card(slug: string, overrides: Partial<StoreListingCard> = {}): StoreListingCard {
  return {
    slug,
    title: slug
      .split('-')
      .map((w) => w[0]!.toUpperCase() + w.slice(1))
      .join(' '),
    priceFrom: { amount: 150_000, currency: 'NPR' },
    priceVaries: false,
    compareAtPrice: null,
    inStock: true,
    image: image(slug),
    brand: null,
    subcategory: null,
    summary: null,
    options: [],
    quickAddVariantId: null,
    rating: null,
    ...overrides,
  };
}

export function product(overrides: Partial<StoreProduct> = {}): StoreProduct {
  return {
    slug: 'wool-shawl',
    title: 'Wool shawl',
    description: 'Hand-woven in Kathmandu.',
    seoTitle: null,
    seoDescription: null,
    images: [image('a'), image('b')],
    brand: 'Himal',
    specifications: [{ name: 'Material', value: 'Wool' }],
    video: null,
    options: [],
    variants: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        values: [],
        price: { amount: 250_000, currency: 'NPR' },
        compareAtPrice: null,
        inStock: true,
        left: null,
      },
    ],
    category: { slug: 'shawls', name: 'Shawls', parent: null },
    related: [],
    delivery: [],
    reviews: { summary: null, stars: [0, 0, 0, 0, 0], latest: [] },
    ...overrides,
  };
}
