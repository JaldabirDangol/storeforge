import {
  Button,
  EmptyState,
  Input,
  Money,
  PageHeader,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableState,
} from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { browserOrdersApi, type OrderListParams, type OrdersApi } from './api';
import { FulfillmentBadge, PaymentBadge } from './status';

const COLUMNS = 6;

/** One select per filter; `value` is the query the choice stands for. */
const FILTERS: {
  key: 'fulfillment' | 'status' | 'paymentMethod' | 'paymentStatus';
  label: string;
  options: [string, string][];
}[] = [
  {
    key: 'fulfillment',
    label: 'Fulfilment',
    options: [
      ['to_ship', 'To ship'],
      ['out_for_delivery', 'Out for delivery'],
      ['delivered', 'Delivered'],
    ],
  },
  {
    key: 'status',
    label: 'Status',
    options: [
      ['pending', 'Pending'],
      ['confirmed', 'Confirmed'],
      ['fulfilled', 'Fulfilled'],
      ['cancelled', 'Cancelled'],
    ],
  },
  {
    key: 'paymentMethod',
    label: 'Payment method',
    options: [
      ['cod', 'Cash on delivery'],
      ['bank_transfer', 'Bank transfer'],
    ],
  },
  {
    key: 'paymentStatus',
    label: 'Payment',
    options: [
      ['pending', 'Not paid'],
      ['paid', 'Paid'],
    ],
  },
];

/** Every order of the store, newest first, with search, filters and pages. */
export function OrderList({ api: injected }: { api?: OrdersApi }) {
  const api = useMemo(() => injected ?? browserOrdersApi(), [injected]);
  const [filters, setFilters] = useState<OrderListParams>({});
  const [search, setSearch] = useState('');
  const [trail, setTrail] = useState<(string | undefined)[]>([undefined]);
  const cursor = trail[trail.length - 1];
  const params: OrderListParams = { ...filters, ...(cursor ? { cursor } : {}) };
  const { state, retry } = useResource(() => api.list(params), JSON.stringify(params));
  const filtered = Object.keys(filters).length > 0;

  function set(key: keyof OrderListParams, value: string) {
    const next: Record<string, string> = { ...(filters as Record<string, string>) };
    if (value) next[key] = value;
    else delete next[key];
    setFilters(next as OrderListParams);
    setTrail([undefined]);
  }

  const rows = state.status === 'ready' ? state.data.data : [];
  const page = state.status === 'ready' ? state.data.page : null;

  return (
    <>
      <PageHeader title="Orders" description="Every order placed in your store, newest first." />
      <form
        role="search"
        className="mb-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          set('q', search.trim());
        }}
      >
        <Input
          label="Search orders"
          helper="Number, name, phone or email"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button type="submit">Search</Button>
        {FILTERS.map((f) => (
          <Select
            key={f.key}
            label={f.label}
            placeholder="All"
            value={filters[f.key] ?? ''}
            onChange={(e) => set(f.key, e.target.value)}
            options={f.options.map(([value, label]) => ({ value, label }))}
          />
        ))}
        <Input
          label="From"
          type="date"
          value={filters.from ?? ''}
          onChange={(e) => set('from', e.target.value)}
        />
        <Input
          label="To"
          type="date"
          value={filters.to ?? ''}
          onChange={(e) => set('to', e.target.value)}
        />
      </form>

      {state.status === 'ready' && rows.length === 0 && trail.length === 1 ? (
        filtered ? (
          <EmptyState title="No orders match">Change or clear the filters.</EmptyState>
        ) : (
          <EmptyState title="No orders yet">
            Orders from your storefront will show up here.
          </EmptyState>
        )
      ) : (
        <Table caption="Orders" busy={state.status === 'loading'}>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Order</TableHeaderCell>
              <TableHeaderCell>Customer</TableHeaderCell>
              <TableHeaderCell>Date</TableHeaderCell>
              <TableHeaderCell>Payment</TableHeaderCell>
              <TableHeaderCell>Fulfilment</TableHeaderCell>
              <TableHeaderCell>Total</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {state.status === 'loading' ? <TableState columns={COLUMNS} state="loading" /> : null}
            {state.status === 'error' ? (
              <TableState columns={COLUMNS} state="error">
                <ErrorMessage error={state.error} what="orders" />
                <Button onClick={retry}>Try again</Button>
              </TableState>
            ) : null}
            {rows.map((o) => (
              <TableRow key={o.id} className="h-12">
                <TableCell className="font-medium">
                  <Link to="/admin/orders/$orderId" params={{ orderId: o.id }}>
                    #{o.number}
                  </Link>
                </TableCell>
                <TableCell>
                  {o.name}
                  <span className="block text-sm text-text-muted">{o.phone}</span>
                </TableCell>
                <TableCell className="text-text-secondary">{shortDate(o.createdAt)}</TableCell>
                <TableCell>
                  <PaymentBadge method={o.paymentMethod} status={o.paymentStatus} />
                </TableCell>
                <TableCell>
                  <FulfillmentBadge status={o.status} fulfillmentStatus={o.fulfillmentStatus} />
                </TableCell>
                <TableCell align="right">
                  <Money value={o.total} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {trail.length > 1 || page?.hasMore ? (
        <div className="mt-3 flex justify-end gap-2">
          <Button disabled={trail.length === 1} onClick={() => setTrail(trail.slice(0, -1))}>
            Previous
          </Button>
          <Button
            disabled={!page?.nextCursor}
            onClick={() => setTrail([...trail, page!.nextCursor!])}
          >
            Next
          </Button>
        </div>
      ) : null}
    </>
  );
}
