import {
  Banner,
  Button,
  Checkbox,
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
import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { formatPriceInput, parsePrice } from '../catalog/money-input';
import { useResource } from '../catalog/use-resource';
import { useBulkApi, type BulkApi, type BulkPriceUpdate, type BulkVariantRow } from './api';

const COLUMNS = 6;
type Field = 'price' | 'compareAtPrice' | 'costPrice' | 'available';
type Edits = Record<string, Partial<Record<Field, string>>>;
const LABELS: Record<Field, string> = {
  price: 'Price',
  compareAtPrice: 'Was price',
  costPrice: 'Cost price',
  available: 'In stock',
};
const FIELDS = Object.keys(LABELS) as Field[];

function shown(row: BulkVariantRow, field: Field): string {
  if (field === 'available') return String(row.available);
  const price = row[field];
  return price ? formatPriceInput(price.amount, price.currency) : '';
}

/** Price, was price, cost and stock of many variants, typed in place and saved together. */
export function BulkEditPage({ api: injected }: { api?: BulkApi }) {
  const api = useBulkApi(injected);
  const toast = useToast();
  const me = useResource(() => api.me(), 'me');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [trail, setTrail] = useState<(string | undefined)[]>([undefined]);
  const cursor = trail[trail.length - 1];
  const { state, retry, reload } = useResource(
    () => api.variants({ ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) }),
    `${q}|${cursor ?? ''}`,
  );
  const [edits, setEdits] = useState<Edits>({});
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [percent, setPercent] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const rows = state.status === 'ready' ? state.data.data : [];
  const page = state.status === 'ready' ? state.data.page : null;
  const canPrice =
    me.state.status === 'ready' && me.state.data.permissions.includes('products:write');

  function leave(next: () => void) {
    setEdits({});
    setSelected(new Set());
    setProblem(null);
    next();
  }

  async function done(message: string) {
    setEdits({});
    setSelected(new Set());
    toast.show({ tone: 'success', title: message });
    await reload();
  }

  async function save() {
    setProblem(null);
    const prices: NonNullable<BulkPriceUpdate['items']> = [];
    const stock: { variantId: string; quantity: number }[] = [];
    for (const row of rows) {
      const edit = edits[row.variantId] ?? {};
      const item: NonNullable<BulkPriceUpdate['items']>[number] = { variantId: row.variantId };
      for (const field of FIELDS) {
        const text = edit[field]?.trim();
        if (text === undefined || text === shown(row, field)) continue;
        const bad = () =>
          setProblem(`${row.productTitle}: ${LABELS[field].toLowerCase()} is not a valid number.`);
        if (field === 'available') {
          if (!/^\d+$/.test(text)) return bad();
          stock.push({ variantId: row.variantId, quantity: Number(text) });
          continue;
        }
        const currency = row.price.currency;
        const amount = text === '' ? null : parsePrice(text, currency);
        if (text !== '' && amount === null) return bad();
        if (field === 'price') {
          if (amount === null) return bad();
          item.price = { amount, currency };
        } else item[field] = amount === null ? null : { amount, currency };
      }
      if (Object.keys(item).length > 1) prices.push(item);
    }
    if (prices.length === 0 && stock.length === 0) return;
    setBusy(true);
    let failed: string | null = null;
    if (prices.length > 0) {
      const r = await api.changePrices({ items: prices });
      if (!r.ok) {
        failed =
          r.code === 'INVALID_COMPARE_AT_PRICE'
            ? 'A was price must be higher than the price.'
            : r.message;
      }
    }
    if (!failed && stock.length > 0) {
      const r = await api.changeStock({ items: stock, reason: 'recount' });
      if (!r.ok) failed = `Prices were saved, but stock was not: ${r.message}`;
    }
    setBusy(false);
    if (failed) setProblem(failed);
    else await done('Changes saved');
  }

  async function applyPercent(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    setBusy(true);
    const r = await api.changePrices({ variantIds: [...selected], percent: Number(percent) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    setPercent('');
    const cleared = r.data.compareAtCleared;
    await done(
      `${r.data.updated} prices changed${cleared ? `, ${cleared} was prices removed` : ''}`,
    );
  }

  if (me.state.status === 'ready' && !me.state.data.permissions.includes('products:read')) {
    return (
      <>
        <PageHeader title="Bulk edit" />
        <Banner tone="info" title="Products are not available to your role">
          Ask the store owner for the Manager role.
        </Banner>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Bulk edit"
        description="Change prices, cost prices and stock of many items at once."
        actions={<Link to="/admin/import">Import and export</Link>}
      />
      <form
        role="search"
        className="mb-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          leave(() => {
            setQ(search.trim());
            setTrail([undefined]);
          });
        }}
      >
        <Input
          label="Search by product name or SKU"
          type="search"
          value={search}
          maxLength={100}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button type="submit">Search</Button>
      </form>
      {canPrice && selected.size > 0 ? (
        <form onSubmit={applyPercent} className="mb-3 flex flex-wrap items-end gap-3">
          <Input
            label={`Change ${selected.size} prices by %`}
            helper="-10 takes ten percent off"
            type="number"
            step="0.01"
            min={-90}
            max={1000}
            required
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
          />
          <Button type="submit" disabled={busy}>
            Apply
          </Button>
        </form>
      ) : null}
      {problem ? (
        <Banner tone="danger" title="Not saved" className="mb-3">
          {problem}
        </Banner>
      ) : null}
      <Table caption="Prices and stock" busy={state.status === 'loading'}>
        <TableHead>
          <TableRow>
            <TableHeaderCell>
              <Checkbox
                label="Select all on this page"
                hideLabel
                checked={rows.length > 0 && selected.size === rows.length}
                indeterminate={selected.size > 0 && selected.size < rows.length}
                onChange={(e) =>
                  setSelected(new Set(e.target.checked ? rows.map((r) => r.variantId) : []))
                }
              />
            </TableHeaderCell>
            <TableHeaderCell>Item</TableHeaderCell>
            {FIELDS.map((f) => (
              <TableHeaderCell key={f}>{LABELS[f]}</TableHeaderCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {state.status === 'loading' ? <TableState columns={COLUMNS} state="loading" /> : null}
          {state.status === 'error' ? (
            <TableState columns={COLUMNS} state="error">
              <p>{state.error.message}</p>
              <Button onClick={retry}>Try again</Button>
            </TableState>
          ) : null}
          {state.status === 'ready' && rows.length === 0 ? (
            <TableState columns={COLUMNS} state="empty">
              <p>No items match.</p>
            </TableState>
          ) : null}
          {rows.map((row) => {
            const name = `${row.productTitle}${row.variantLabel ? ` (${row.variantLabel})` : ''}`;
            return (
              <TableRow key={row.variantId}>
                <TableCell>
                  <Checkbox
                    label={`Select ${name}`}
                    hideLabel
                    checked={selected.has(row.variantId)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(row.variantId);
                      else next.delete(row.variantId);
                      setSelected(next);
                    }}
                  />
                </TableCell>
                <TableCell>
                  {name}
                  {row.sku ? (
                    <span className="block text-sm text-text-muted">{row.sku}</span>
                  ) : null}
                </TableCell>
                {FIELDS.map((field) => (
                  <TableCell key={field}>
                    <input
                      aria-label={`${LABELS[field]} of ${name}`}
                      inputMode="decimal"
                      className="h-9 w-28 rounded-sm border border-border-strong bg-surface px-2"
                      disabled={field !== 'available' && !canPrice}
                      value={edits[row.variantId]?.[field] ?? shown(row, field)}
                      onChange={(e) =>
                        setEdits({
                          ...edits,
                          [row.variantId]: { ...edits[row.variantId], [field]: e.target.value },
                        })
                      }
                    />
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <div className="mt-3 flex flex-wrap justify-between gap-2">
        <Button
          variant="primary"
          disabled={busy || Object.keys(edits).length === 0}
          onClick={() => void save()}
        >
          Save changes
        </Button>
        <span className="flex gap-2">
          <Button
            disabled={trail.length === 1}
            onClick={() => leave(() => setTrail(trail.slice(0, -1)))}
          >
            Previous
          </Button>
          <Button
            disabled={!page?.nextCursor}
            onClick={() => leave(() => setTrail([...trail, page!.nextCursor!]))}
          >
            Next
          </Button>
        </span>
      </div>
    </>
  );
}
