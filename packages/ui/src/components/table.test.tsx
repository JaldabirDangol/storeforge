import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableState,
} from './table.js';

afterEach(cleanup);

function Orders({ state }: { state?: 'loading' | 'empty' | 'error' }) {
  const onSort = vi.fn();
  return (
    <Table caption="Orders" busy={state === 'loading'}>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Order</TableHeaderCell>
          <TableHeaderCell align="right" sort={{ direction: 'descending', onSort }}>
            Total
          </TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {state ? (
          <TableState columns={2} state={state} rows={3}>
            {state === 'empty' ? 'No orders yet.' : 'Could not load orders.'}
          </TableState>
        ) : (
          <TableRow>
            <TableCell>#1042</TableCell>
            <TableCell numeric>Rs 3,300</TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

describe('Table', () => {
  it('is a captioned table with scoped headers and aria-sort', async () => {
    render(<Orders />);
    const table = screen.getByRole('table', { name: 'Orders' });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers[0]?.getAttribute('scope')).toBe('col');
    expect(headers[1]?.getAttribute('aria-sort')).toBe('descending');
    expect(within(headers[1] as HTMLElement).getByRole('button', { name: 'Total' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Rs 3,300' }).className).toContain('text-right');
  });

  it('shows skeleton rows and aria-busy while loading', () => {
    const { container } = render(<Orders state="loading" />);
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
    expect(container.querySelectorAll('[data-slot="skeleton-row"]')).toHaveLength(3);
  });

  it('shows empty and error rows spanning every column', () => {
    const { rerender } = render(<Orders state="empty" />);
    expect(screen.getByText('No orders yet.').closest('td')?.getAttribute('colspan')).toBe('2');
    rerender(<Orders state="error" />);
    expect(screen.getByRole('alert').textContent).toBe('Could not load orders.');
  });

  it('calls onSort from the header button', async () => {
    const onSort = vi.fn();
    render(
      <Table caption="Products">
        <TableHead>
          <TableRow>
            <TableHeaderCell sort={{ direction: 'none', onSort }}>Name</TableHeaderCell>
          </TableRow>
        </TableHead>
      </Table>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(onSort).toHaveBeenCalledOnce();
  });
});
