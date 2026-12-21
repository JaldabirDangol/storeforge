import { TooltipProvider } from '@storeforge/ui';
import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { AdminSidebar } from './admin-sidebar';
import { filterNav, allAdminNav } from './nav';

afterEach(cleanup);

const wrap = (ui: ReactNode, path = '/admin') => (
  <TestRouter path={path} ui={<TooltipProvider>{ui}</TooltipProvider>} />
);

describe('AdminSidebar', () => {
  it('lists the dashboard sections in order', async () => {
    render(wrap(<AdminSidebar businessName="Himal Thread Co." />));
    const nav = await screen.findByRole('navigation', { name: 'Dashboard' });
    const labels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(labels).toEqual([
      'Overview',
      'Orders',
      'Payments',
      'Returns',
      'Support',
      'Product questions',
      'Products',
      'Collections',
      'Stock',
      'Customers',
      'Offers',
      'Discounts',
      'Loyalty',
      'Reviews',
      'Recommendations',
      'Reports',
      'Search',
      'View storefront (opens in a new tab)',
      'Home page',
      'Menu',
      'Pages',
      'FAQ',
      'Team',
      'Settings',
    ]);
    expect(screen.getByText('Himal Thread Co.')).toBeTruthy();
  });

  it('links each item to its page', async () => {
    render(wrap(<AdminSidebar />));
    await screen.findByRole('navigation', { name: 'Dashboard' });
    const link = (name: string | RegExp) => screen.getByRole('link', { name }).getAttribute('href');
    expect(link('Overview')).toBe('/admin');
    expect(link('Orders')).toBe('/admin/orders');
    expect(link('Products')).toBe('/admin/products');
    expect(link('Customers')).toBe('/admin/customers');
    expect(link('Settings')).toBe('/admin/settings');
    expect(link(/View storefront/)).toBe('/');
  });

  it('marks only the current page as active', async () => {
    render(wrap(<AdminSidebar />, '/admin/orders'));
    const orders = await screen.findByRole('link', { name: 'Orders' });
    expect(orders.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBeNull();
  });

  it('filters the navigation as you type and says when nothing matches', async () => {
    render(wrap(<AdminSidebar />));
    const search = await screen.findByRole('searchbox', { name: 'Search pages' });
    await userEvent.type(search, 'pay');
    const nav = screen.getByRole('navigation', { name: 'Dashboard' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Payments', 'Settings']);
    expect(screen.getByText('2 pages match')).toBeTruthy();
    await userEvent.clear(search);
    await userEvent.type(search, 'invoce');
    expect(screen.getByText(/No page matches “invoce”/)).toBeTruthy();
  });

  it('collapses to icons that keep their names', async () => {
    const onToggle = vi.fn();
    const onOpenCommandMenu = vi.fn();
    render(
      wrap(
        <AdminSidebar
          collapsed
          onToggleCollapsed={onToggle}
          onOpenCommandMenu={onOpenCommandMenu}
        />,
      ),
    );
    expect(await screen.findByRole('link', { name: 'Orders' })).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(onOpenCommandMenu).toHaveBeenCalledOnce();
    const toggle = screen.getByRole('button', { name: 'Expand sidebar' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledOnce();
  });
});

describe('filterNav', () => {
  it('matches labels and keywords, case-insensitively', () => {
    expect(filterNav(allAdminNav, 'ORD').map((i) => i.label)).toEqual(['Orders']);
    expect(filterNav(allAdminNav, 'team').map((i) => i.label)).toEqual(['Team']);
    expect(filterNav(allAdminNav, '  ')).toHaveLength(allAdminNav.length);
  });
});
