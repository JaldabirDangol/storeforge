import { TooltipProvider } from '@storeforge/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { me, ok } from '../catalog/test-utils';
import type { CustomerDetail, CustomersApi } from './api';
import { CustomerDetail as Detail } from './customer-detail';
import { CustomerList } from './customer-list';

afterEach(cleanup);

const sita: CustomerDetail = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'sita@shop.test',
  name: 'Sita K',
  phone: '9800000001',
  district: 'Kathmandu',
  orderCount: 1,
  totalSpent: { amount: 25000, currency: 'NPR' },
  lastOrderAt: '2026-12-10T10:00:00.000Z',
  createdAt: '2026-12-01T10:00:00.000Z',
  lastAddress: null,
};

const page = <T,>(data: T[]) => ok({ data, page: { nextCursor: null, hasMore: false } });

function fakeApi(permissions = ['customers:read']) {
  return {
    me: vi.fn(async () => ok(me(permissions))),
    list: vi.fn(async () => page([sita])),
    get: vi.fn(async () => ok(sita)),
    orders: vi.fn(async () =>
      page([
        {
          id: '22222222-2222-4222-8222-222222222222',
          number: 1042,
          status: 'pending' as const,
          paymentStatus: 'pending' as const,
          total: { amount: 25000, currency: 'NPR' },
          guest: true,
          createdAt: '2026-12-10T10:00:00.000Z',
        },
      ]),
    ),
    points: vi.fn(async () =>
      ok({
        enabled: true,
        balance: 40,
        entries: [
          {
            type: 'adjust' as const,
            points: 40,
            orderNumber: null,
            note: 'Goodwill',
            createdAt: '2026-12-10T10:00:00.000Z',
            expiresAt: null,
          },
        ],
      }),
    ),
    adjustPoints: vi.fn(async () => ok({ enabled: true, balance: 35, entries: [] as never[] })),
  } satisfies CustomersApi;
}

const show = (path: string, ui: React.ReactNode) =>
  render(<TestRouter path={path} ui={<TooltipProvider>{ui}</TooltipProvider>} />);

describe('dashboard customers', () => {
  it('lists customers and searches', async () => {
    const api = fakeApi();
    show('/admin/customers', <CustomerList api={api} />);
    expect(await screen.findByRole('link', { name: 'Sita K' })).toBeTruthy();
    await userEvent.type(screen.getByRole('searchbox', { name: /Search customers/ }), '980');
    await vi.waitFor(() => expect(api.list).toHaveBeenCalledWith('980', undefined));
  });

  it('shows a customer with their orders', async () => {
    show('/admin/customers', <Detail customerId={sita.id} api={fakeApi()} />);
    expect(await screen.findByRole('heading', { name: 'Sita K' })).toBeTruthy();
    expect(await screen.findByText('#1042')).toBeTruthy();
    expect(screen.getByText('Guest')).toBeTruthy();
  });

  it('shows the points and the ledger, and lets only those with the permission adjust them', async () => {
    const view = show('/admin/customers', <Detail customerId={sita.id} api={fakeApi()} />);
    expect(await screen.findByText('40 points')).toBeTruthy();
    expect(screen.getByText(/Adjusted by staff/)).toBeTruthy();
    expect(screen.getByText(/Goodwill/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Adjust' })).toBeNull();
    view.unmount();

    const api = fakeApi(['customers:read', 'loyalty:adjust']);
    show('/admin/customers', <Detail customerId={sita.id} api={api} />);
    await userEvent.type(await screen.findByLabelText(/Points to add/), '-5');
    await userEvent.type(screen.getByLabelText(/Reason/), 'Correction');
    await userEvent.click(screen.getByRole('button', { name: 'Adjust' }));
    await vi.waitFor(() =>
      expect(api.adjustPoints).toHaveBeenCalledWith(sita.id, -5, 'Correction'),
    );
    expect(await screen.findByText('35 points')).toBeTruthy();
  });

  it('tells a role without access', async () => {
    show('/admin/customers', <CustomerList api={fakeApi([])} />);
    expect(await screen.findByText('Customers are not available to your role')).toBeTruthy();
  });
});
