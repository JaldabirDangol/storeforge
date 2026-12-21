import {
  Button,
  Checkbox,
  ConfirmDialog,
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
  buttonVariants,
  useToast,
} from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import {
  browserOrdersApi,
  type BulkOrderAction,
  type OrderListParams,
  type OrdersApi,
} from './api';
import { FulfillmentBadge, PaymentBadge } from './status';

const COLUMNS = 7;

const BULK_ACTIONS: { action: BulkOrderAction; label: string; needs: string }[] = [
  { action: 'confirm', label: 'Confirm', needs: 'orders:fulfil' },
  { action: 'ship', label: 'Mark shipped', needs: 'orders:fulfil' },
  { action: 'deliver', label: 'Mark delivered', needs: 'orders:fulfil' },
  { action: 'cancel', label: 'Cancel orders', needs: 'orders:refund' },
];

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
      ['khalti', 'Khalti'],
      ['esewa', 'eSewa'],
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
  const { state, retry, reload } = useResource(() => api.list(params), JSON.stringify(params));
  const me = useResource(() => api.me(), 'me');
  const permissions: readonly string[] =
    me.state.status === 'ready' ? me.state.data.permissions : [];
  const toast = useToast();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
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
  // Only what is on screen: a filter or page change never acts on hidden orders.
  const selected = rows.filter((o) => picked.has(o.id)).map((o) => o.id);

  async function run(action: BulkOrderAction) {
    setBusy(true);
    const r = await api.bulk(selected, action);
    setBusy(false);
    if (!r.ok) {
      toast.show({ tone: 'error', title: 'Could not change the orders', description: r.message });
      return;
    }
    const { succeeded, failed } = r.data;
    const refused = r.data.results.filter((x) => !x.ok).map((x) => x.orderId);
    setPicked(new Set(refused));
    toast.show({
      tone: failed > 0 ? 'error' : 'success',
      title: `${succeeded} changed`,
      ...(failed > 0
        ? { description: `${failed} could not be changed in their current state; still selected.` }
        : {}),
    });
    await reload();
  }

  const exportQuery = new URLSearchParams(
    Object.entries(filters).filter(([key]) =>
      ['status', 'paymentMethod', 'paymentStatus', 'from', 'to'].includes(key),
    ) as [string, string][],
  ).toString();

  return (
    <>
      <PageHeader
        title="Orders"
        description="Every order placed in your store, newest first."
        actions={
          permissions.includes('customers:export') ? (
            <a
              download
              href={`/api/v1/admin/reports/orders/export${exportQuery ? `?${exportQuery}` : ''}`}
              className={buttonVariants({ variant: 'secondary' })}
            >
              Export CSV
            </a>
          ) : null
        }
      />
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

      {selected.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <span>{selected.length} selected</span>
          {BULK_ACTIONS.filter((a) => permissions.includes(a.needs)).map((a) => (
            <Button
              key={a.action}
              disabled={busy}
              onClick={() => (a.action === 'cancel' ? setCancelling(true) : void run(a.action))}
            >
              {a.label}
            </Button>
          ))}
          <Link to="/admin/print/slips" search={{ ids: selected.join() }}>
            Packing slips
          </Link>
          <Link to="/admin/print/labels" search={{ ids: selected.join() }}>
            Shipping labels
          </Link>
        </div>
      ) : null}
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={`Cancel ${selected.length} orders?`}
        description="Stock is returned and shoppers are emailed. This cannot be undone."
        confirmLabel="Cancel orders"
        cancelLabel="Keep them"
        destructive
        onConfirm={() => run('cancel')}
      />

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
              <TableHeaderCell>
                <Checkbox
                  label="Select all orders on this page"
                  hideLabel
                  checked={rows.length > 0 && selected.length === rows.length}
                  indeterminate={selected.length > 0 && selected.length < rows.length}
                  onChange={(e) =>
                    setPicked(new Set(e.target.checked ? rows.map((o) => o.id) : []))
                  }
                />
              </TableHeaderCell>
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
              <TableRow key={o.id} className="h-12" selected={picked.has(o.id)}>
                <TableCell>
                  <Checkbox
                    label={`Select order #${o.number}`}
                    hideLabel
                    checked={picked.has(o.id)}
                    onChange={(e) => {
                      const next = new Set(picked);
                      if (e.target.checked) next.add(o.id);
                      else next.delete(o.id);
                      setPicked(next);
                    }}
                  />
                </TableCell>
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
