/** What the store's suggestions were shown, opened and followed by, for the owner. */
import { createApiClient, type components } from '@storeforge/api-client';
import {
  Button,
  EmptyState,
  Money,
  PageHeader,
  Select,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '@storeforge/ui';
import { useState, type ReactNode } from 'react';
import { toResult } from '../catalog/api';
import { ErrorMessage } from '../catalog/product-list';
import { useResource } from '../catalog/use-resource';
import { percent } from '../overview/kpi-tiles';

type Performance = components['schemas']['RecommendationPerformance'];
type Figures = Performance['totals'];

const STRATEGIES: Record<Performance['strategies'][number]['strategy'], string> = {
  'for-you': 'Recommended for you',
  browsing: 'Based on your browsing',
  interest: 'Popular in a liked category',
  similar: 'Similar products',
  together: 'Frequently bought together',
  complementary: 'Goes well with',
  brand: 'More from the brand',
  continue: 'Continue shopping',
  recent: 'Recently viewed',
  trending: 'Trending now',
  'best-sellers': 'Best sellers',
  new: 'New arrivals',
};
const PLACEMENTS: Record<Performance['placements'][number]['placement'], string> = {
  home: 'Home page',
  product: 'Product pages',
  cart: 'Bag',
  wishlist: 'Wishlist',
  search: 'Search without results',
};
const PERIODS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

const client = () =>
  createApiClient({
    baseUrl: globalThis.window?.location.origin ?? '',
    fetch: (request) => globalThis.fetch(request),
  });

const rate = (part: number, whole: number) => (whole === 0 ? '–' : `${percent(part, whole)}%`);

export function RecommendationPerformance() {
  const [days, setDays] = useState('30');
  const { state, retry } = useResource(
    () =>
      toResult(() =>
        client().GET('/api/v1/admin/recommendations/performance', {
          params: { query: { days: Number(days) } },
        }),
      ),
    days,
  );
  const data = state.status === 'ready' ? state.data : null;

  return (
    <>
      <PageHeader
        title="Recommendations"
        description="How often suggested products were shown and opened, and what was bought after that."
      />
      <Select
        label="Period"
        options={PERIODS}
        value={days}
        onChange={(e) => setDays(e.target.value)}
        wrapperClassName="mb-4 max-w-48"
      />
      {state.status === 'error' ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <ErrorMessage error={state.error} what="the recommendation figures" />
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : data && data.totals.impressions + data.totals.clicks === 0 ? (
        <EmptyState title="Nothing shown yet">
          Figures appear here once shoppers see suggested products in your store.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-6" aria-busy={!data || undefined}>
          <div className="flex flex-col gap-2">
            <dl className="grid grid-cols-2 overflow-hidden rounded-md border border-border bg-surface md:grid-cols-4">
              <Tile label="Products shown" value={data && number(data.totals.impressions)} />
              <Tile
                label="Opened"
                value={data && number(data.totals.clicks)}
                note={data && `${rate(data.totals.clicks, data.totals.impressions)} of those shown`}
              />
              <Tile
                label="Bought after opening"
                value={data && number(data.totals.purchases)}
                note={data && `${rate(data.totals.purchases, data.totals.clicks)} of those opened`}
              />
              <Tile
                label="Sales after opening"
                value={data && <Money value={data.totals.revenue} />}
              />
            </dl>
            <p className="max-w-prose text-sm text-text-secondary">
              A sale counts when the same shopper opened that product from a suggestion in the 7
              days before. Some of them would have bought it anyway, so this is not extra revenue.
            </p>
          </div>
          {data ? (
            <>
              <Breakdown
                caption="By list"
                first="List"
                rows={data.strategies.map((s) => ({ name: STRATEGIES[s.strategy], ...s }))}
              />
              <Breakdown
                caption="By place"
                first="Place"
                rows={data.placements.map((p) => ({ name: PLACEMENTS[p.placement], ...p }))}
              />
              <Products rows={data.products} />
            </>
          ) : (
            <Skeleton className="h-60" />
          )}
        </div>
      )}
    </>
  );
}

const number = (n: number) => <span className="tabular">{n.toLocaleString('en')}</span>;

function Tile({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0 border-border px-4 py-4 odd:border-r md:border-r md:last:border-r-0 max-md:nth-[-n+2]:border-b">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-text-primary">
        {value ?? <Skeleton className="h-8 w-24" />}
      </dd>
      {note ? <dd className="mt-1 text-xs text-text-secondary">{note}</dd> : null}
    </div>
  );
}

function Heads({ names }: { names: readonly string[] }) {
  return (
    <TableHead>
      <TableRow>
        {names.map((name) => (
          <TableHeaderCell key={name}>{name}</TableHeaderCell>
        ))}
      </TableRow>
    </TableHead>
  );
}

function Breakdown({
  caption,
  first,
  rows,
}: {
  caption: string;
  /** The first column's name. */
  first: string;
  rows: readonly (Figures & { name: string })[];
}) {
  return (
    <section aria-label={caption} className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-text-primary">{caption}</h2>
      <Table caption={caption}>
        <Heads names={[first, 'Shown', 'Opened', 'Rate', 'Added to bag', 'Bought', 'Sales']} />
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.name}>
              <TableCell>{r.name}</TableCell>
              <TableCell>{number(r.impressions)}</TableCell>
              <TableCell>{number(r.clicks)}</TableCell>
              <TableCell>{rate(r.clicks, r.impressions)}</TableCell>
              <TableCell>{number(r.addsToBag)}</TableCell>
              <TableCell>{number(r.purchases)}</TableCell>
              <TableCell>
                <Money value={r.revenue} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

function Products({ rows }: { rows: Performance['products'] }) {
  return (
    <section aria-label="Most opened products" className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-text-primary">Most opened products</h2>
      <Table caption="Most opened products">
        <Heads names={['Product', 'Shown', 'Opened', 'Rate']} />
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.slug}>
              <TableCell>{r.title}</TableCell>
              <TableCell>{number(r.impressions)}</TableCell>
              <TableCell>{number(r.clicks)}</TableCell>
              <TableCell>{rate(r.clicks, r.impressions)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
