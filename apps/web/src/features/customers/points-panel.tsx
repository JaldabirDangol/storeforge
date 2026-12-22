/** A customer's points on the customer page: balance, ledger, and (for owners and admins) an adjustment. */
import { Button, Input, Skeleton } from '@storeforge/ui';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import type { CustomersApi, PointsAccount } from './api';

type Account = PointsAccount;

const TYPES: Record<Account['entries'][number]['type'], string> = {
  earn: 'Earned',
  redeem: 'Spent',
  restore: 'Given back',
  reverse: 'Taken back',
  referral: 'Referral',
  expire: 'Expired',
  adjust: 'Adjusted by staff',
};

export function PointsPanel({
  customerId,
  canAdjust,
  api,
}: {
  customerId: string;
  canAdjust: boolean;
  api: CustomersApi;
}) {
  const { state, retry, replace } = useResource(() => api.points(customerId), customerId);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.status === 'loading') return <Skeleton className="mb-6 h-24 w-full" />;
  if (state.status === 'error') {
    return (
      <div role="alert" className="mb-6">
        <ErrorMessage error={state.error} what="the points" />
        <Button onClick={retry}>Try again</Button>
      </div>
    );
  }
  const account = state.data;
  if (!account.enabled) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const points = Number(data.get('points'));
    setBusy(true);
    setError(null);
    setDone(false);
    const result = await api.adjustPoints(
      customerId,
      points,
      String(data.get('reason') ?? '').trim(),
    );
    setBusy(false);
    if (result.ok) {
      replace(result.data, null);
      form.reset();
      setDone(true);
    } else {
      setError(result.message);
    }
  }

  return (
    <section aria-labelledby="points" className="mb-6">
      <h2 id="points" className="mb-2 text-lg font-medium">
        Loyalty points
      </h2>
      <p className="mb-3 text-2xl font-semibold">{account.balance} points</p>
      {canAdjust ? (
        <form
          className="mb-4 flex max-w-xl flex-wrap items-end gap-2"
          onSubmit={(e) => void submit(e)}
        >
          <Input
            name="points"
            type="number"
            step={1}
            required
            label="Points to add (or take off, with a minus)"
          />
          <Input name="reason" required minLength={3} maxLength={300} label="Reason" />
          <Button type="submit" disabled={busy}>
            Adjust
          </Button>
          {done ? <p role="status">Points adjusted.</p> : null}
          {error ? (
            <p role="alert" className="w-full text-danger">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
      {account.entries.length === 0 ? (
        <p className="text-text-muted">No points yet.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {account.entries.map((e, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
              <span>
                {TYPES[e.type]}
                {e.orderNumber ? `, order #${e.orderNumber}` : ''}
                {e.note ? <span className="text-text-muted">: {e.note}</span> : null}
              </span>
              <span className="tabular">
                {e.points > 0 ? '+' : ''}
                {e.points} <span className="text-text-muted">{shortDate(e.createdAt)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
