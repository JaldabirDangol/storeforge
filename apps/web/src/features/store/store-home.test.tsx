import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { StoreHome } from './store-home';
import { StoreShell } from './store-shell';

afterEach(cleanup);

describe('Storefront home', () => {
  it('leads with the merchant, not the platform', async () => {
    render(
      <TestRouter
        ui={
          <StoreShell store={{ name: 'Himal Thread Co.' }}>
            <StoreHome storeName="Himal Thread Co." />
          </StoreShell>
        }
      />,
    );
    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Himal Thread Co.');
    expect(screen.getByRole('link', { name: 'Himal Thread Co.' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bag, 0 items' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'No products yet' })).toBeTruthy();
    expect(screen.getByText('Powered by StoreForge')).toBeTruthy();
  });
});
