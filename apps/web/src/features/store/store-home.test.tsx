import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Storefront } from '../../server/storefront';
import { TestRouter } from '../../test/test-router';
import { StitchChrome } from './stitch/store-chrome';
import { StoreHome } from './store-home';

afterEach(cleanup);

const base: Storefront = {
  name: 'Himal Thread Co.',
  logoUrl: null,
  brandColor: null,
  promo: null,
  categories: [],
  contact: { phone: null, email: null },
  social: [],
  returnsUrl: null,
};

function renderStore(store: Storefront) {
  return render(
    <TestRouter
      ui={
        <StitchChrome store={store} current="/" designed>
          <StoreHome storeName={store.name} home={null} />
        </StitchChrome>
      }
    />,
  );
}

describe('storefront chrome and home', () => {
  it('leads with the merchant, not the platform', async () => {
    renderStore(base);
    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Himal Thread Co.');
    expect(screen.getByRole('link', { name: 'Search' }).getAttribute('href')).toBe('/search');
    expect(screen.getByRole('link', { name: 'Bag, 0 items' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'No products yet' })).toBeTruthy();
    expect(screen.getByText('Powered by StoreForge')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Skip to main content' }).getAttribute('href')).toBe(
      '#main',
    );
    expect(document.getElementById('main')?.tagName).toBe('MAIN');
  });

  it('shows the promo bar, categories and contact links', async () => {
    renderStore({
      ...base,
      promo: 'Cash on delivery across Nepal',
      categories: [{ label: 'Shawls', href: '/c/shawls' }],
      contact: { phone: '+977 980-0000000', email: 'hello@example.com' },
      social: [{ label: 'Instagram', href: 'https://instagram.com/example' }],
      returnsUrl: '/pages/returns',
    });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getByText('Cash on delivery across Nepal')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Primary categories' });
    expect(within(nav).getByRole('link', { name: 'Shawls' }).getAttribute('href')).toBe(
      '/c/shawls',
    );
    const help = screen.getByRole('navigation', { name: 'Help' });
    expect(within(help).getByRole('link', { name: 'Returns' })).toBeTruthy();
    expect(
      within(help).getByRole('link', { name: 'Call +977 980-0000000' }).getAttribute('href'),
    ).toBe('tel:+9779800000000');
    expect(within(help).getByRole('link', { name: 'Instagram' })).toBeTruthy();
  });

  it('uses the merchant logo when there is one', async () => {
    const { container } = renderStore({ ...base, logoUrl: 'https://cdn.example.com/logo.png' });
    await screen.findByRole('heading', { level: 1 });
    expect(container.querySelector('header img')?.getAttribute('src')).toBe(
      'https://cdn.example.com/logo.png',
    );
  });
});
