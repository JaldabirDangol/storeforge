import { ToastProvider, TooltipProvider } from '@storeforge/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import type { CatalogApi } from '../catalog/api';
import { OfferLines, timeLeft } from '../store/offers';
import type { PromotionsApi } from './api';
import { PromotionList } from './promotion-list';

const ok = <T,>(data: T) => ({ ok: true as const, data, etag: null });

function show(permissions: string[]) {
  const api = {
    me: vi.fn(async () => ok({ permissions })),
    list: vi.fn(async () => ok({ data: [], page: { nextCursor: null, hasMore: false } })),
    create: vi.fn(async () => ok({})),
    update: vi.fn(),
    remove: vi.fn(),
  } as unknown as PromotionsApi;
  const catalog = {
    listProducts: vi.fn(async () => ok({ data: [], page: { nextCursor: null, hasMore: false } })),
    listCategories: vi.fn(async () => ok({ data: [], page: { nextCursor: null, hasMore: false } })),
  } as unknown as CatalogApi;
  render(
    <TestRouter
      path="/admin/offers"
      ui={
        <TooltipProvider>
          <ToastProvider>
            <PromotionList api={api} catalog={catalog} />
          </ToastProvider>
        </TooltipProvider>
      }
    />,
  );
  return api;
}

describe('PromotionList', () => {
  it('sends a spend-and-save offer with its amounts in minor units', async () => {
    const api = show(['discounts:manage']);
    await userEvent.click((await screen.findAllByRole('button', { name: 'Add offer' }))[0]!);
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /Kind of offer/ }),
      'order_discount',
    );
    await userEvent.type(screen.getByRole('textbox', { name: /^Name/ }), 'Big basket');
    await userEvent.type(screen.getByRole('textbox', { name: /Percent off/ }), '5');
    await userEvent.type(screen.getByRole('textbox', { name: /Minimum spend/ }), '2000');
    await userEvent.click(screen.getAllByRole('button', { name: 'Add offer' }).at(-1)!);
    expect(api.create).toHaveBeenCalledWith({
      kind: 'order_discount',
      name: 'Big basket',
      active: true,
      startsAt: null,
      endsAt: null,
      perCustomerLimit: null,
      minimumSubtotal: { amount: 200000, currency: 'NPR' },
      value: { type: 'percent', percentOff: 5 },
    });
  });

  it('tells a role without discounts:manage that offers are not theirs', async () => {
    show([]);
    expect(await screen.findByText('Offers are not available to your role')).toBeTruthy();
  });
});

describe('offers in the shop', () => {
  it('counts down and lists what was taken off', () => {
    expect(timeLeft(3_723_000)).toBe('01:02:03');
    expect(timeLeft(90_000_000)).toBe('1d 01:00:00');
    expect(timeLeft(-5)).toBe('00:00:00');
    render(
      <OfferLines
        offers={[
          { kind: 'code', name: 'DASHAIN', amount: { amount: 500, currency: 'NPR' } },
          { kind: 'free_shipping', name: 'Over 2000', amount: { amount: 100, currency: 'NPR' } },
        ]}
      />,
    );
    expect(screen.getByText('Discount DASHAIN')).toBeTruthy();
    expect(screen.getByText('Free delivery: Over 2000')).toBeTruthy();
  });
});
