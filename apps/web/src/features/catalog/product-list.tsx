import {
  Banner,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Input,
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
  type SortDirection,
} from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import {
  etagFromVersion,
  type ApiFailure,
  type ProductListParams,
  type ProductSummary,
} from './api';
import { useCatalogAccess, useCatalogApi } from './catalog-context';
import { categoryLabels, loadAllCategories } from './categories-tree';
import { PriceRange, ProductStatusBadge, shortDate } from './status';
import { useResource } from './use-resource';

export type ProductSort = NonNullable<ProductListParams['sort']>;

/** What the list filters by; it lives in the page's URL so a view can be bookmarked. */
export interface ProductFilters {
  q?: string | undefined;
  status?: 'draft' | 'published' | 'archived' | undefined;
  categoryId?: string | undefined;
  sort?: ProductSort | undefined;
}

export interface ProductListProps {
  filters: ProductFilters;
  onFiltersChange: (next: ProductFilters) => void;
}

const PAGE_SIZE = 25;
const COLUMNS = 6;

const STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'published', label: 'Published' },
  { value: 'archived', label: 'Archived' },
];

function sortDirection(sort: ProductSort | undefined, field: 'title' | 'updatedAt'): SortDirection {
  if (sort === field) return 'ascending';
  if (sort === `-${field}`) return 'descending';
  return 'none';
}

function nextSort(sort: ProductSort | undefined, field: 'title' | 'updatedAt'): ProductSort {
  return sort === field ? `-${field}` : field;
}

type PendingAction =
  | { kind: 'archive'; product: ProductSummary }
  | { kind: 'publish' | 'unpublish'; product: ProductSummary };

