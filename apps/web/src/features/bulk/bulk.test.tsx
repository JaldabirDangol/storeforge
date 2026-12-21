import { ToastProvider, TooltipProvider } from '@storeforge/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { me, ok } from '../catalog/test-utils';
import { orderIds, toCollect } from '../orders/print-sheets';
import type { BulkApi } from './api';
import { ImportPage } from './import-page';

afterEach(cleanup);

const result = {
  dryRun: true,
  applied: false,
  rows: 1,
  productsCreated: 1,
  productsUpdated: 0,
  variantsUpdated: 0,
  errors: [],
};

describe('import screen', () => {
  it('only imports a file that was checked and has no errors', async () => {
    const importProducts = vi.fn(async (_csv: string, dryRun: boolean) =>
      ok({ ...result, dryRun, applied: !dryRun }),
    );
    const api = {
      me: async () => ok(me(['products:read', 'products:write'])),
      importProducts,
    } as unknown as BulkApi;
    render(
      <TestRouter
        path="/admin/import"
        ui={
          <TooltipProvider>
            <ToastProvider>
              <ImportPage api={api} />
            </ToastProvider>
          </TooltipProvider>
        }
      />,
    );
    const button = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Import' });
    const input = await screen.findByLabelText('CSV file');
    expect(button().disabled).toBe(true);
    await userEvent.upload(input, new File(['title,price\nA,1'], 'p.csv', { type: 'text/csv' }));
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }));
    expect(importProducts).toHaveBeenLastCalledWith('title,price\nA,1', true);
    await userEvent.click(button());
    expect(importProducts).toHaveBeenLastCalledWith('title,price\nA,1', false);
    expect(await screen.findByText('Imported')).toBeTruthy();
  });
});

describe('print sheets', () => {
  it('takes only order ids from the address', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(orderIds(`${id},${id},../x,`)).toEqual([id]);
    expect(orderIds(5)).toEqual([]);
  });

  it('tells the courier to collect only unpaid cash on delivery', () => {
    const order = (method: 'cod' | 'bank_transfer', status: 'pending' | 'paid') =>
      ({
        payment: { method, status },
        total: { amount: 125_000, currency: 'NPR' },
      }) as Parameters<typeof toCollect>[0];
    expect(toCollect(order('cod', 'pending'))).toContain('1,250');
    expect(toCollect(order('cod', 'paid'))).toContain('Collect nothing');
    expect(toCollect(order('bank_transfer', 'pending'))).toContain('not received');
  });
});
