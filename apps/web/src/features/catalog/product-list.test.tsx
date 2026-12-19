import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductList } from './product-list';
import { ROLES, category, fail, fakeApi, ok, renderScreen, summary } from './test-utils';

afterEach(cleanup);

const page = (data = [summary()], nextCursor: string | null = null) =>
  ok({ data, page: { nextCursor, hasMore: nextCursor !== null } });

describe('ProductList', () => {
  it('lists products with status, variants, price range and an Add product link', async () => {
    const api = fakeApi({ listProducts: vi.fn(async () => page()) });
    renderScreen(<ProductList filters={{}} onFiltersChange={vi.fn()} />, api);
    const row = (await screen.findByRole('link', { name: 'Hemp bag' })).closest('tr')!;
    expect(within(row).getByText('Draft')).toBeTruthy();
    expect(within(row).getByText('2')).toBeTruthy();
    expect(row.textContent).toContain('Rs\u00a01,250');
    expect(row.textContent).toContain('Rs\u00a01,500');
    expect(screen.getByRole('link', { name: 'Add product' }).getAttribute('href')).toBe(
      '/admin/products/new',
    );
    expect(screen.getByRole('link', { name: 'Hemp bag' }).getAttribute('href')).toBe(
      '/admin/products/11111111-1111-4111-8111-111111111111',
    );
  });

  it('shows a loading skeleton, then an empty state that offers Add product', async () => {
    const api = fakeApi();
    renderScreen(<ProductList filters={{}} onFiltersChange={vi.fn()} />, api);
    expect(await screen.findByRole('heading', { name: 'No products yet' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Add product' }).length).toBeGreaterThan(0);
  });

  it('says so when filters match nothing and clears them', async () => {
    const onFiltersChange = vi.fn();
    const api = fakeApi();
    renderScreen(<ProductList filters={{ q: 'zzz' }} onFiltersChange={onFiltersChange} />, api);
    expect(await screen.findByText('No products match these filters.')).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]!);
    expect(onFiltersChange).toHaveBeenCalledWith({ sort: undefined });
  });

  it('shows the error and retries', async () => {
    const listProducts = vi
      .fn()
      .mockResolvedValueOnce(fail(500, 'INTERNAL', 'Something went wrong on our side.'))
      .mockResolvedValueOnce(page());
    renderScreen(<ProductList filters={{}} onFiltersChange={vi.fn()} />, fakeApi({ listProducts }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Something went wrong on our side.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Hemp bag' })).toBeTruthy();
  });

  it('passes the filters to the API and moves through pages with the cursor', async () => {
    const listProducts = vi
      .fn()
      .mockResolvedValueOnce(page([summary()], 'cursor-2'))
      .mockResolvedValueOnce(page([summary({ id: 'x', title: 'Second page item' })]))
      .mockResolvedValueOnce(page([summary()], 'cursor-2'));
    const api = fakeApi({ listProducts });
    renderScreen(
      <ProductList
        filters={{ q: 'bag', status: 'draft', sort: 'title' }}
        onFiltersChange={vi.fn()}
      />,
      api,
    );
    await screen.findByRole('link', { name: 'Hemp bag' });
    expect(listProducts).toHaveBeenLastCalledWith({
      limit: 25,
      q: 'bag',
      status: 'draft',
      sort: 'title',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('link', { name: 'Second page item' });
    expect(listProducts).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'cursor-2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await screen.findByRole('link', { name: 'Hemp bag' });
  });

  it('lists categories in the filter and applies the choice', async () => {
    const onFiltersChange = vi.fn();
    const api = fakeApi({
      listProducts: vi.fn(async () => page()),
      listCategories: vi.fn(async () =>
        ok({ data: [category()], page: { nextCursor: null, hasMore: false } }),
      ),
    });
    renderScreen(<ProductList filters={{}} onFiltersChange={onFiltersChange} />, api);
    await screen.findByRole('link', { name: 'Hemp bag' });
    await waitFor(() => expect(screen.getByRole('option', { name: 'Clothing' })).toBeTruthy());
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'Clothing');
    expect(onFiltersChange).toHaveBeenCalledWith({ categoryId: category().id });
  });

  it('publishes with the version as If-Match and refreshes', async () => {
    const publishProduct = vi.fn(async () => ok(null as never));
    const listProducts = vi.fn(async () => page());
    renderScreen(
      <ProductList filters={{}} onFiltersChange={vi.fn()} />,
      fakeApi({ listProducts, publishProduct }),
    );
    await screen.findByRole('link', { name: 'Hemp bag' });
    await userEvent.click(await screen.findByRole('button', { name: /Actions\s*for Hemp bag/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Publish' }));
    await waitFor(() => expect(publishProduct).toHaveBeenCalledWith(summary().id, '"3"'));
    await waitFor(() => expect(listProducts).toHaveBeenCalledTimes(2));
  });

  it('archives only after confirmation', async () => {
    const archiveProduct = vi.fn(async () => ok(null));
    renderScreen(
      <ProductList filters={{}} onFiltersChange={vi.fn()} />,
      fakeApi({ listProducts: vi.fn(async () => page()), archiveProduct }),
    );
    await screen.findByRole('link', { name: 'Hemp bag' });
    await userEvent.click(await screen.findByRole('button', { name: /Actions\s*for Hemp bag/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    expect(archiveProduct).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Archive product' }));
    await waitFor(() => expect(archiveProduct).toHaveBeenCalledWith(summary().id, '"3"'));
  });

  it('is read-only for a role with products:read only', async () => {
    const api = fakeApi({ listProducts: vi.fn(async () => page()) }, ROLES.readOnly);
    renderScreen(<ProductList filters={{}} onFiltersChange={vi.fn()} />, api);
    await screen.findByRole('link', { name: 'Hemp bag' });
    await screen.findByText('You can view products but not change them');
    expect(screen.queryByRole('link', { name: 'Add product' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Actions/ })).toBeNull();
  });

  it('explains that the staff role has no access to products', async () => {
    const api = fakeApi({}, ROLES.staff);
    renderScreen(<ProductList filters={{}} onFiltersChange={vi.fn()} />, api);
    expect(await screen.findByText('Products are not available to your role')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Add product' })).toBeNull();
  });
});
