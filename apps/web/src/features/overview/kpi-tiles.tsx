import { Button, Money, Skeleton } from '@storeforge/ui';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { useResource } from '../catalog/use-resource';
import { browserOverviewApi, type OverviewApi, type SalesOverview } from './api';

const VS = 'on the previous 30 days';

/**
 * The overview's four key figures from real orders: revenue, orders and average order for the
 * last 30 days against the 30 before, and cash on delivery still to collect. Two by two on
 * phones and from 1280 px, four across in between (as in the overview mockup).
 */
export function KpiTiles({ api: injected }: { api?: OverviewApi }) {
  const api = useMemo(() => injected ?? browserOverviewApi(), [injected]);
  const { state, retry } = useResource(() => api.sales(), 'sales');

  return (
    <section aria-labelledby="kpi-heading" aria-busy={state.status === 'loading'} className="mb-6">
      <h2 id="kpi-heading" className="mb-2 text-base font-semibold text-text-primary">
        Last 30 days
      </h2>
      {state.status === 'error' ? (
        <div className="rounded-md border border-border bg-surface p-4 text-text-secondary">
          <ErrorMessage error={state.error} what="your sales figures" />
          <Button className="mt-3" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : (
        <dl className="grid grid-cols-2 overflow-hidden rounded-md border border-border bg-surface sm:grid-cols-4 xl:grid-cols-2">
          {state.status === 'loading' ? <Placeholders /> : <Figures data={state.data} />}
        </dl>
      )}
    </section>
  );
}

function Figures({ data }: { data: SalesOverview }) {
  const { current, previous, cashToCollect } = data;
  const cash = cashToCollect;
  return (
    <>
      <Tile label="Revenue" value={<Money value={current.revenue} />}>
        <Change now={current.revenue.amount} before={previous.revenue.amount} />
      </Tile>
      <Tile label="Orders" value={<span className="tabular">{current.orders}</span>}>
        <Change now={current.orders} before={previous.orders} count />
      </Tile>
      <Tile
        label="Average order"
        value={current.averageOrder ? <Money value={current.averageOrder} /> : 'No orders yet'}
      >
        {current.averageOrder && previous.averageOrder ? (
          <Change now={current.averageOrder.amount} before={previous.averageOrder.amount} />
        ) : (
          <span>No orders to compare in the previous 30 days</span>
        )}
      </Tile>
      <Tile
        label="Cash still to collect"
        value={<Money value={cash.amount} className={cash.orders > 0 ? 'text-warning' : ''} />}
      >
        {cash.orders === 0 ? (
          <span>No cash on delivery orders waiting</span>
        ) : (
          <span className="tabular">
            {plural(cash.orders, 'order')}, {cash.withCourier} with couriers
          </span>
        )}
      </Tile>
    </>
  );
}

function Tile({
  label,
  value,
  children,
}: {
  label: string;
  value: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 border-border px-4 py-4 [&:nth-child(-n+2)]:border-b sm:[&:nth-child(-n+2)]:border-b-0 xl:[&:nth-child(-n+2)]:border-b odd:border-r sm:border-r sm:last:border-r-0 xl:even:border-r-0">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-text-primary">{value}</dd>
      <dd className="mt-1 text-xs text-text-secondary">{children}</dd>
    </div>
  );
}

function Placeholders() {
  return (
    <>
      {['Revenue', 'Orders', 'Average order', 'Cash still to collect'].map((label) => (
        <Tile key={label} label={label} value={<Skeleton className="h-8 w-24" />}>
          <Skeleton className="h-3 w-32" />
        </Tile>
      ))}
    </>
  );
}

/** "+12.4% on the previous 30 days", or "+9" for a count; nothing to compare reads as words. */
export function Change({
  now,
  before,
  count = false,
}: {
  now: number;
  before: number;
  count?: boolean;
}) {
  if (before === 0) {
    return (
      <span>{now === 0 ? 'No orders in either period' : 'No sales in the previous 30 days'}</span>
    );
  }
  const diff = now - before;
  if (diff === 0) return <span>Same as the previous 30 days</span>;
  const text = count ? Math.abs(diff).toString() : `${percent(Math.abs(diff), before)}%`;
  const up = diff > 0;
  return (
    <span>
      <span className={up ? 'font-medium text-success' : 'font-medium text-danger'}>
        <span className="sr-only">{up ? 'Up ' : 'Down '}</span>
        <span aria-hidden="true">{up ? '+' : '\u2212'}</span>
        <span className="tabular">{text}</span>
      </span>{' '}
      {VS}
    </span>
  );
}

/** `part / whole` as a percentage with one decimal, from integers (no float drift). */
export function percent(part: number, whole: number): string {
  const tenths = Math.round((part * 1000) / whole);
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
