// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OverviewApi } from './api';
import { RefundsOwedNotice } from './refunds-owed';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
}));

afterEach(cleanup);

const npr = (amount: number) => ({ amount, currency: 'NPR' });
const api = (data: unknown) =>
  ({
    refundsOwed: vi.fn(async () => data),
    sales: vi.fn(),
  }) as unknown as OverviewApi;

describe('the refunds owed notice', () => {
  it('lists what is owed and marks payments that came after a cancellation', async () => {
    render(
      <RefundsOwedNotice
        api={api({
          ok: true,
          data: {
            count: 2,
            late: 1,
            amount: npr(300_000),
            items: [
              {
                refundId: 'r1',
                orderId: 'o1',
                orderNumber: 1001,
                amount: npr(260_000),
                reason: 'Paid after the order was cancelled',
                late: true,
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            ],
          },
        })}
      />,
    );
    await waitFor(() => expect(screen.getByText('Needs refund')).toBeTruthy());
    expect(screen.getByText(/2 refunds to send back/)).toBeTruthy();
    expect(screen.getByText(/paid after it was cancelled/)).toBeTruthy();
    expect(screen.getByText('Order #1001')).toBeTruthy();
  });

  it('shows nothing when nothing is owed', async () => {
    const none = api({ ok: true, data: { count: 0, late: 0, amount: npr(0), items: [] } });
    const { container } = render(<RefundsOwedNotice api={none} />);
    await waitFor(() => expect(none.refundsOwed).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('shows nothing to a staff member who may not see it', async () => {
    const denied = api({ ok: false, status: 403, code: 'FORBIDDEN', message: 'No', fields: {} });
    const { container } = render(<RefundsOwedNotice api={denied} />);
    await waitFor(() => expect(denied.refundsOwed).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
