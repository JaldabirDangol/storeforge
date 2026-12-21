import { ToastProvider, TooltipProvider } from '@storeforge/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { me, ok } from '../catalog/test-utils';
import type { AdminOrder, OrdersApi } from './api';
import { OrderDetail } from './order-detail';
import { OrderList } from './order-list';

afterEach(cleanup);

const npr = (amount: number) => ({ amount, currency: 'NPR' });
const order: AdminOrder = {
  id: '11111111-1111-4111-8111-111111111111',
  number: 1042,
  createdAt: '2026-12-17T10:00:00.000Z',
  status: 'pending',
  customerId: null,
  email: 'sita@shop.test',
  name: 'Sita K.',
  phone: '9800000000',
  province: 'Bagmati',
  district: 'Kathmandu',
  municipality: 'Kathmandu',
  street: 'Ward 4',
  landmark: null,
  lines: [],
  subtotal: npr(100),
  discount: null,
  discounts: [],
  delivery: { zoneName: 'Valley', rateName: 'Standard', price: npr(0) },
  total: npr(100),
  payment: {
    method: 'cod',
    status: 'pending',
    reference: null,
    confirmedAt: null,
    instructions: null,
  },
  fulfillment: null,
  refund: null,
  returns: [],
  events: [],
};

function fakeApi(permissions: string[]) {
  return {
    me: vi.fn(async () => ok(me(permissions))),
    list: vi.fn(async () =>
      ok({
        data: [
          {
            ...order,
            fulfillmentStatus: null,
            paymentMethod: 'cod' as const,
            paymentStatus: 'pending' as const,
          },
        ],
        page: { nextCursor: null, hasMore: false },
      }),
    ),
    get: vi.fn(async () => ok(order)),
    bulk: vi.fn(async () => ok({ succeeded: 1, failed: 0, results: [] })),
    act: vi.fn(async () => ok({ ...order, status: 'confirmed' as const })),
  } satisfies OrdersApi;
}

const show = (ui: React.ReactElement) =>
  render(
    <TestRouter
      path="/admin/orders"
      ui={
        <TooltipProvider>
          <ToastProvider>{ui}</ToastProvider>
        </TooltipProvider>
      }
    />,
  );

describe('orders screens', () => {
  it('lists orders and filters by fulfilment', async () => {
    const api = fakeApi(['orders:read']);
    show(<OrderList api={api} />);
    expect(await screen.findByRole('link', { name: '#1042' })).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Fulfilment'), 'to_ship');
    expect(api.list).toHaveBeenLastCalledWith({ fulfillment: 'to_ship' });
  });

  it('offers only what the role may do, and confirms an order', async () => {
    const api = fakeApi(['orders:read', 'orders:fulfil']);
    show(<OrderDetail api={api} orderId={order.id} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm order' }));
    expect(api.act).toHaveBeenCalledWith(order.id, { type: 'confirm' });
    expect(await screen.findByRole('button', { name: 'Mark as shipped' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark cash collected' })).toBeNull();
  });
});
