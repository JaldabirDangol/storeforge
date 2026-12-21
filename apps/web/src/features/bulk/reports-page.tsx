import {
  Banner,
  Button,
  Input,
  Money,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  formatMoney,
} from '@storeforge/ui';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { useResource } from '../catalog/use-resource';
import { useBulkApi, type BulkApi, type SalesReport } from './api';

/** Sales, profit and best and worst sellers for a range of days in the store's time zone. */
export function ReportsPage({ api: injected }: { api?: BulkApi }) {
  const api = useBulkApi(injected);
  const me = useResource(() => api.me(), 'me');
  const [range, setRange] = useState<{ from?: string; to?: string }>({});
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { state, retry } = useResource(() => api.salesReport(range), JSON.stringify(range));

  const permissions = me.state.status === 'ready' ? me.state.data.permissions : null;
  if (permissions && !permissions.includes('products:read')) {
    return (
      <>
        <PageHeader title="Reports" />
        <Banner tone="info" title="Reports are not available to your role">
          Ask the store owner for the Manager role.
        </Banner>
      </>
    );
  }

  function show(e: FormEvent) {
    e.preventDefault();
    setRange({ ...(from ? { from } : {}), ...(to ? { to } : {}) });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reports"
        description="Sales for the days you choose. The last 30 days unless you say otherwise."
      />
      <form onSubmit={show} className="flex flex-wrap items-end gap-3">
        <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <Button type="submit">Show</Button>
        {permissions?.includes('customers:export') ? (
          <a
            download
            href={`/api/v1/admin/reports/orders/export?${new URLSearchParams(range).toString()}`}
          >
            Export these orders (CSV)
          </a>
        ) : null}
      </form>
      {state.status === 'loading' ? <p>Adding up…</p> : null}
      {state.status === 'error' ? (
        <div className="flex flex-col items-start gap-2">
          {state.error.code === 'INVALID_RANGE' ? (
            <p role="alert">Choose a range of up to a year, with the first day first.</p>
          ) : (
            <ErrorMessage error={state.error} what="the report" />
          )}
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : null}
      {state.status === 'ready' ? <Report data={state.data} /> : null}
    </div>
  );
}

function Report({ data }: { data: SalesReport }) {
  const { profit } = data;
  const soldDays = data.days.filter((d) => d.orders > 0);
  return (
    <>
      <p className="text-sm text-text-secondary">
        {data.from} to {data.to} ({data.timezone})
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Figure
          label="Revenue"
          value={<Money value={data.revenue} />}
          note="After refunds of returns"
        />
        <Figure label="Orders" value={data.orders} />
        <Figure
          label="Average order"
          value={data.averageOrder ? <Money value={data.averageOrder} /> : 'No orders'}
        />
        <Figure
          label="Cancellation rate"
          value={
            data.cancellationRate === null
              ? 'No orders'
              : `${(data.cancellationRate * 100).toFixed(1)}%`
          }
          note={`${data.cancelledOrders} cancelled`}
        />
        <Figure
          label="Profit on goods"
          value={profit.costedUnits === 0 ? 'No cost prices' : formatMoney(profit.profit)}
          note={
            profit.uncostedUnits > 0
              ? `${profit.uncostedUnits} units sold without a cost price are left out`
              : `Sales ${formatMoney(profit.sales)}, cost ${formatMoney(profit.cost)}`
          }
        />
      </dl>
      <Products title="Best sellers" rows={data.bestSellers} />
      <Products title="Worst sellers" rows={data.worstSellers} />
      <section>
        <h2 className="mb-2 font-semibold">Days with orders</h2>
        <Table caption="Sales by day" compact>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Day</TableHeaderCell>
              <TableHeaderCell align="right">Orders</TableHeaderCell>
              <TableHeaderCell align="right">Revenue</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {soldDays.map((d) => (
              <TableRow key={d.date}>
                <TableCell>{d.date}</TableCell>
                <TableCell numeric>{d.orders}</TableCell>
                <TableCell align="right">
                  <Money value={d.revenue} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </>
  );
}

function Figure({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded-md border border-border bg-surface p-4">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold">{value}</dd>
      {note ? <dd className="mt-1 text-xs text-text-secondary">{note}</dd> : null}
    </div>
  );
}

function Products({ title, rows }: { title: string; rows: SalesReport['bestSellers'] }) {
  return (
    <section>
      <h2 className="mb-2 font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-text-secondary">Nothing to show for these days.</p>
      ) : (
        <Table caption={title} compact>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Product</TableHeaderCell>
              <TableHeaderCell align="right">Units</TableHeaderCell>
              <TableHeaderCell align="right">Sales</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.productId ?? r.title}>
                <TableCell>{r.title}</TableCell>
                <TableCell numeric>{r.units}</TableCell>
                <TableCell align="right">
                  <Money value={r.sales} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
