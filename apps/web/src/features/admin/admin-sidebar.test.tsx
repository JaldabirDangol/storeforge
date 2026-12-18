import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { AdminSidebar } from './admin-sidebar';

afterEach(cleanup);

describe('AdminSidebar', () => {
  it('lists the dashboard sections in order', async () => {
    render(<TestRouter path="/admin" ui={<AdminSidebar businessName="Himal Thread Co." />} />);
    const nav = await screen.findByRole('navigation', { name: 'Dashboard' });
    const labels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(labels).toEqual([
      'Overview',
      'Orders',
      'Products',
      'Customers',
      'View storefront',
      'Settings',
    ]);
    expect(screen.getByText('Himal Thread Co.')).toBeTruthy();
  });

  it('links each item to its page', async () => {
    render(<TestRouter path="/admin" ui={<AdminSidebar />} />);
    const link = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
    await screen.findByRole('navigation', { name: 'Dashboard' });
    expect(link('Overview')).toBe('/admin');
    expect(link('Orders')).toBe('/admin/orders');
    expect(link('Products')).toBe('/admin/products');
    expect(link('Customers')).toBe('/admin/customers');
    expect(link('Settings')).toBe('/admin/settings');
    expect(link('View storefront')).toBe('/');
  });

  it('marks only the current page as active', async () => {
    render(<TestRouter path="/admin/orders" ui={<AdminSidebar />} />);
    const orders = await screen.findByRole('link', { name: 'Orders' });
    expect(orders.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBeNull();
  });
});
