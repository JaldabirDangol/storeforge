import { HEADING_FONT_STACKS, type StoreProduct } from '@storeforge/contracts';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { robotsTxt, sitemapXml } from '../../server/seo';
import { TestRouter } from '../../test/test-router';
import { HEADING_FACES, headingFontCss, headingFontLinks } from './heading-fonts';
import { appliedFilters } from './category-page';
import { categoryQuery, parseListingSearch, searchQuery } from './listing';
import { ProductView } from './product-page';

afterEach(cleanup);

const npr = (amount: number) => ({ amount, currency: 'NPR' });

const product: StoreProduct = {
  slug: 'tee',
  title: 'Dhaka Tee',
  description: '<script>alert(1)</script>',
  seoTitle: null,
  seoDescription: null,
  brand: null,
  specifications: [],
  video: null,
  images: [
    {
      alt: null,
      width: 800,
      height: 800,
      files: [
        { width: 320, format: 'avif', url: '/api/v1/store/media/k/w320.avif' },
        { width: 320, format: 'webp', url: '/api/v1/store/media/k/w320.webp' },
        { width: 800, format: 'webp', url: '/api/v1/store/media/k/w800.webp' },
      ],
    },
  ],
  options: [{ name: 'Size', values: ['S', 'M'] }],
  variants: [
    { id: 'a', values: ['S'], price: npr(100000), compareAtPrice: null, inStock: true, left: 2 },
    {
      id: 'b',
      values: ['M'],
      price: npr(120000),
      compareAtPrice: null,
      inStock: false,
      left: null,
    },
  ],
  category: { slug: 'shawls', name: 'Shawls', parent: null },
  related: [],
  reviews: { summary: null, stars: [0, 0, 0, 0, 0], latest: [] },
  delivery: [{ name: 'Valley', regions: [], rates: [{ name: 'Standard', price: npr(10000) }] }],
};

describe('product page', () => {
  it('shows price, stock and delivery, switches variants, and offers the bag', async () => {
    const { container } = render(
      <TestRouter ui={<ProductView product={product} returnsUrl="/returns" />} />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Dhaka Tee' });
    expect(screen.getByText('Only 2 left')).toBeTruthy();
    expect(screen.getByText('Valley')).toBeTruthy();
    for (const button of screen.getAllByRole('button', { name: 'Add to bag' })) {
      expect((button as HTMLButtonElement).disabled).toBe(false);
    }
    const source = container.querySelector('source[type="image/avif"]');
    expect(source?.getAttribute('srcset')).toBe('/api/v1/store/media/k/w320.avif 320w');
    expect(container.querySelector('img')?.getAttribute('srcset')).toContain('w800.webp 800w');
    // Merchant text is text, never markup.
    expect(container.querySelector('script')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /^M/ }));
    expect(screen.getByRole('status').textContent).toBe('Sold out');
    expect(screen.getByRole('button', { name: /^M/ }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('listing URL state', () => {
  it('drops junk and turns rupees into paisa for the API', () => {
    const search = parseListingSearch({
      sort: 'evil',
      min: '10',
      max: -4,
      inStock: 'true',
      option: 'Size:M',
      cursor: 'a b',
      extra: 1,
    });
    expect(search).toEqual({ min: 10, inStock: true, option: ['Size:M'] });
    expect(categoryQuery(search)).toBe('minPrice=1000&inStock=true&option=Size%3AM');
    expect(searchQuery(parseListingSearch({ q: ' wool & co ', sort: 'price' }))).toBe(
      'sort=price&q=wool+%26+co',
    );
  });
});

describe('filters in use', () => {
  it('names each one and the search left without it, back on the first page', () => {
    const search = parseListingSearch({
      sort: 'price',
      page: 3,
      min: 500,
      category: ['tees'],
      option: ['Size:M', 'Size:L'],
    });
    const facets = {
      categories: [{ slug: 'tees', name: 'T-shirts', count: 4 }],
      brands: [],
      options: [],
      price: null,
      onSale: false,
    };
    const filters = appliedFilters(search, facets);
    expect(filters.map((f) => f.label)).toEqual(['T-shirts', 'Size: M', 'Size: L', 'From Rs 500']);
    expect(filters[1]!.without).toEqual({
      sort: 'price',
      min: 500,
      category: ['tees'],
      option: ['Size:L'],
    });
    expect(filters[0]!.without.category).toBeUndefined();
  });
});

describe('heading faces', () => {
  it('matches the contract list and loads only the chosen face', () => {
    for (const [key, face] of Object.entries(HEADING_FONT_STACKS)) {
      expect(HEADING_FACES[key as keyof typeof HEADING_FACES].stack).toBe(face.stack);
    }
    expect(headingFontLinks(null)).toEqual([]);
    expect(headingFontLinks('inter')).toEqual([]);
    expect(headingFontCss('lora')).toContain('Lora Variable');
  });
});

describe('sitemap and robots', () => {
  it('lists pages under the store origin, escaped', () => {
    const at = '2026-12-19T00:00:00.000Z';
    const xml = sitemapXml('https://a&b.example', {
      categories: [{ slug: 'shawls', updatedAt: at }],
      collections: [],
      pages: [],
      products: [{ slug: 'tee', updatedAt: at }],
    });
    expect(xml).toContain('<loc>https://a&amp;b.example/</loc>');
    expect(xml).toContain(`<loc>https://a&amp;b.example/p/tee</loc><lastmod>${at}</lastmod>`);
    expect(xml).toContain('/c/shawls</loc>');
    const robots = robotsTxt('https://shop.example');
    expect(robots).toContain('Disallow: /checkout');
    expect(robots).toContain('Sitemap: https://shop.example/sitemap.xml');
  });
});

describe('product extras', () => {
  it('lists specifications and fetches the video player only on request', async () => {
    const embedUrl = 'https://player.vimeo.com/video/76979871';
    const { container } = render(
      <TestRouter
        ui={
          <ProductView
            product={{
              ...product,
              specifications: [{ name: 'Material', value: 'Cotton' }],
              video: { provider: 'vimeo', embedUrl },
            }}
            returnsUrl={null}
          />
        }
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Dhaka Tee' });
    expect(screen.getByText('Material')).toBeTruthy();
    expect(screen.getByText('Cotton')).toBeTruthy();
    expect(container.querySelector('iframe')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Play video/ }));
    expect(container.querySelector('iframe')?.getAttribute('src')).toBe(`${embedUrl}?autoplay=1`);
  });
});
