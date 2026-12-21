/** Every return, newest first, with the return settings above. */
import {
  Badge,
  Button,
  EmptyState,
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
import { useState } from 'react';
import { toResult } from '../catalog/api';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { RETURN_REASON, RETURN_STATUS, returnsClient, type AdminReturn } from './client';
import { PolicyForm } from './policy-form';

const COLUMNS = 6;

export function ReturnList() {
  const [status, setStatus] = useState<AdminReturn['status'] | ''>('');
  const [trail, setTrail] = useState<(string | undefined)[]>([undefined]);
  const cursor = trail[trail.length - 1];
  const query = { ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) };
  const { state, retry } = useResource(
    () => toResult(() => returnsClient().GET('/api/v1/admin/returns', { params: { query } })),
    JSON.stringify(query),
  );
  const policy = useResource(
    () => toResult(() => returnsClient().GET('/api/v1/admin/returns/policy')),
    'policy',
  );
  const me = useResource(() => toResult(() => returnsClient().GET('/api/v1/admin/me')), 'me');
  const canChange =
    me.state.status === 'ready' &&
    (me.state.data as { permissions: string[] }).permissions.includes('settings:manage');
  const next = state.status === 'ready' ? state.data.page.nextCursor : null;

  return (
    <>
      <PageHeader title="Returns" description="Items customers want to send back." />
      {policy.state.status === 'ready' && me.state.status === 'ready' ? (
        <PolicyForm initial={policy.state.data} canChange={canChange} />
      ) : null}
      <Select
        label="Status"
        placeholder="All"
        value={status}
        onChange={(e) => {
          setStatus(e.target.value as AdminReturn['status'] | '');
          setTrail([undefined]);
        }}
        options={Object.entries(RETURN_STATUS).map(([value, label]) => ({ value, label }))}
        wrapperClassName="mb-3 max-w-60"
      />
      {state.status === 'ready' && state.data.data.length === 0 && trail.length === 1 ? (
        <EmptyState title={status ? 'No returns match' : 'No returns yet'}>
          {status
            ? 'Choose another status.'
            : 'Requests appear here once customers ask to return delivered items.'}
        </EmptyState>
      ) : (
        <Table caption="Returns" busy={state.status === 'loading'}>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Order</TableHeaderCell>
              <TableHeaderCell>Customer</TableHeaderCell>
              <TableHeaderCell>Asked</TableHeaderCell>
              <TableHeaderCell>Reason</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
              <TableHeaderCell>Value</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {state.status === 'loading' ? <TableState columns={COLUMNS} state="loading" /> : null}
            {state.status === 'error' ? (
              <TableState columns={COLUMNS} state="error">
                <ErrorMessage error={state.error} what="the returns" />
                <Button onClick={retry}>Try again</Button>
              </TableState>
            ) : null}
            {state.status === 'ready'
              ? state.data.data.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">
                      <Link to="/admin/returns/$returnId" params={{ returnId: r.id }}>
                        #{r.orderNumber} ({r.itemCount} {r.itemCount === 1 ? 'item' : 'items'})
                      </Link>
                    </TableCell>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="text-text-secondary">{shortDate(r.createdAt)}</TableCell>
                    <TableCell>{RETURN_REASON[r.reason]}</TableCell>
                    <TableCell>
                      <Badge tone={r.status === 'requested' ? 'warning' : 'neutral'}>
                        {RETURN_STATUS[r.status]}
                      </Badge>
                    </TableCell>
                    <TableCell align="right">
                      <Money value={r.value} />
                    </TableCell>
                  </TableRow>
                ))
              : null}
          </TableBody>
        </Table>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {trail.length > 1 ? (
          <Button onClick={() => setTrail(trail.slice(0, -1))}>Previous</Button>
        ) : null}
        {next ? <Button onClick={() => setTrail([...trail, next])}>Next</Button> : null}
      </div>
    </>
  );
}
