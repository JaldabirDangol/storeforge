import { cleanup, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fail, fakeApi, ok, renderScreen } from '../catalog/test-utils';
import { StockApiProvider, type StockApi, type StockItem, type StockMovement } from './api';
import { StockList } from './stock-list';

afterEach(cleanup);

const item: StockItem = {
  variantId: 'v1',
  productId: 'p1',
  productTitle: 'Hemp bag',
  variantLabel: 'M',
  sku: 'BAG-M',
  available: 5,
  updatedAt: null,
};

const movement: StockMovement = {
  id: 'm1',
  variantId: 'v1',
  delta: -2,
  balanceAfter: 5,
  reason: 'damaged',
  note: 'Torn strap',
  actorUserId: 'u1',
  reference: null,
  createdAt: '2026-12-02T10:00:00.000Z',
};

function stockApi(over: Partial<StockApi> = {}, permissions = ['inventory:adjust']) {
  return {
    me: vi.fn(async () =>
      ok({ user: { id: 'u1' }, role: 'staff', permissions, business: null } as const),
    ),
    list: vi.fn(async () => ok({ data: [item], page: { nextCursor: null, hasMore: false } })),
    adjust: vi.fn(async () =>
      ok({ stock: { ...item, available: 8 }, movement: { ...movement, delta: 3 } }),
    ),
    movements: vi.fn(async () =>
      ok({ data: [movement], page: { nextCursor: null, hasMore: false } }),
    ),
    ...over,
  } as unknown as StockApi & Record<keyof StockApi, ReturnType<typeof vi.fn>>;
}

const show = (api: StockApi) =>
  renderScreen(
    <StockApiProvider api={api}>
      <StockList filters={{}} onFiltersChange={() => undefined} />
    </StockApiProvider>,
    fakeApi(),
  );

describe('stock', () => {
  it('lets staff add stock and shows the new count', async () => {
    const api = stockApi();
    show(api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Adjust\s*stock of Hemp bag/ }));
    await user.type(screen.getByLabelText(/How many/), '3');
    expect(screen.getByText('Stock will be 8.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save adjustment' }));
    expect(api.adjust).toHaveBeenCalledWith('v1', { reason: 'received', delta: 3 });
    expect(await screen.findByRole('cell', { name: '8' })).toBeTruthy();
  });

  it('will not remove more than there is, and sends a counted total as quantity', async () => {
    const api = stockApi();
    show(api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Adjust\s*stock of/ }));
    await user.click(screen.getByRole('radio', { name: 'Remove stock' }));
    await user.type(screen.getByLabelText(/How many/), '6');
    await user.click(screen.getByRole('button', { name: 'Save adjustment' }));
    expect(screen.getByText('Only 5 in stock.')).toBeTruthy();
    expect(api.adjust).not.toHaveBeenCalled();
    await user.click(screen.getByRole('radio', { name: 'Set the counted total' }));
    await user.clear(screen.getByLabelText(/Counted total/));
    await user.type(screen.getByLabelText(/Counted total/), '0');
    await user.click(screen.getByRole('button', { name: 'Save adjustment' }));
    expect(api.adjust).toHaveBeenCalledWith('v1', { reason: 'recount', quantity: 0 });
  });

  it('shows the api error and keeps the dialog open', async () => {
    show(
      stockApi({
        adjust: vi.fn(async () => fail(409, 'INSUFFICIENT_STOCK', 'Not that much in stock.')),
      }),
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Adjust\s*stock of/ }));
    await user.type(screen.getByLabelText(/How many/), '1');
    await user.click(screen.getByRole('button', { name: 'Save adjustment' }));
    expect(await screen.findByText('Not that much in stock.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save adjustment' })).toBeTruthy();
  });

  it('shows the history with reason, note and who', async () => {
    show(stockApi());
    await userEvent.click(await screen.findByRole('button', { name: /History\s*of/ }));
    const sheet = await screen.findByRole('dialog');
    expect(await within(sheet).findByText('Damaged')).toBeTruthy();
    expect(within(sheet).getByText('Torn strap')).toBeTruthy();
    expect(within(sheet).getByText(/· You/)).toBeTruthy();
  });

  it('says so to a role without the permission', async () => {
    show(stockApi({}, []));
    expect(await screen.findByText('Stock is not available to your role')).toBeTruthy();
  });
});
