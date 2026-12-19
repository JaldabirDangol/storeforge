import { Badge, Money } from '@storeforge/ui';
import type { Price, ProductStatus } from './api';

const LABELS: Record<ProductStatus, { label: string; tone: 'neutral' | 'success' | 'warning' }> = {
  draft: { label: 'Draft', tone: 'warning' },
  published: { label: 'Published', tone: 'success' },
  archived: { label: 'Archived', tone: 'neutral' },
};

export function ProductStatusBadge({ status }: { status: ProductStatus }) {
  const { label, tone } = LABELS[status];
  return <Badge tone={tone}>{label}</Badge>;
}

/** "Rs 500" for one price, "Rs 500 to Rs 900" for a range, a dash when there are no variants. */
export function PriceRange({ from, to }: { from: Price | null; to: Price | null }) {
  if (!from || !to) return <span className="text-text-muted">No price</span>;
  if (from.amount === to.amount) return <Money value={from} />;
  return (
    <span>
      <Money value={from} /> to <Money value={to} />
    </span>
  );
}

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' });

export function shortDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}
