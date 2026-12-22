import { Link } from '@tanstack/react-router';
import {
  Badge,
  Button,
  Money,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableState,
  buttonVariants,
} from '@storeforge/ui';
import { useMemo, type ReactNode } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { browserCustomersApi, type CustomerOrder, type CustomersApi } from './api';
import { Missing, NoAccess } from './customer-list';
import { Pager, useCursorTrail } from './pager';
import { PointsPanel } from './points-panel';

const COLUMNS = 5;

const STATUS: Record<
  CustomerOrder['status'],
  { label: string; tone: 'neutral' | 'success' | 'warning' }
> = {
  pending: { label: 'Pending', tone: 'warning' },
  confirmed: { label: 'Confirmed', tone: 'neutral' },
  fulfilled: { label: 'Fulfilled', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

const back = (
  <Link to="/admin/customers" className={buttonVariants({ variant: 'secondary' })}>
    All customers
  </Link>
);

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-text-muted">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** One customer: contact details, totals, last delivery address and orders. */
export function CustomerDetail({
  customerId,
  api: injected,
}: {
  customerId: string;
  api?: CustomersApi;
}) {
  const api = useMemo(() => injected ?? browserCustomersApi(), [injected]);
  const me = useResource(() => api.me(), 'me');
  const { state, retry } = useResource(() => api.get(customerId), customerId);
  const trail = useCursorTrail(customerId);
  const orders = useResource(
    () => api.orders(customerId, trail.cursor),
    `${customerId}|${trail.cursor ?? ''}`,
  );

  if (me.state.status === 'ready' && !me.state.data.permissions.includes('customers:read')) {
    return (
      <>
        <PageHeader title="Customer" />
        <NoAccess />
      </>
    );
  }
  if (state.status !== 'ready') {
    return (
      <>
        <PageHeader title="Customer" actions={back} />
        {state.status === 'loading' ? (
          <p role="status">Loading…</p>
        ) : (
          <div role="alert">
            <ErrorMessage error={state.error} what="this customer" />
            <Button onClick={retry}>Try again</Button>
          </div>
        )}
      </>
    );
  }

  const customer = state.data;
  const address = customer.lastAddress;
  const rows = orders.state.status === 'ready' ? orders.state.data.data : [];

  return (
    <>
      <PageHeader
        title={customer.name ?? customer.email ?? customer.phone ?? 'Customer'}
        description={`Customer since ${shortDate(customer.createdAt)}`}
        actions={back}
      />
      <dl className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Item label="Email">{customer.email ?? <Missing />}</Item>
        <Item label="Phone">{customer.phone ?? <Missing />}</Item>
        <Item label="Last delivery address">
          {address ? (
            <>
              {address.name}, {address.phone}
              <br />
              {address.street}
              {address.landmark ? `, ${address.landmark}` : ''}
              <br />
              {address.municipality}, {address.district}, {address.province}
            </>
          ) : (
            <Missing />
          )}
        </Item>
        <Item label="Orders">{customer.orderCount}</Item>
        <Item label="Total spent">
          <Money value={customer.totalSpent} />
        </Item>
        <Item label="Last order">
          {customer.lastOrderAt ? shortDate(customer.lastOrderAt) : <Missing />}
        </Item>
      </dl>

      {me.state.status === 'ready' ? (
        <PointsPanel
          customerId={customerId}
          api={api}
          canAdjust={(me.state.data.permissions as readonly string[]).includes('loyalty:adjust')}
        />
      ) : null}

      <h2 className="mb-2 text-lg font-medium">Orders</h2>
      <p className="mb-3 text-sm text-text-muted">
        Cancelled orders are not counted in the totals. Guest orders are those placed without
        signing in, with the same email address.
      </p>
      <Table caption="Orders of this customer" busy={orders.state.status === 'loading'}>
        <TableHead>
          <TableRow>
            <TableHeaderCell>Order</TableHeaderCell>
            <TableHeaderCell>Date</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell>Payment</TableHeaderCell>
            <TableHeaderCell align="right">Total</TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {orders.state.status === 'loading' ? (
            <TableState columns={COLUMNS} state="loading" />
          ) : null}
          {orders.state.status === 'error' ? (
            <TableState columns={COLUMNS} state="error">
              <ErrorMessage error={orders.state.error} what="the orders" />
              <Button onClick={orders.retry}>Try again</Button>
            </TableState>
          ) : null}
          {orders.state.status === 'ready' && rows.length === 0 ? (
            <TableState columns={COLUMNS} state="empty">
              No orders yet.
            </TableState>
          ) : null}
          {rows.map((o) => (
            <TableRow key={o.id} className="h-12">
              <TableCell className="font-medium">
                <Link
                  to="/admin/orders/$orderId"
                  params={{ orderId: o.id }}
                  className="underline-offset-2 hover:underline"
                >
                  #{o.number}
                </Link>
                {o.guest ? (
                  <span className="ml-2 text-sm font-normal text-text-muted">Guest</span>
                ) : null}
              </TableCell>
              <TableCell>{shortDate(o.createdAt)}</TableCell>
              <TableCell>
                <Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Badge>
              </TableCell>
              <TableCell>
                {o.paymentStatus === 'paid' ? (
                  'Paid'
                ) : o.paymentStatus === 'pending' ? (
                  'Not paid'
                ) : (
                  <Missing />
                )}
              </TableCell>
              <TableCell align="right">
                <Money value={o.total} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager
        trail={trail}
        nextCursor={orders.state.status === 'ready' ? orders.state.data.page.nextCursor : null}
      />
    </>
  );
}
