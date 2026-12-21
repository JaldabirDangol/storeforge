import {
  Badge,
  Banner,
  Button,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableState,
  formatMoney,
  useToast,
} from '@storeforge/ui';
import { useMemo, useState } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { browserDiscountsApi, type Discount, type DiscountsApi } from './api';
import { DiscountDialog } from './discount-form';

const COLUMNS = 6;

const STATUS = {
  active: { label: 'Active', tone: 'success' },
  scheduled: { label: 'Scheduled', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
  used_up: { label: 'Used up', tone: 'neutral' },
  disabled: { label: 'Disabled', tone: 'neutral' },
} as const;

function dates({ startsAt, endsAt }: Discount): string {
  if (startsAt && endsAt) return `${shortDate(startsAt)} to ${shortDate(endsAt)}`;
  if (startsAt) return `From ${shortDate(startsAt)}`;
  if (endsAt) return `Until ${shortDate(endsAt)}`;
  return 'Always';
}

/** The store's discount codes with status, uses and dates, and the editor for one. */
export function DiscountList({ api: injected }: { api?: DiscountsApi }) {
  const api = useMemo(() => injected ?? browserDiscountsApi(), [injected]);
  const toast = useToast();
  const me = useResource(() => api.me(), 'me');
  const [trail, setTrail] = useState<(string | undefined)[]>([undefined]);
  const cursor = trail[trail.length - 1];
  const { state, reload, retry } = useResource(() => api.list(cursor), cursor ?? '');
  const [editing, setEditing] = useState<{ discount: Discount | null } | null>(null);
  const [deleting, setDeleting] = useState<Discount | null>(null);
  const allowed =
    me.state.status === 'ready' && me.state.data.permissions.includes('discounts:manage');

  const addButton = allowed ? (
    <Button variant="primary" onClick={() => setEditing({ discount: null })}>
      Add code
    </Button>
  ) : null;
  const header = (
    <PageHeader
      title="Discounts"
      description="Codes shoppers enter at checkout: a percentage or a fixed amount off the order, or free delivery."
      actions={addButton}
    />
  );

  if (me.state.status === 'ready' && !allowed) {
    return (
      <>
        {header}
        <Banner tone="info" title="Discounts are not available to your role">
          Ask the store owner for the Manager role if you need to see or change discount codes.
        </Banner>
      </>
    );
  }

  const rows = state.status === 'ready' ? state.data.data : [];
  const page = state.status === 'ready' ? state.data.page : null;

  return (
    <>
      {header}
      {state.status === 'ready' && rows.length === 0 && trail.length === 1 ? (
        <EmptyState title="No discount codes yet" action={addButton ?? undefined}>
          Add a code, then share it with your shoppers.
        </EmptyState>
      ) : (
        <Table caption="Discount codes" busy={state.status === 'loading'}>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Code</TableHeaderCell>
              <TableHeaderCell>Discount</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
              <TableHeaderCell>Used</TableHeaderCell>
              <TableHeaderCell>Dates</TableHeaderCell>
              <TableHeaderCell>
                <span className="sr-only">Actions</span>
              </TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {state.status === 'loading' ? <TableState columns={COLUMNS} state="loading" /> : null}
            {state.status === 'error' ? (
              <TableState columns={COLUMNS} state="error">
                <ErrorMessage error={state.error} what="discount codes" />
                <Button onClick={retry}>Try again</Button>
              </TableState>
            ) : null}
            {rows.map((d) => (
              <TableRow key={d.id} className="h-12">
                <TableCell className="font-medium">{d.code}</TableCell>
                <TableCell>
                  {d.type === 'free_shipping'
                    ? 'Free delivery'
                    : d.amountOff
                      ? `${formatMoney(d.amountOff)} off`
                      : `${d.percentOff}% off`}
                  {d.minimumOrder ? (
                    <span className="block text-sm text-text-muted">
                      Orders from {formatMoney(d.minimumOrder)}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>
                </TableCell>
                <TableCell>
                  {d.usageLimit === null ? d.usedCount : `${d.usedCount} of ${d.usageLimit}`}
                </TableCell>
                <TableCell className="text-text-secondary">{dates(d)}</TableCell>
                <TableCell align="right">
                  {allowed ? (
                    <span className="inline-flex flex-wrap justify-end gap-1">
                      <Button variant="quiet" onClick={() => setEditing({ discount: d })}>
                        Edit<span className="sr-only"> {d.code}</span>
                      </Button>
                      {d.usedCount === 0 ? (
                        <Button variant="quiet" onClick={() => setDeleting(d)}>
                          Delete<span className="sr-only"> {d.code}</span>
                        </Button>
                      ) : null}
                    </span>
                  ) : null}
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

      {editing ? (
        <DiscountDialog
          key={editing.discount?.id ?? 'new'}
          api={api}
          discount={editing.discount}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.show({ tone: 'success', title: 'Discount code saved' });
            void reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete “${deleting?.code ?? ''}”?`}
        description="Shoppers can no longer use this code. No order has used it."
        confirmLabel="Delete code"
        cancelLabel="Keep code"
        errorMessage="That did not work. If an order just used this code, disable it instead."
        onConfirm={async () => {
          if (!deleting) return;
          const result = await api.remove(deleting.id);
          if (!result.ok) {
            toast.show({
              tone: 'error',
              title: `Could not delete “${deleting.code}”`,
              description: result.message,
            });
            void reload();
            throw new Error(result.code);
          }
          toast.show({ tone: 'success', title: `“${deleting.code}” was deleted` });
          await reload();
        }}
      />
    </>
  );
}
