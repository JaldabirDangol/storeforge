import type { StoreTicketSummary } from '@storeforge/contracts';
import { Badge } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { RowsSkeleton } from '../store/loading';
import { fetchMyTickets } from '../store/support-client';
import { AccountNav, useSignInRedirect } from './account-nav';

const STATUS = {
  open: 'Waiting for the store',
  pending: 'Store replied',
  resolved: 'Resolved',
  closed: 'Closed',
} as const;

export function SupportListPage() {
  const toSignIn = useSignInRedirect();
  const [items, setItems] = useState<StoreTicketSummary[] | 'failed'>();

  useEffect(() => {
    void fetchMyTickets().then((r) => {
      if (r.ok) setItems(r.data.items);
      else if (r.status === 401) toSignIn();
      else setItems('failed');
    });
  }, []);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <AccountNav />
      <p>
        <Link to="/support">Write to the store</Link>
      </p>
      {items === undefined ? (
        <RowsSkeleton label="Loading your messages…" />
      ) : items === 'failed' ? (
        <p>Your messages could not be loaded. Reload the page.</p>
      ) : items.length === 0 ? (
        <p>You have not written to the store.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {items.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 py-3">
              <Link to="/support/tickets/$ticketId" params={{ ticketId: t.id }}>
                #{t.number} {t.subject}
              </Link>
              <Badge tone={t.status === 'pending' ? 'warning' : 'neutral'}>
                {STATUS[t.status]}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
