import { ToastProvider, TooltipProvider } from '@storeforge/ui';
import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { fail, me, ok } from '../catalog/test-utils';
import type { AdminOrder, InvoiceApi, OrderInvoice, OrdersApi } from './api';
import { InvoicePage, invoiceDate } from './invoice';
import { OrderDetail } from './order-detail';

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-theme');
  vi.restoreAllMocks();
});

const npr = (amount: number) => ({ amount, currency: 'NPR' });
const ORDER_ID = '11111111-1111-4111-8111-111111111111';

function invoice(over: Partial<OrderInvoice> = {}): OrderInvoice {
  return {
    store: {
      name: 'Himal Crafts',
      email: 'hello@himal.test',
      phone: '01-5550100',
      logoUrl: '/api/v1/admin/orders/invoice-logo/0123456789abcdef0123456789abcdef/w400.webp',
    },
    timezone: 'Asia/Kathmandu',
    number: 1042,
    // 20:30 UTC is already the next day in Kathmandu (UTC+05:45).
    placedAt: '2026-12-18T20:30:00.000Z',
    status: 'pending',
    customer: {
      name: 'Sita Sharma',
      email: 'sita@buyer.test',
      phone: '9800000001',
      province: 'Bagmati',
      district: 'Lalitpur',
      municipality: 'Lalitpur',
      street: 'Ward 3, Pulchowk',
      landmark: 'the bus stop',
    },
    lines: [
      {
        productTitle: 'Dhaka topi',
        variantLabel: 'Red',
        sku: 'TOPI-R',
        unitPrice: npr(125000),
        quantity: 2,
        lineTotal: npr(250000),
      },
    ],
    subtotal: npr(250000),
    discount: { code: 'DASHAIN', amount: npr(25000) },
    discounts: [{ kind: 'code', name: 'DASHAIN', amount: npr(25000) }],
    delivery: { zoneName: 'Valley', rateName: 'Standard', price: npr(10000) },
    total: npr(235000),
    payment: { method: 'cod', status: 'pending', reference: null, confirmedAt: null },
    refund: null,
    ...over,
  };
}

const fakeApi = (result = ok(invoice())) =>
  ({ invoice: vi.fn(async () => result) }) satisfies InvoiceApi;

const show = (api: InvoiceApi) =>
  render(<TestRouter path="/admin/orders" ui={<InvoicePage orderId={ORDER_ID} api={api} />} />);

describe('invoice page', () => {
  it("prints the store, the customer, the items and the totals from the order's snapshot", async () => {
    const api = fakeApi();
    show(api);
    const sheet = await screen.findByRole('article', { name: 'Invoice for order #1042' });
    expect(api.invoice).toHaveBeenCalledWith(ORDER_ID);
    const text = sheet.textContent!.replace(/\u00a0/g, ' ');

    expect(within(sheet).getByRole('img', { name: 'Himal Crafts logo' })).toBeTruthy();
    expect(text).toContain('01-5550100 · hello@himal.test');
    expect(text).toContain('#1042');
    expect(text).toContain('19 December 2026');
    expect(text).toContain('Ward 3, Pulchowk, Near the bus stop, Lalitpur, Lalitpur, Bagmati');
    expect(text).toContain('Dhaka topi (Red)');
    expect(text).toContain('SKU TOPI-R');
    expect(text).toContain('Rs 1,250');
    expect(text).toContain('Discount (DASHAIN)');
    expect(text).toContain('Delivery (Valley, Standard)');
    expect(text).toContain('Total (NPR)');
    expect(text).toContain('Rs 2,350');
    expect(text).toContain('Cash on delivery: to be paid when the order is delivered.');
    expect(text).not.toContain('Cancelled');
  });

  it('marks a cancelled order and shows the refund due', async () => {
    show(
      fakeApi(
        ok(
          invoice({
            status: 'cancelled',
            payment: {
              method: 'bank_transfer',
              status: 'paid',
              reference: 'NB-77',
              confirmedAt: '2026-12-19T05:00:00.000Z',
            },
            refund: { amount: npr(235000), paidAt: null },
          }),
        ),
      ),
    );
    const sheet = await screen.findByRole('article');
    const text = sheet.textContent!.replace(/\u00a0/g, ' ');
    expect(text).toContain('Cancelled: this order will not be delivered');
    expect(text).toContain('Bank transfer: paid on 19 December 2026, reference NB-77.');
    expect(text).toContain('Refund due: Rs 2,350.');
  });

  it('shows no logo that is not https or our own API', async () => {
    show(fakeApi(ok(invoice({ store: { ...invoice().store, logoUrl: 'javascript:alert(1)' } }))));
    await screen.findByRole('article');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('prints on request and is always light while open', async () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const view = show(fakeApi());
    await userEvent.click(await screen.findByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalledOnce();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.title).toBe('Invoice 1042');
    expect(screen.getByRole('link', { name: 'Back to the order' }).getAttribute('href')).toBe(
      `/admin/orders/${ORDER_ID}`,
    );
    view.unmount();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('says when the invoice cannot be loaded and offers to try again', async () => {
    const api = fakeApi(fail(404, 'NOT_FOUND', 'Order not found'));
    show(api);
    expect(await screen.findByText('We could not load this invoice.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(api.invoice).toHaveBeenCalledTimes(2);
  });
});

describe('invoiceDate', () => {
  it("uses the store's time zone and survives an unknown one", () => {
    expect(invoiceDate('2026-12-18T20:30:00.000Z', 'Asia/Kathmandu')).toBe('19 December 2026');
    expect(invoiceDate('2026-12-18T20:30:00.000Z', 'Not/AZone')).toMatch(/December 2026$/);
  });
});

describe('order detail', () => {
  it('links to the printable invoice', async () => {
    const order = {
      id: ORDER_ID,
      number: 1042,
      createdAt: '2026-12-17T10:00:00.000Z',
      status: 'pending',
      customerId: null,
      email: 'sita@buyer.test',
      name: 'Sita Sharma',
      phone: '9800000001',
      province: 'Bagmati',
      district: 'Lalitpur',
      municipality: 'Lalitpur',
      street: 'Ward 3',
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
    } satisfies AdminOrder;
    const api = {
      me: vi.fn(async () => ok(me(['orders:read']))),
      list: vi.fn(async () => ok({ data: [], page: { nextCursor: null, hasMore: false } })),
      get: vi.fn(async () => ok(order)),
      bulk: vi.fn(async () => ok({ succeeded: 1, failed: 0, results: [] })),
      act: vi.fn(async () => ok(order)),
    } satisfies OrdersApi;
    render(
      <TestRouter
        path="/admin/orders"
        ui={
          <TooltipProvider>
            <ToastProvider>
              <OrderDetail api={api} orderId={ORDER_ID} />
            </ToastProvider>
          </TooltipProvider>
        }
      />,
    );
    const link = await screen.findByRole('link', { name: 'Print invoice' });
    expect(link.getAttribute('href')).toBe(`/admin/orders/${ORDER_ID}/invoice`);
  });
});