export function ProductList({ filters, onFiltersChange }: ProductListProps) {
  const api = useCatalogApi();
  const access = useCatalogAccess();
  const toast = useToast();
  const [searchText, setSearchText] = useState(filters.q ?? '');
  const [archiving, setArchiving] = useState<ProductSummary | null>(null);

  // Typing waits a moment before it changes the list, so each keystroke is not a request.
  useEffect(() => {
    const wanted = searchText.trim();
    if (wanted === (filters.q ?? '')) return;
    const timer = setTimeout(() => {
      onFiltersChange({ ...filters, q: wanted || undefined });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText, filters, onFiltersChange]);
  useEffect(() => {
    setSearchText(filters.q ?? '');
  }, [filters.q]);

  const listKey = JSON.stringify([filters.q, filters.status, filters.categoryId, filters.sort]);
  const [trailState, setTrailState] = useState<{ key: string; trail: (string | undefined)[] }>({
    key: listKey,
    trail: [undefined],
  });
  const trail = trailState.key === listKey ? trailState.trail : [undefined];
  const cursor = trail[trail.length - 1];

  const { state, refreshing, reload, retry } = useResource(
    () =>
      api.listProducts({
        limit: PAGE_SIZE,
        ...(filters.q ? { q: filters.q } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
        ...(filters.sort ? { sort: filters.sort } : {}),
        ...(cursor ? { cursor } : {}),
      }),
    `${listKey}|${cursor ?? ''}`,
  );

  const categories = useResource(() => loadAllCategories(api), 'categories');
  const categoryOptions = useMemo(
    () =>
      categories.state.status === 'ready'
        ? categoryLabels(categories.state.data).map((c) => ({ value: c.id, label: c.label }))
        : [],
    [categories.state],
  );

  const filtered = Boolean(filters.q || filters.status || filters.categoryId);
  const canWrite = access.canWrite;

  async function change(action: PendingAction) {
    const { product } = action;
    const etag = etagFromVersion(product.version);
    const result =
      action.kind === 'publish'
        ? await api.publishProduct(product.id, etag)
        : action.kind === 'unpublish'
          ? await api.unpublishProduct(product.id, etag)
          : await api.archiveProduct(product.id, etag);
    if (!result.ok) {
      toast.show({
        tone: 'error',
        title: `Could not change “${product.title}”`,
        description: result.message,
      });
      if (result.status === 412) void reload();
      throw new Error(result.code);
    }
    toast.show({
      tone: 'success',
      title:
        action.kind === 'publish'
          ? `“${product.title}” is published`
          : action.kind === 'unpublish'
            ? `“${product.title}” is back to draft`
            : `“${product.title}” was archived`,
    });
    await reload();
  }

  const addButton = canWrite ? (
    <Link to="/admin/products/new" className={buttonVariants({ variant: 'primary' })}>
      Add product
    </Link>
  ) : null;

  const header = (
    <PageHeader
      title="Products"
      description="What you sell, with variants and prices."
      actions={
        <>
          <Link to="/admin/bulk-edit" className={buttonVariants({ variant: 'secondary' })}>
            Bulk edit
          </Link>
          <Link to="/admin/import" className={buttonVariants({ variant: 'secondary' })}>
            Import and export
          </Link>
          <Link to="/admin/categories" className={buttonVariants({ variant: 'secondary' })}>
            Categories
          </Link>
          {addButton}
        </>
      }
    />
  );

  if (access.status === 'ready' && !access.canRead) {
    return (
      <>
        {header}
        <Banner tone="info" title="Products are not available to your role">
          Ask the store owner for the Manager role if you need to see or change products.
        </Banner>
      </>
    );
  }

  const rows = state.status === 'ready' ? state.data.data : [];
  const page = state.status === 'ready' ? state.data.page : null;
  const noProductsAtAll = state.status === 'ready' && rows.length === 0 && !filtered;

  return (
    <>
      {header}

      {access.status === 'ready' && !canWrite ? (
        <Banner tone="info" title="You can view products but not change them" className="mb-4">
          Your role has read-only access to the catalog.
        </Banner>
      ) : null}

      {!noProductsAtAll ? (
        <form
          role="search"
          aria-label="Filter products"
          onSubmit={(event) => {
            event.preventDefault();
            onFiltersChange({ ...filters, q: searchText.trim() || undefined });
          }}
          className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_1fr_1fr_auto] lg:items-end"
        >
          <Input
            label="Search products"
            type="search"
            value={searchText}
            maxLength={100}
            placeholder="Search by name"
            onChange={(event) => setSearchText(event.target.value)}
          />
          <Select
            label="Status"
            value={filters.status ?? ''}
            placeholder="Draft and published"
            options={STATUS_OPTIONS}
            onChange={(event) =>
              onFiltersChange({
                ...filters,
                status: (event.target.value || undefined) as ProductFilters['status'],
              })
            }
          />
          <Select
            label="Category"
            value={filters.categoryId ?? ''}
            placeholder="All categories"
            options={categoryOptions}
            onChange={(event) =>
              onFiltersChange({ ...filters, categoryId: event.target.value || undefined })
            }
          />
          {filtered ? (
            <Button
              variant="quiet"
              onClick={() => {
                setSearchText('');
                onFiltersChange({ sort: filters.sort });
              }}
            >
              Clear filters
            </Button>
          ) : null}
        </form>
      ) : null}

      {noProductsAtAll ? (
        <EmptyState title="No products yet" action={addButton ?? undefined}>
          {canWrite
            ? 'Add your first product with its sizes, colours and prices. It stays a draft until you publish it.'
            : 'Products added by your team will be listed here.'}
        </EmptyState>
      ) : (
        <>
          <Table caption="Products" busy={state.status === 'loading' || refreshing}>
            <TableHead>
              <TableRow>
                <TableHeaderCell
                  sort={{
                    direction: sortDirection(filters.sort, 'title'),
                    onSort: () =>
                      onFiltersChange({ ...filters, sort: nextSort(filters.sort, 'title') }),
                  }}
                >
                  Product
                </TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell align="right">Variants</TableHeaderCell>
                <TableHeaderCell align="right">Price</TableHeaderCell>
                <TableHeaderCell
                  sort={{
                    direction: sortDirection(filters.sort, 'updatedAt'),
                    onSort: () =>
                      onFiltersChange({ ...filters, sort: nextSort(filters.sort, 'updatedAt') }),
                  }}
                >
                  Updated
                </TableHeaderCell>
                <TableHeaderCell>
                  <span className="sr-only">Actions</span>
                </TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {state.status === 'loading' ? <TableState columns={COLUMNS} state="loading" /> : null}
              {state.status === 'error' ? (
                <TableState columns={COLUMNS} state="error">
                  <ErrorMessage error={state.error} what="products" />
                  <Button onClick={retry}>Try again</Button>
                </TableState>
              ) : null}
              {state.status === 'ready' && rows.length === 0 ? (
                <TableState columns={COLUMNS} state="empty">
                  <p>No products match these filters.</p>
                  <Button
                    onClick={() => {
                      setSearchText('');
                      onFiltersChange({ sort: filters.sort });
                    }}
                  >
                    Clear filters
                  </Button>
                </TableState>
              ) : null}
              {rows.map((product) => (
                <ProductRow
                  key={product.id}
                  product={product}
                  canWrite={canWrite}
                  onChange={change}
                  onArchive={() => setArchiving(product)}
                />
              ))}
            </TableBody>
          </Table>

          {page && (trail.length > 1 || page.hasMore) ? (
            <nav
              aria-label="Pages of products"
              className="mt-4 flex items-center justify-between gap-3"
            >
              <Button
                disabled={trail.length <= 1}
                onClick={() => setTrailState({ key: listKey, trail: trail.slice(0, -1) })}
              >
                Previous
              </Button>
              <span className="text-sm text-text-secondary">Page {trail.length}</span>
              <Button
                disabled={!page.hasMore || !page.nextCursor}
                onClick={() =>
                  page.nextCursor &&
                  setTrailState({ key: listKey, trail: [...trail, page.nextCursor] })
                }
              >
                Next
              </Button>
            </nav>
          ) : null}
        </>
      )}

      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => !open && setArchiving(null)}
        title={`Archive “${archiving?.title ?? ''}”?`}
        description="It disappears from your store and from this list unless you filter by Archived. You can restore it later; its URL name stays reserved."
        confirmLabel="Archive product"
        cancelLabel="Keep product"
        onConfirm={async () => {
          if (archiving) await change({ kind: 'archive', product: archiving });
        }}
      />
    </>
  );
}

export function ErrorMessage({ error, what }: { error: ApiFailure; what: string }) {
  return (
    <>
      <p className="font-medium text-text-primary">We could not load {what}.</p>
      <p>{error.message}</p>
      {error.requestId ? (
        <p className="text-sm text-text-muted">Support reference: {error.requestId}</p>
      ) : null}
    </>
  );
}

function ProductRow({
  product,
  canWrite,
  onChange,
  onArchive,
}: {
  product: ProductSummary;
  canWrite: boolean;
  onChange: (action: PendingAction) => Promise<void>;
  onArchive: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function run(kind: 'publish' | 'unpublish') {
    setBusy(true);
    try {
      await onChange({ kind, product });
    } catch {
      // The toast already explained it.
    } finally {
      setBusy(false);
    }
  }
  return (
    <TableRow aria-busy={busy || undefined} className="h-14">
      <TableCell>
        <div className="flex items-center gap-3">
          {/* Product images arrive with media upload (roadmap task 17). */}
          <span
            aria-hidden="true"
            className="size-9 shrink-0 rounded-md border border-border bg-surface-sunken"
          />
          <Link
            to="/admin/products/$productId"
            params={{ productId: product.id }}
            className="font-medium text-text-primary hover:underline"
          >
            {product.title}
          </Link>
        </div>
      </TableCell>
      <TableCell>
        <ProductStatusBadge status={product.status} />
      </TableCell>
      <TableCell numeric>{product.variantCount}</TableCell>
      <TableCell numeric>
        <PriceRange from={product.priceFrom} to={product.priceTo} />
      </TableCell>
      <TableCell className="whitespace-nowrap text-text-secondary">
        {shortDate(product.updatedAt)}
      </TableCell>
      <TableCell align="right">
        {canWrite ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="quiet" disabled={busy}>
                Actions<span className="sr-only"> for {product.title}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem asChild>
                <Link to="/admin/products/$productId" params={{ productId: product.id }}>
                  Edit
                </Link>
              </DropdownMenuItem>
              {product.status === 'published' ? (
                <DropdownMenuItem onSelect={() => void run('unpublish')}>
                  Unpublish (back to draft)
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => void run('publish')}>
                  {product.status === 'archived' ? 'Restore and publish' : 'Publish'}
                </DropdownMenuItem>
              )}
              {product.status !== 'archived' ? (
                <DropdownMenuItem destructive onSelect={onArchive}>
                  Archive
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </TableCell>
    </TableRow>
  );
}
