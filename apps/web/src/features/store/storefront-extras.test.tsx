import type { PublicStorePage, StoreProduct } from '@storeforge/contracts';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contentSecurityPolicy } from '../../../csp.mjs';
import { parseStorefront } from '../../server/storefront';
import { Analytics, resetAnalytics } from './analytics';
import { ContentPage } from './content-page';
import { productHead, productJsonLd } from './product-seo';

let path = '/';
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original()),
  useLocation: ({ select }: { select: (l: { pathname: string }) => unknown }) =>
    select({ pathname: path }),
}));

const ids = { gaMeasurementId: 'G-ABC123DEF4', metaPixelId: '1234567890' };
const scripts = () => [...document.head.querySelectorAll('script')].map((s) => s.src);

beforeEach(() => {
  path = '/';
  localStorage.clear();
  resetAnalytics();
});
afterEach(() => {
  cleanup();
  document.head.querySelectorAll('script').forEach((s) => s.remove());
  delete (window as { fbq?: unknown }).fbq;
  delete (window as { dataLayer?: unknown }).dataLayer;
});

describe('analytics consent', () => {
  it('loads nothing until the shopper accepts', async () => {
    render(<Analytics analytics={ids} />);
    expect(screen.getByRole('region', { name: 'Cookie consent' })).toBeTruthy();
    expect(scripts()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(scripts()).toEqual([
      'https://www.googletagmanager.com/gtag/js?id=G-ABC123DEF4',
      'https://connect.facebook.net/en_US/fbevents.js',
    ]);
  });

  it('loads nothing after a refusal, and does not ask again', async () => {
    const { unmount } = render(<Analytics analytics={ids} />);
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    unmount();
    render(<Analytics analytics={ids} />);
    expect(screen.queryByRole('region')).toBeNull();
    expect(scripts()).toEqual([]);
  });

  it('asks nothing for a store without ids', () => {
    render(<Analytics analytics={{ gaMeasurementId: null, metaPixelId: null }} />);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('never loads in a document that showed an order page', () => {
    localStorage.setItem('sf-analytics', 'granted');
    path = '/orders/abc';
    const { rerender } = render(<Analytics analytics={ids} />);
    path = '/';
    rerender(<Analytics analytics={ids} />);
    expect(scripts()).toEqual([]);
  });
});

describe('content security policy', () => {
  it('names no third-party script host unless the store page asked', () => {
    const plain = contentSecurityPolicy('n');
    expect(plain).toContain("script-src 'self' 'nonce-n';");
    expect(plain).not.toMatch(/google|facebook/);
    const ga = contentSecurityPolicy('n', 'ga nonsense');
    expect(ga).toContain('https://www.googletagmanager.com');
    expect(ga).not.toContain('facebook');
    expect(plain).toContain('frame-src https://www.youtube-nocookie.com https://player.vimeo.com;');
  });

  it('keeps only well-formed ids from the store response', () => {
    const store = parseStorefront({
      name: 'S',
      analytics: { gaMeasurementId: 'G-1&x', metaPixelId: '123456' },
    });
    expect(store?.analytics).toEqual({ gaMeasurementId: null, metaPixelId: '123456' });
  });
});

describe('text page', () => {
  it('renders headings and lists, and never markup', () => {
    const page: PublicStorePage = {
      slug: 'about',
      title: 'About us',
      body: '## Hello\n- one\n- two\n\n<script>alert(1)</script>',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const { container } = render(<ContentPage page={page} />);
    expect(screen.getByRole('heading', { name: 'Hello' })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('<script>alert(1)</script>')).toBeTruthy();
    expect(container.querySelector('script')).toBeNull();
  });
});

const product: StoreProduct = {
  slug: 'shawl',
  title: 'Shawl </script><script>',
  description: 'Warm',
  seoTitle: null,
  seoDescription: null,
  images: [
    {
      alt: null,
      width: 800,
      height: 800,
      files: [
        { width: 320, format: 'webp', url: '/s.webp' },
        { width: 640, format: 'webp', url: '/l.webp' },
      ],
    },
  ],
  brand: 'Himal',
  specifications: [{ name: 'Material', value: 'Wool' }],
  video: null,
  options: [],
  variants: [
    {
      id: '0',
      values: [],
      price: { amount: 125050, currency: 'NPR' },
      compareAtPrice: null,
      inStock: true,
      left: null,
    },
  ],
  category: null,
  related: [],
  delivery: [],
  reviews: { summary: null, stars: [0, 0, 0, 0, 0], latest: [] },
};

describe('product tags', () => {
  const url = 'https://shop.test/p/shawl';

  it('describes the offer for search engines', () => {
    expect(productJsonLd(product, 'https://shop.test', url)).toMatchObject({
      '@type': 'Product',
      image: ['https://shop.test/l.webp'],
      brand: { name: 'Himal' },
      offers: {
        '@type': 'Offer',
        price: '1250.50',
        priceCurrency: 'NPR',
        availability: 'https://schema.org/InStock',
      },
    });
  });

  it('gives sharing tags and JSON that cannot close its script element', () => {
    const head = productHead(product, 'https://shop.test', url);
    expect(head.meta).toContainEqual({
      property: 'og:image',
      content: 'https://shop.test/l.webp',
    });
    expect(head.scripts[0]!.children).not.toContain('</script>');
    expect(JSON.parse(head.scripts[0]!.children).name).toBe(product.title);
  });
});
