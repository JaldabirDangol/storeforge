/** One ticket for staff: the thread with internal notes, replying, and who handles it. */
import {
  Badge,
  Button,
  Checkbox,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import type { ApiResult } from '../catalog/api';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { useSupportApi, type SupportApi, type Ticket, type TicketUpdate } from './api';
import { PRIORITY_LABEL, STATUS_LABEL, options, usePoll, usePresence } from './shared';

export function TicketDetail({ ticketId, api: injected }: { ticketId: string; api?: SupportApi }) {
  const api = useSupportApi(injected);
  const toast = useToast();
  const { state, reload, retry, replace } = useResource(() => api.ticket(ticketId), ticketId);
  const staff = useResource(() => api.assignees(), 'assignees');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  usePresence(api);
  usePoll(reload, 5000);

  if (state.status === 'loading') return <Skeleton className="h-40 w-full" />;
  if (state.status === 'error') {
    return (
      <div role="alert" className="flex flex-col items-start gap-2">
        <ErrorMessage error={state.error} what="the ticket" />
        <Button onClick={retry}>Try again</Button>
      </div>
    );
  }
  const ticket = state.data;

  async function run(action: () => Promise<ApiResult<Ticket>>): Promise<boolean> {
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (result.ok) replace(result.data, null);
    else toast.show({ tone: 'error', title: 'That did not work', description: result.message });
    return result.ok;
  }
  const update = (body: TicketUpdate) => run(() => api.update(ticket.id, body));

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = String(new FormData(form).get('body') ?? '').trim();
    if (!body) return;
    void run(() => api.write(ticket.id, body, internal)).then((sent) => sent && form.reset());
  }

  function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('orderNumber') ?? '').trim();
    void update({ orderNumber: value ? Number(value) : null });
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link to="/admin/support">All tickets</Link>
      <PageHeader
        title={`#${ticket.number} ${ticket.subject}`}
        description={`${ticket.name}${ticket.email ? `, ${ticket.email}` : ''}`}
      />
      {ticket.senderVerified ? null : (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="warning">Unverified sender</Badge>
          Anybody may have typed this address. Check who they are before sharing order details.
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Status"
          value={ticket.status}
          disabled={busy}
          onChange={(e) => void update({ status: e.target.value as Ticket['status'] })}
          options={options(STATUS_LABEL)}
        />
        <Select
          label="Priority"
          value={ticket.priority}
          disabled={busy}
          onChange={(e) => void update({ priority: e.target.value as Ticket['priority'] })}
          options={options(PRIORITY_LABEL)}
        />
        <Select
          label="Assigned to"
          value={ticket.assigneeUserId ?? ''}
          disabled={busy}
          onChange={(e) => void update({ assigneeUserId: e.target.value || null })}
          options={[
            { value: '', label: 'Nobody' },
            ...(staff.state.status === 'ready'
              ? staff.state.data.items.map((s) => ({ value: s.userId, label: s.name }))
              : []),
          ]}
        />
        <form onSubmit={link} className="flex items-end gap-2">
          <Input
            key={ticket.orderNumber ?? 'none'}
            label="Order number"
            name="orderNumber"
            type="number"
            min="1"
            defaultValue={ticket.orderNumber ?? ''}
          />
          <Button type="submit" variant="quiet" disabled={busy}>
            Link
          </Button>
        </form>
        {ticket.orderId ? (
          <Link to="/admin/orders/$orderId" params={{ orderId: ticket.orderId }}>
            Open order
          </Link>
        ) : null}
      </div>
      <ol aria-label="Messages" className="flex flex-col gap-3">
        {ticket.messages.map((m) => (
          <li
            key={m.seq}
            className={`flex flex-col gap-1 rounded-md border border-border p-3 ${
              m.internal ? 'border-dashed bg-surface-raised' : ''
            }`}
          >
            <span className="flex flex-wrap items-center gap-2 text-sm text-text-secondary">
              {m.author === 'shopper' ? ticket.name : (m.staffName ?? 'System')},{' '}
              {shortDate(m.createdAt)}
              {m.internal ? <Badge tone="warning">Internal note</Badge> : null}
            </span>
            <p className="whitespace-pre-line break-words">{m.body}</p>
          </li>
        ))}
      </ol>
      <form onSubmit={send} className="flex flex-col gap-2">
        <Textarea
          label={internal ? 'Internal note' : 'Reply to the shopper'}
          name="body"
          required
          maxLength={4000}
        />
        <Checkbox
          label="Internal note: the shopper does not see it"
          checked={internal}
          onChange={(e) => setInternal(e.target.checked)}
        />
        <Button type="submit" loading={busy}>
          {internal ? 'Add note' : 'Send reply'}
        </Button>
      </form>
    </div>
  );
}
