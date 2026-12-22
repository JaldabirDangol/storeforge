import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CategoryList } from './category-list';
import { ProductCreate } from './product-create';
import { ProductEdit } from './product-edit';
import { ROLES, category, fail, fakeApi, ok, product, renderScreen } from './test-utils';

afterEach(cleanup);

const id = product().id;

describe('ProductCreate', () => {
  it('builds a variant per combination and sends prices in minor units', async () => {
    const createProduct = vi.fn(async () => ok(product()));
    renderScreen(<ProductCreate />, fakeApi({ createProduct }));
    await userEvent.type(await screen.findByLabelText(/^Product name/), 'Hemp bag');
    await userEvent.click(
      screen.getByRole('button', { name: 'Add options such as size or colour' }),
    );
    await userEvent.type(screen.getByLabelText('Option name'), 'Size');
    await userEvent.type(screen.getByLabelText('Values'), 'S, M');
    await userEvent.type(screen.getByLabelText('Price for all variants'), '1250.50');
    await userEvent.click(screen.getByRole('button', { name: 'Apply to all' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save product' }));
    await waitFor(() => expect(createProduct).toHaveBeenCalledTimes(1));
    expect(createProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Hemp bag',
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          expect.objectContaining({
            price: { amount: 125050, currency: 'NPR' },
            optionValues: { Size: 'S' },
          }),
          expect.objectContaining({ optionValues: { Size: 'M' } }),
        ],
      }),
    );
  });

  it('does not call the API while fields are invalid', async () => {
    const api = fakeApi();
    renderScreen(<ProductCreate />, api);
    await userEvent.click(await screen.findByRole('button', { name: 'Save product' }));
    expect(screen.getByText('Enter a product name.')).toBeTruthy();
    expect(screen.getByText('Enter a price.')).toBeTruthy();
    expect(api.createProduct).not.toHaveBeenCalled();
  });

  it('puts a taken URL name on the field', async () => {
    const createProduct = vi.fn(async () => fail(409, 'SLUG_TAKEN', 'That URL name is used.'));
    renderScreen(<ProductCreate />, fakeApi({ createProduct }));
    await userEvent.type(await screen.findByLabelText(/^Product name/), 'Bag');
    await userEvent.type(screen.getByLabelText('Price for Single variant'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Save product' }));
    await waitFor(() =>
      expect(screen.getByLabelText('URL name').getAttribute('aria-invalid')).toBe('true'),
    );
  });
});

describe('ProductEdit', () => {
  it('adds an option to a saved product', async () => {
    const createOption = vi.fn(async () => ok(product().options[0]!));
    const get = vi.fn(async () => ok(product(), '"1"'));
    renderScreen(
      <ProductEdit productId={product().id} />,
      fakeApi({ getProduct: get, createOption }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Add option' }));
    await userEvent.type(screen.getByLabelText('Option name'), 'Colour');
    await userEvent.type(screen.getByLabelText('Values'), 'Natural, Black');
    await userEvent.click(screen.getAllByRole('button', { name: 'Add option' }).at(-1)!);
    expect(createOption).toHaveBeenCalledWith(
      product().id,
      { name: 'Colour', values: ['Natural', 'Black'] },
      '"1"',
    );
  });

  const getProduct = () => vi.fn(async () => ok(product(), '"3"'));

  it('saves changed details with the ETag', async () => {
    const updateProduct = vi.fn(async () => ok(product({ title: 'Bag 2', version: 4 }), '"4"'));
    renderScreen(
      <ProductEdit productId={id} />,
      fakeApi({ getProduct: getProduct(), updateProduct }),
    );
    const name = await screen.findByLabelText(/^Product name/);
    await waitFor(() => expect((name as HTMLInputElement).disabled).toBe(false));
    await userEvent.clear(name);
    await userEvent.type(name, 'Bag 2');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(updateProduct).toHaveBeenCalledWith(
        id,
        expect.objectContaining({ title: 'Bag 2', slug: 'hemp-bag' }),
        '"3"',
      ),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
  });

  it('offers to load the latest after a stale save', async () => {
    const get = getProduct();
    const updateProduct = vi.fn(async () => fail(412, 'PRECONDITION_FAILED', 'Changed.'));
    renderScreen(<ProductEdit productId={id} />, fakeApi({ getProduct: get, updateProduct }));
    const name = await screen.findByLabelText(/^Product name/);
    await waitFor(() => expect((name as HTMLInputElement).disabled).toBe(false));
    await userEvent.type(name, ' x');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    get.mockResolvedValue(ok(product({ title: 'Their name', version: 4 }), '"4"'));
    await userEvent.click(await screen.findByRole('button', { name: 'Load the latest' }));
    await waitFor(() => expect((name as HTMLInputElement).value).toBe('Their name'));
  });

  it('changes a variant without also saving the product', async () => {
    const updateVariant = vi.fn(async () => ok(product().variants[0]!));
    const api = fakeApi({ getProduct: getProduct(), updateVariant });
    renderScreen(<ProductEdit productId={id} />, api);
    await userEvent.click(await screen.findByRole('button', { name: /Edit\s*variant Size: S/ }));
    const dialog = screen.getByRole('dialog', { name: 'Edit variant' });
    expect(dialog.querySelector('form')!.parentElement!.closest('form')).toBeNull();
    const price = within(dialog).getByLabelText('Price (NPR)');
    await userEvent.clear(price);
    await userEvent.type(price, '1300');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save variant' }));
    await waitFor(() =>
      expect(updateVariant).toHaveBeenCalledWith(
        id,
        product().variants[0]!.id,
        expect.objectContaining({ price: { amount: 130000, currency: 'NPR' } }),
        '"3"',
      ),
    );
    expect(api.updateProduct).not.toHaveBeenCalled();
  });

  it('edits the cost price of a variant and can clear it', async () => {
    const updateVariant = vi.fn(async () => ok(product().variants[0]!));
    renderScreen(
      <ProductEdit productId={id} />,
      fakeApi({ getProduct: getProduct(), updateVariant }),
    );
    await userEvent.click(await screen.findByRole('button', { name: /Edit\s*variant Size: S/ }));
    const dialog = screen.getByRole('dialog', { name: 'Edit variant' });
    await userEvent.type(within(dialog).getByLabelText('Cost price (NPR)'), '800');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save variant' }));
    await waitFor(() =>
      expect(updateVariant).toHaveBeenCalledWith(
        id,
        product().variants[0]!.id,
        expect.objectContaining({ costPrice: { amount: 80000, currency: 'NPR' } }),
        '"3"',
      ),
    );
  });

  it('shows no cost column or field to a role that cannot read products', async () => {
    renderScreen(
      <ProductEdit productId={id} />,
      fakeApi({ getProduct: getProduct() }, ROLES.staff),
    );
    await screen.findByText(/not available to your role/);
    expect(screen.queryByLabelText(/Cost price/)).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Cost' })).toBeNull();
  });

  it('publishes a draft', async () => {
    const publishProduct = vi.fn(async () => ok(product({ status: 'published' }), '"4"'));
    renderScreen(
      <ProductEdit productId={id} />,
      fakeApi({ getProduct: getProduct(), publishProduct }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    expect(publishProduct).toHaveBeenCalledWith(id, '"3"');
    expect(await screen.findByRole('button', { name: 'Unpublish' })).toBeTruthy();
  });

  it('is read-only without products:write', async () => {
    renderScreen(
      <ProductEdit productId={id} />,
      fakeApi({ getProduct: getProduct() }, ROLES.readOnly),
    );
    await screen.findByText('You can view this product but not change it');
    expect((screen.getByLabelText(/^Product name/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: /variant/ })).toBeNull();
  });

  it('says when the product does not exist', async () => {
    renderScreen(<ProductEdit productId={id} />, fakeApi());
    expect(await screen.findByRole('heading', { name: 'Product not found' })).toBeTruthy();
  });
});

describe('CategoryList', () => {
  const second = category({ id: 'c2', name: 'Home', slug: 'home', position: 1 });
  const child = category({ id: 'c3', name: 'Shirts', slug: 'shirts', parentId: category().id });
  const list = () =>
    vi.fn(async () =>
      ok({ data: [second, child, category()], page: { nextCursor: null, hasMore: false } }),
    );

  it('shows two levels in order and reorders siblings', async () => {
    const updateCategory = vi.fn(async () => ok(category()));
    renderScreen(<CategoryList />, fakeApi({ listCategories: list(), updateCategory }));
    await screen.findByRole('button', { name: /Move down\s*Clothing/ });
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.querySelector('td')!.textContent!.replace('└', ''));
    expect(names).toEqual(['Clothing', 'Shirts', 'Home']);
    await userEvent.click(screen.getByRole('button', { name: /Move down\s*Clothing/ }));
    await waitFor(() =>
      expect(updateCategory).toHaveBeenCalledWith(category().id, { position: 1 }),
    );
    expect(updateCategory).toHaveBeenCalledWith('c2', { position: 0 });
  });

  it('adds a subcategory in a dialog', async () => {
    const createCategory = vi.fn(async () => ok(child));
    renderScreen(<CategoryList />, fakeApi({ listCategories: list(), createCategory }));
    await userEvent.click(
      await screen.findByRole('button', { name: /Add subcategory\s*to Clothing/ }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Add subcategory' });
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Jackets');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add category' }));
    await waitFor(() =>
      expect(createCategory).toHaveBeenCalledWith({
        name: 'Jackets',
        parentId: category().id,
        published: false,
      }),
    );
  });

  it('is read-only without products:write', async () => {
    renderScreen(<CategoryList />, fakeApi({ listCategories: list() }, ROLES.readOnly));
    await screen.findByText('You can view categories but not change them');
    expect(screen.queryByRole('button', { name: /Add category|Delete|Edit/ })).toBeNull();
  });
});
