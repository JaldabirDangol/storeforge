import {
  Banner,
  Button,
  EmptyState,
  Input,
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
import { useEffect, useState } from 'react';
import { useResource } from '../catalog/use-resource';
import { useStockApi, type StockItem } from './api';
import { AdjustDialog, HistorySheet, itemName } from './stock-dialogs';

export interface StockFilters {
  q?: string | undefined;
  productId?: string | undefined;
}

const PAGE_SIZE = 25;
const COLUMNS = 4;

/** Stock of every variant. Open to every role that holds `inventory:adjust`, staff included. */
export function StockList({
  filters,
  onFiltersChange,
}: {
  filters: StockFilters;
  onFiltersChange: (next: StockFilters) => void;
}) {
  const api = useStockApi();
  const toast = useToast();
  const me = useResource(() => api.me(), 'me');
  const [searchText, setSearchText] = useState(filters.q ?? '');
  const [adjusting, setAdjusting] = useState<StockItem | null>(null);
  const [history, setHistory] = useState<StockItem | null>(null);

  useEffect(() => {
    const wanted = searchText.trim();
    if (wanted === (filters.q ?? '')) return;
    const timer = setTimeout(() => onFiltersChange({ ...filters, q: wanted || undefined }), 300);
    return () => clearTimeout(timer);
  }, [searchText, filters, onFiltersChange]);

  const listKey = JSON.stringify([filters.q, filters.productId]);
  const [trailState, setTrailState] = useState<{ key: string; trail: (string | undefined)[] }>({
    key: listKey,
    trail: [undefined],
  });
  const trail = trailState.key === listKey ? trailState.trail : [undefined];
  const cursor = trail[trail.length - 1];
  const { state, retry, replace } = useResource(
    () =>
      api.list({
        limit: PAGE_SIZE,
        ...(filters.q ? { q: filters.q } : {}),
        ...(filters.productId ? { productId: filters.productId } : {}),
        ...(cursor ? { cursor } : {}),
      }),
    `${listKey}|${cursor ?? ''}`,
  );

  if (me.state.status === 'ready' && !me.state.data.permissions.includes('inventory:adjust')) {
    return (
      <>
        <PageHeader title="Stock" />
        <Banner tone="info" title="Stock is not available to your role">
          Ask the store owner if you need to count or change stock.
        </Banner>
      </>
    );
  }

  const page = state.status === 'ready' ? state.data : null;
  const rows = page?.data ?? [];
  const filtered = Boolean(filters.q || filters.productId);

  return (
    <>
      <PageHeader title="Stock" description="How many of each item you have, and why it changed." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Input
          label="Search by product name or SKU"
          type="search"
          value={searchText}
          maxLength={100}
          wrapperClassName="w-full max-w-80"
          onChange={(e) => setSearchText(e.target.value)}
        />
        {filters.productId ? (
          <Button onClick={() => onFiltersChange({ q: filters.q })}>Show all products</Button>
        ) : null}
      </div>

      {page && rows.length === 0 && !filtered && trail.length === 1 ? (
        <EmptyState title="No stock to count yet">
          Items appear here once your shop has products.
        </EmptyState>
      ) : (
        <Table caption="Stock of every item">
          <TableHead>
            <TableRow>
              <TableHeaderCell>Item</TableHeaderCell>
              <TableHeaderCell>SKU</TableHeaderCell>
              <TableHeaderCell align="right">In stock</TableHeaderCell>
              <TableHeaderCell>
                <span className="sr-only">Actions</span>
              </TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {state.status === 'loading' ? <TableState columns={COLUMNS} state="loading" /> : null}
            {state.status === 'error' ? (
              <TableState columns={COLUMNS} state="error">
                <p className="font-medium text-text-primary">We could not load the stock.</p>
                <p>{state.error.message}</p>
                <Button onClick={retry}>Try again</Button>
              </TableState>
            ) : null}
            {page && rows.length === 0 ? (
              <TableState columns={COLUMNS} state="empty">
                <p>No items match.</p>
              </TableState>
            ) : null}
            {rows.map((item) => (
              <TableRow key={item.variantId} className="h-14">
                <TableCell>
                  <p className="font-medium">{item.productTitle}</p>
                  {item.variantLabel ? (
                    <p className="text-sm text-text-secondary">{item.variantLabel}</p>
                  ) : null}
                </TableCell>
                <TableCell className="text-text-secondary">{item.sku ?? 'None'}</TableCell>
                <TableCell numeric>
                  <span className={item.available === 0 ? 'text-danger' : undefined}>
                    {item.available}
                  </span>
                </TableCell>
                <TableCell align="right">
                  <span className="inline-flex gap-1">
                    <Button onClick={() => setAdjusting(item)}>
                      Adjust<span className="sr-only"> stock of {itemName(item)}</span>
                    </Button>
                    <Button variant="quiet" onClick={() => setHistory(item)}>
                      History<span className="sr-only"> of {itemName(item)}</span>
                    </Button>
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {page && (trail.length > 1 || page.page.hasMore) ? (
        <nav aria-label="Pages of stock" className="mt-4 flex items-center justify-between gap-3">
          <Button
            disabled={trail.length <= 1}
            onClick={() => setTrailState({ key: listKey, trail: trail.slice(0, -1) })}
          >
            Previous
          </Button>
          <span className="text-sm text-text-secondary">Page {trail.length}</span>
          <Button
            disabled={!page.page.hasMore || !page.page.nextCursor}
            onClick={() =>
              page.page.nextCursor &&
              setTrailState({ key: listKey, trail: [...trail, page.page.nextCursor] })
            }
          >
            Next
          </Button>
        </nav>
      ) : null}

      {adjusting && page ? (
        <AdjustDialog
          item={adjusting}
          onClose={() => setAdjusting(null)}
          onSaved={({ stock }) => {
            replace(
              { ...page, data: rows.map((r) => (r.variantId === stock.variantId ? stock : r)) },
              null,
            );
            toast.show({
              tone: 'success',
              title: `${itemName(stock)}: ${stock.available} in stock`,
            });
          }}
        />
      ) : null}
      {history ? (
        <HistorySheet
          item={history}
          myUserId={me.state.status === 'ready' ? me.state.data.user?.id : undefined}
          onClose={() => setHistory(null)}
        />
      ) : null}
    </>
  );
}
