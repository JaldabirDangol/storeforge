import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { Storefront } from '../../server/storefront';
import { TestRouter } from '../../test/test-router';
import { StoreHome } from './store-home';
import { StoreShell } from './store-shell';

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
        <StoreShell store={store}>
          <StoreHome storeName={store.name} home={null} />
        </StoreShell>
      }
    />,
  );
}

describe('Storefront shell', () => {
  it('leads with the merchant, not the platform', async () => {
    renderStore(base);
    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Himal Thread Co.');
    expect(screen.getByRole('link', { name: 'Himal Thread Co.' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'Search' }).getAttribute('href')).toBe('/search');
    expect(screen.getByRole('button', { name: 'Bag, 0 items' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'No products yet' })).toBeTruthy();
    expect(screen.getByText('Powered by StoreForge')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Skip to main content' }).getAttribute('href')).toBe(
      '#main',
    );
    expect(document.getElementById('main')?.tagName).toBe('MAIN');
    // No categories: no menu button on phones.
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
  });

  it('renders the store theme from the brand colour, without the raw value', async () => {
    const { container } = renderStore({ ...base, brandColor: '#7a2e1f' });
    await screen.findByRole('heading', { level: 1 });
    const css = document.querySelector('style')?.textContent ?? '';
    expect(css).toContain('[data-store-theme]{--brand:oklch(');
    expect(css).not.toContain('#7a2e1f');
    expect(container.querySelector('[data-store-theme]')).not.toBeNull();
  });

  it('shows the promo bar, categories, footer links and a phone menu', async () => {
    renderStore({
      ...base,
      promo: 'Cash on delivery across Nepal',
      categories: [
        { label: 'Shawls', href: '/c/shawls' },
        { label: 'Topi', href: '/c/topi' },
      ],
      contact: { phone: '+977 980-0000000', email: 'hello@example.com' },
      social: [{ label: 'Instagram', href: 'https://instagram.com/example' }],
      returnsUrl: '/pages/returns',
    });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getByText('Cash on delivery across Nepal')).toBeTruthy();
    const desktopNav = screen.getAllByRole('navigation', { name: 'Categories' })[0] as HTMLElement;
    expect(within(desktopNav).getByRole('link', { name: 'Shawls' }).getAttribute('href')).toBe(
      '/c/shawls',
    );
    const help = screen.getByRole('navigation', { name: 'Help' });
    expect(within(help).getByRole('link', { name: 'Returns' })).toBeTruthy();
    expect(
      within(help).getByRole('link', { name: 'Call +977 980-0000000' }).getAttribute('href'),
    ).toBe('tel:+9779800000000');
    expect(screen.getByRole('link', { name: 'Instagram' })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const drawer = screen.getByRole('dialog', { name: 'Himal Thread Co.' });
    expect(within(drawer).getByRole('link', { name: 'Topi' })).toBeTruthy();
  });

  it('uses the merchant logo when there is one', async () => {
    const { container } = renderStore({ ...base, logoUrl: 'https://cdn.example.com/logo.png' });
    await screen.findByRole('heading', { level: 1 });
    expect(container.querySelector('header img')?.getAttribute('src')).toBe(
      'https://cdn.example.com/logo.png',
    );
  });
});
