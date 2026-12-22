import { Banner, Money } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useResource } from '../catalog/use-resource';
import { browserOverviewApi, type OverviewApi } from './api';

/**
 * Refunds still to send back, with those for payments that arrived after the order was
 * cancelled. Quiet when nothing is owed, and for staff who may not send refunds.
 */
export function RefundsOwedNotice({ api: injected }: { api?: OverviewApi }) {
  const api = useMemo(() => injected ?? browserOverviewApi(), [injected]);
  const { state } = useResource(() => api.refundsOwed(), 'refunds-owed');
  if (state.status !== 'ready' || state.data.count === 0) return null;
  const { count, late, amount, items } = state.data;
  return (
    <section aria-labelledby="refunds-owed-heading" className="mb-6">
      <Banner tone="warning" title="Needs refund">
        <p id="refunds-owed-heading">
          {count === 1 ? '1 refund' : `${count} refunds`} to send back, <Money value={amount} /> in
          all
          {late > 0
            ? `. ${late === 1 ? '1 is a payment' : `${late} are payments`} that arrived after the order was cancelled.`
            : '.'}
        </p>
        <ul className="mt-2">
          {items.map((i) => (
            <li key={i.refundId}>
              <Link to="/admin/orders/$orderId" params={{ orderId: i.orderId }}>
                Order #{i.orderNumber}
              </Link>
              : <Money value={i.amount} />
              {i.late ? ' (paid after it was cancelled)' : ''}
            </li>
          ))}
        </ul>
      </Banner>
    </section>
  );
}
