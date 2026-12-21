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
  useToast,
} from '@storeforge/ui';
import { useMemo, useState } from 'react';
import type { CatalogApi } from '../catalog/api';
import { useCatalogApi } from '../catalog/catalog-context';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { browserPromotionsApi, type Promotion, type PromotionsApi } from './api';
import { KINDS, PromotionDialog } from './promotion-form';

const COLUMNS = 5;

const STATUS = {
  active: { label: 'Active', tone: 'success' },
  scheduled: { label: 'Scheduled', tone: 'neutral' },
  expired: { label: 'Ended', tone: 'neutral' },
  sold_out: { label: 'Sold out', tone: 'neutral' },
  disabled: { label: 'Off', tone: 'neutral' },
} as const;

function dates({ settings: { startsAt, endsAt } }: Promotion): string {
  if (startsAt && endsAt) return `${shortDate(startsAt)} to ${shortDate(endsAt)}`;
  if (startsAt) return `From ${shortDate(startsAt)}`;
  if (endsAt) return `Until ${shortDate(endsAt)}`;
  return 'Always';
}

/** The store's automatic offers, and the editor for one. */
export function PromotionList({
  api: injected,
  catalog: injectedCatalog,
}: {
  api?: PromotionsApi;
  catalog?: CatalogApi;
}) {
  const api = useMemo(() => injected ?? browserPromotionsApi(), [injected]);
  const contextCatalog = useCatalogApi();
  const catalog = injectedCatalog ?? contextCatalog;
  const toast = useToast();
  const me = useResource(() => api.me(), 'me');
  const [trail, setTrail] = useState<(string | undefined)[]>([undefined]);
  const cursor = trail[trail.length - 1];
  const { state, reload, retry } = useResource(() => api.list(cursor), cursor ?? '');
  const [editing, setEditing] = useState<{ promotion: Promotion | null } | null>(null);
  const [deleting, setDeleting] = useState<Promotion | null>(null);
  const allowed =
    me.state.status === 'ready' && me.state.data.permissions.includes('discounts:manage');

  const addButton = allowed ? (
    <Button variant="primary" onClick={() => setEditing({ promotion: null })}>
      Add offer
    </Button>
  ) : null;
  const header = (
    <PageHeader
      title="Offers"
      description="Applied without a code. Each item gets its best item offer, then one spend-and-save offer, then a code. Free delivery adds to all of them."
      actions={addButton}
    />
  );

  if (me.state.status === 'ready' && !allowed) {
    return (
      <>
        {header}
        <Banner tone="info" title="Offers are not available to your role">
          Ask the store owner for the Manager role if you need to see or change offers.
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
        <EmptyState title="No offers yet" action={addButton ?? undefined}>
          Start a flash sale or set free delivery above a minimum spend.
        </EmptyState>
      ) : (
        <Table caption="Offers" busy={state.status === 'loading'}>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Name</TableHeaderCell>
              <TableHeaderCell>Kind</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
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
                <ErrorMessage error={state.error} what="offers" />
                <Button onClick={retry}>Try again</Button>
              </TableState>
            ) : null}
            {rows.map((p) => (
              <TableRow key={p.id} className="h-12">
                <TableCell className="font-medium">{p.settings.name}</TableCell>
                <TableCell>
                  {KINDS[p.settings.kind]}
                  {p.settings.kind === 'flash_sale' ? (
                    <span className="block text-sm text-text-muted">
                      {p.unitsSold} sold
                      {p.settings.stockLimit === null ? '' : ` of ${p.settings.stockLimit}`}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                </TableCell>
                <TableCell className="text-text-secondary">{dates(p)}</TableCell>
                <TableCell align="right">
                  {allowed ? (
                    <span className="inline-flex flex-wrap justify-end gap-1">
                      <Button variant="quiet" onClick={() => setEditing({ promotion: p })}>
                        Edit<span className="sr-only"> {p.settings.name}</span>
                      </Button>
                      <Button variant="quiet" onClick={() => setDeleting(p)}>
                        Delete<span className="sr-only"> {p.settings.name}</span>
                      </Button>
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
        <PromotionDialog
          key={editing.promotion?.id ?? 'new'}
          api={api}
          catalog={catalog}
          promotion={editing.promotion}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.show({ tone: 'success', title: 'Offer saved' });
            void reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete “${deleting?.settings.name ?? ''}”?`}
        description="Only an offer no order has used can be deleted."
        confirmLabel="Delete offer"
        cancelLabel="Keep offer"
        errorMessage="That did not work. If orders used this offer, switch it off instead."
        onConfirm={async () => {
          if (!deleting) return;
          const result = await api.remove(deleting.id);
          if (!result.ok) {
            toast.show({ tone: 'error', title: 'Could not delete', description: result.message });
            throw new Error(result.code);
          }
          toast.show({ tone: 'success', title: 'Offer deleted' });
          await reload();
        }}
      />
    </>
  );
}
