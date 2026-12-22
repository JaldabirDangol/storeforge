import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fail, ok } from '../catalog/test-utils';
import type { OverviewApi, SalesOverview } from './api';
import { KpiTiles, percent } from './kpi-tiles';

afterEach(cleanup);

const npr = (amount: number) => ({ amount, currency: 'NPR' });
const figures: SalesOverview = {
  timezone: 'Asia/Kathmandu',
  current: {
    from: '2026-11-20',
    to: '2026-12-19',
    revenue: npr(48_235_000),
    orders: 186,
    averageOrder: npr(259_328),
  },
  previous: {
    from: '2026-10-21',
    to: '2026-11-19',
    revenue: npr(42_916_000),
    orders: 177,
    averageOrder: npr(264_000),
  },
  cashToCollect: { amount: npr(3_820_000), orders: 17, withCourier: 12 },
};

const fakeApi = (result: Awaited<ReturnType<OverviewApi['sales']>>) => ({
  sales: vi.fn(async () => result),
  refundsOwed: vi.fn(),
});

/** The text of the tile whose label is `label`. */
async function tile(label: string): Promise<string> {
  await waitFor(() =>
    expect(screen.getByRole('region', { name: 'Last 30 days' }).getAttribute('aria-busy')).toBe(
      'false',
    ),
  );
  const term = await screen.findByText(label, { selector: 'dt' });
  return term.parentElement!.textContent ?? '';
}

describe('KpiTiles', () => {
  it('shows the four figures with their change on the previous 30 days', async () => {
    render(<KpiTiles api={fakeApi(ok(figures))} />);
    expect(await tile('Revenue')).toMatch(/Rs\s4,82,350.*Up \+12\.4% on the previous 30 days/);
    expect(await tile('Orders')).toMatch(/186.*Up \+9 on the previous 30 days/);
    expect(await tile('Average order')).toMatch(/Rs\s2,593\.28.*Down −1\.8%/);
    expect(await tile('Cash still to collect')).toMatch(/Rs\s38,200.*17 orders, 12 with couriers/);
    expect(screen.getAllByRole('definition')).toHaveLength(8);
  });

  it('says so when there is nothing yet', async () => {
    const empty: SalesOverview = {
      ...figures,
      current: { ...figures.current, revenue: npr(0), orders: 0, averageOrder: null },
      previous: { ...figures.previous, revenue: npr(0), orders: 0, averageOrder: null },
      cashToCollect: { amount: npr(0), orders: 0, withCourier: 0 },
    };
    render(<KpiTiles api={fakeApi(ok(empty))} />);
    expect(await tile('Revenue')).toMatch(/Rs\s0.*No orders in either period/);
    expect(await tile('Average order')).toMatch(/No orders yet/);
    expect(await tile('Cash still to collect')).toMatch(/No cash on delivery orders waiting/);
  });

  it('shows the error with a retry', async () => {
    const api = fakeApi(fail(500, 'INTERNAL_ERROR', 'Something went wrong'));
    render(<KpiTiles api={api} />);
    const region = await screen.findByRole('region', { name: 'Last 30 days' });
    expect(await within(region).findByText('We could not load your sales figures.')).toBeTruthy();
    api.sales.mockResolvedValueOnce(ok(figures));
    await userEvent.click(within(region).getByRole('button', { name: 'Try again' }));
    expect(await tile('Orders')).toMatch(/186/);
    expect(api.sales).toHaveBeenCalledTimes(2);
  });
});

describe('percent', () => {
  it('rounds to one decimal from integers', () => {
    expect(percent(5_319_000, 42_916_000)).toBe('12.4');
    expect(percent(1, 3)).toBe('33.3');
    expect(percent(2, 3)).toBe('66.7');
    expect(percent(5, 5)).toBe('100.0');
  });
});
