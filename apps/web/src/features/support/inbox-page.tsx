/** Tickets and chats, newest activity first, refreshed while the page is open. */
import { Badge, Button, Checkbox, EmptyState, PageHeader, Select, Skeleton } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { useSupportApi, type SupportApi, type TicketFilter } from './api';
import { PRIORITY_LABEL, STATUS_LABEL, options, usePoll, usePresence } from './shared';

export function InboxPage({ api: injected }: { api?: SupportApi }) {
  const api = useSupportApi(injected);
  const [filter, setFilter] = useState<TicketFilter>({});
  const [trail, setTrail] = useState<(string | undefined)[]>([undefined]);
  const cursor = trail.at(-1);
  const { state, reload, retry } = useResource(
    () => api.tickets({ ...filter, ...(cursor ? { cursor } : {}) }),
    `${JSON.stringify(filter)}|${cursor ?? ''}`,
  );
  const me = useResource(() => api.me(), 'me');
  const settings = useResource(() => api.settings(), 'settings');
  const presence = usePresence(api);
  usePoll(reload, 15_000);
  const canManage =
    me.state.status === 'ready' && me.state.data.permissions.includes('settings:manage');
  const chatOn = settings.state.status === 'ready' && settings.state.data.chatEnabled;

  function choose(key: keyof TicketFilter, value: string) {
    const next: Record<string, string> = { ...filter };
    if (value) next[key] = value;
    else delete next[key];
    setFilter(next as TicketFilter);
    setTrail([undefined]);
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader title="Support" description="Messages and chats from your shoppers." />
      <div className="flex flex-wrap items-center gap-4">
        {canManage ? (
          <Checkbox
            label="Offer live chat in the shop"
            checked={chatOn}
            onChange={(e) => void api.saveSettings(e.target.checked).then(() => settings.reload())}
          />
        ) : null}
        {chatOn ? (
          <Checkbox
            label="I am taking chats"
            checked={presence.takingChats}
            onChange={(e) => presence.setTakingChats(e.target.checked)}
          />
        ) : null}
        <Link to="/admin/faq">FAQ</Link>
        <Link to="/admin/questions">Product questions</Link>
      </div>
      <div className="flex flex-wrap gap-3">
        <Select
          label="Status"
          value={filter.status ?? ''}
          onChange={(e) => choose('status', e.target.value)}
          options={[{ value: '', label: 'Any' }, ...options(STATUS_LABEL)]}
        />
        <Select
          label="Priority"
          value={filter.priority ?? ''}
          onChange={(e) => choose('priority', e.target.value)}
          options={[{ value: '', label: 'Any' }, ...options(PRIORITY_LABEL)]}
        />
        <Select
          label="Assigned"
          value={filter.assignee ?? ''}
          onChange={(e) => choose('assignee', e.target.value)}
          options={[
            { value: '', label: 'Anyone' },
            { value: 'me', label: 'To me' },
            { value: 'none', label: 'Nobody' },
          ]}
        />
      </div>
      {state.status === 'loading' ? (
        <Skeleton className="h-40 w-full" />
      ) : state.status === 'error' ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <ErrorMessage error={state.error} what="the tickets" />
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : state.data.data.length === 0 ? (
        <EmptyState title="No tickets">Messages from your shoppers show here.</EmptyState>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {state.data.data.map((t) => (
            <li key={t.id} className="flex flex-col gap-1 py-2">
              <Link to="/admin/support/$ticketId" params={{ ticketId: t.id }}>
                #{t.number} {t.subject}
              </Link>
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone={t.status === 'open' ? 'warning' : 'neutral'}>
                  {STATUS_LABEL[t.status]}
                </Badge>
                {t.priority !== 'normal' ? (
                  <Badge tone={t.priority === 'low' ? 'neutral' : 'warning'}>
                    {PRIORITY_LABEL[t.priority]}
                  </Badge>
                ) : null}
                {t.channel === 'chat' ? <Badge tone="neutral">Chat</Badge> : null}
                <span>{t.name}</span>
                {t.senderVerified ? null : <Badge tone="warning">Unverified sender</Badge>}
                <span className="text-text-muted">{shortDate(t.lastMessageAt)}</span>
                <span className="text-text-muted">{t.assigneeName ?? 'Unassigned'}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        {trail.length > 1 ? (
          <Button onClick={() => setTrail(trail.slice(0, -1))}>Previous</Button>
        ) : null}
        {state.status === 'ready' && state.data.page.nextCursor ? (
          <Button onClick={() => setTrail([...trail, state.data.page.nextCursor!])}>Next</Button>
        ) : null}
      </div>
    </div>
  );
}
