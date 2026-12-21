import { Link } from '@tanstack/react-router';
import {
  Banner,
  Button,
  EmptyState,
  Input,
  Money,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableState,
} from '@storeforge/ui';
import { useEffect, useMemo, useState } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { browserCustomersApi, type CustomersApi } from './api';
import { Pager, useCursorTrail } from './pager';

const COLUMNS = 7;

export function NoAccess() {
  return (
    <Banner tone="info" title="Customers are not available to your role">
      Ask the store owner for the Manager role if you need to see customer details.
    </Banner>
  );
}

/** The store's shopper accounts with their contact details and order totals. */
export function CustomerList({ api: injected }: { api?: CustomersApi }) {
  const api = useMemo(() => injected ?? browserCustomersApi(), [injected]);
  const me = useResource(() => api.me(), 'me');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');

  // Typing waits a moment before it changes the list, so each keystroke is not a request.
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const trail = useCursorTrail(q);
  const { state, retry } = useResource(
    () => api.list(q || undefined, trail.cursor),
    `${q}|${trail.cursor ?? ''}`,
  );

  const header = (
    <PageHeader
      title="Customers"
      description="Shoppers with an account at your store. Guests who never signed in are on their orders only."
    />
  );

  if (me.state.status === 'ready' && !me.state.data.permissions.includes('customers:read')) {
    return (
      <>
        {header}
        <NoAccess />
      </>
    );
  }

  const rows = state.status === 'ready' ? state.data.data : [];
  const nobody = state.status === 'ready' && rows.length === 0 && !q && trail.first;

  return (
    <>
      {header}
      {!nobody ? (
        <form
          role="search"
          aria-label="Search customers"
          onSubmit={(event) => {
            event.preventDefault();
            setQ(text.trim());
          }}
          className="mb-4 max-w-md"
        >
          <Input
            label="Search customers"
            type="search"
            value={text}
            maxLength={100}
            placeholder="Name, email or phone"
            onChange={(event) => setText(event.target.value)}
          />
        </form>
      ) : null}
      {nobody ? (
        <EmptyState title="No customers yet">
          Shoppers appear here once they sign in to your store with their email address.
        </EmptyState>
      ) : (
        <Table caption="Customers" busy={state.status === 'loading'}>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Name</TableHeaderCell>
              <TableHeaderCell>Email</TableHeaderCell>
              <TableHeaderCell>Phone</TableHeaderCell>
              <TableHeaderCell>District</TableHeaderCell>
              <TableHeaderCell align="right">Orders</TableHeaderCell>
              <TableHeaderCell align="right">Total spent</TableHeaderCell>
              <TableHeaderCell>Last order</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {state.status === 'loading' ? <TableState columns={COLUMNS} state="loading" /> : null}
            {state.status === 'error' ? (
              <TableState columns={COLUMNS} state="error">
                <ErrorMessage error={state.error} what="customers" />
                <Button onClick={retry}>Try again</Button>
              </TableState>
            ) : null}
            {state.status === 'ready' && rows.length === 0 ? (
              <TableState columns={COLUMNS} state="empty">
                No customer matches your search.
              </TableState>
            ) : null}
            {rows.map((c) => (
              <TableRow key={c.id} className="h-12">
                <TableCell className="font-medium">
                  <Link
                    to="/admin/customers/$customerId"
                    params={{ customerId: c.id }}
                    className="underline-offset-2 hover:underline"
                  >
                    {c.name ?? c.email ?? c.phone}
                  </Link>
                </TableCell>
                <TableCell>
                  {c.email ?? <span className="text-text-secondary">None</span>}
                </TableCell>
                <TableCell>{c.phone ?? <Missing />}</TableCell>
                <TableCell>{c.district ?? <Missing />}</TableCell>
                <TableCell align="right">{c.orderCount}</TableCell>
                <TableCell align="right">
                  <Money value={c.totalSpent} />
                </TableCell>
                <TableCell className="text-text-secondary">
                  {c.lastOrderAt ? shortDate(c.lastOrderAt) : <Missing />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager
        trail={trail}
        nextCursor={state.status === 'ready' ? state.data.page.nextCursor : null}
      />
    </>
  );
}

export function Missing() {
  return (
    <span className="text-text-muted">
      <span aria-hidden="true">–</span>
      <span className="sr-only">Not provided</span>
    </span>
  );
}
