import { ToastProvider, TooltipProvider } from '@storeforge/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { fail, me, ok } from '../catalog/test-utils';
import type { Discount, DiscountsApi } from './api';
import { DiscountList } from './discount-list';

afterEach(cleanup);

const discount = (over: Partial<Discount> = {}): Discount => ({
  id: '11111111-1111-4111-8111-111111111111',
  code: 'DASHAIN10',
  type: 'percent',
  percentOff: 10,
  amountOff: null,
  minimumOrder: null,
  startsAt: null,
  endsAt: null,
  usageLimit: 5,
  usedCount: 2,
  perCustomerLimit: null,
  firstOrderOnly: false,
  active: true,
  status: 'active',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});

function fakeApi(rows: Discount[], permissions = ['discounts:manage']) {
  return {
    me: vi.fn(async () => ok(me(permissions))),
    list: vi.fn(async () => ok({ data: rows, page: { nextCursor: null, hasMore: false } })),
    create: vi.fn(async () => ok(discount())),
    update: vi.fn(async () => ok(discount())),
    remove: vi.fn(async () => ok(null)),
  } satisfies DiscountsApi;
}

const show = (api: DiscountsApi) =>
  render(
    <TestRouter
      path="/admin/discounts"
      ui={
        <TooltipProvider>
          <ToastProvider>
            <DiscountList api={api} />
          </ToastProvider>
        </TooltipProvider>
      }
    />,
  );

describe('DiscountList', () => {
  it('lists codes with status and uses; a used code cannot be deleted', async () => {
    show(fakeApi([discount()]));
    expect(await screen.findByRole('cell', { name: 'DASHAIN10' })).toBeTruthy();
    expect(screen.getByText('10% off')).toBeTruthy();
    expect(screen.getByText('2 of 5')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
  });

  it('sends a fixed amount in minor units', async () => {
    const api = fakeApi([]);
    show(api);
    await userEvent.click((await screen.findAllByRole('button', { name: 'Add code' }))[0]!);
    await userEvent.type(screen.getByRole('textbox', { name: /^Code/ }), 'save50');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Type/ }), 'fixed');
    await userEvent.type(screen.getByRole('textbox', { name: /Amount off/ }), '50.5');
    await userEvent.click(screen.getAllByRole('button', { name: 'Add code' }).at(-1)!);
    expect(api.create).toHaveBeenCalledWith({
      code: 'SAVE50',
      type: 'fixed',
      amountOff: { amount: 5050, currency: 'NPR' },
      minimumOrder: null,
      startsAt: null,
      endsAt: null,
      usageLimit: null,
      active: true,
      perCustomerLimit: null,
      firstOrderOnly: false,
    });
  });

  it('shows the field error the API returns', async () => {
    const api = fakeApi([discount({ usedCount: 0 })]);
    api.update.mockResolvedValue(
      fail(422, 'INVALID_DISCOUNT', 'Invalid', { usageLimit: 'below_used_count' }) as never,
    );
    show(api);
    await userEvent.click(await screen.findByRole('button', { name: /Edit/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save code' }));
    expect(await screen.findByText(/already been used more often/)).toBeTruthy();
  });

  it('tells a role without the permission', async () => {
    show(fakeApi([], []));
    expect(await screen.findByText(/not available to your role/)).toBeTruthy();
  });
});
