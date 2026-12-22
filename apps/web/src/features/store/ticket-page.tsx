/**
 * One ticket or chat, for whoever holds its link (the token is in the URL fragment) or the
 * signed-in shopper it belongs to. New messages are asked for every few seconds.
 */
import type { StoreSupportMessage, StoreTicket } from '@storeforge/contracts';
import { Banner, Button, Input, Textarea } from '@storeforge/ui';
import { Link, useLocation } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { RowsSkeleton } from './loading';
import {
  fetchTicket,
  replyToTicket,
  resendTicketCode,
  supportError,
  verifyTicketCode,
} from './support-client';

const CHAT_POLL_MS = 4000;
const TICKET_POLL_MS = 30_000;

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kathmandu',
  });

/** Adds what is new; the same message can arrive from a reply and from a poll. */
function merge(held: StoreSupportMessage[], more: StoreSupportMessage[]): StoreSupportMessage[] {
  const bySeq = new Map([...held, ...more].map((m) => [m.seq, m]));
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

export function TicketPage({ ticketId }: { ticketId: string }) {
  const token = useLocation({ select: (l) => l.hash });
  const [ticket, setTicket] = useState<StoreTicket | null>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const last = useRef(0);

  const take = useCallback((next: StoreTicket) => {
    last.current = Math.max(last.current, ...next.messages.map((m) => m.seq));
    setTicket((held) => ({ ...next, messages: merge(held?.messages ?? [], next.messages) }));
  }, []);

  const poll = useCallback(async () => {
    const reply = await fetchTicket(ticketId, token, last.current);
    if (reply.ok) take(reply.data);
    // A missed round is caught up by the next; only a ticket that is not there is an answer.
    else if (reply.status === 404) setTicket(null);
  }, [ticketId, token, take]);

  const every = ticket?.channel === 'chat' ? CHAT_POLL_MS : TICKET_POLL_MS;
  useEffect(() => {
    last.current = 0;
    setTicket(undefined);
    void poll();
  }, [poll]);
  useEffect(() => {
    // Not while the tab is hidden, so that a reply made then is mailed.
    const timer = setInterval(() => !document.hidden && void poll(), every);
    return () => clearInterval(timer);
  }, [poll, every]);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '').trim();
    setBusy(true);
    setError('');
    setNotice('');
    const reply = await verifyTicketCode(ticketId, token, code);
    setBusy(false);
    if (!reply.ok) return setError(supportError(reply.code));
    take(reply.data);
  }

  async function resend() {
    setError('');
    const reply = await resendTicketCode(ticketId, token);
    if (reply.ok) setNotice('A new code is on its way.');
    else setError(supportError(reply.code));
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = String(new FormData(form).get('body') ?? '').trim();
    if (!body) return;
    setBusy(true);
    setError('');
    const reply = await replyToTicket(ticketId, token, body);
    setBusy(false);
    if (!reply.ok) return setError(supportError(reply.code));
    form.reset();
    // Holds only what came after the last message before this one, so poll fills any gap.
    await poll();
  }

  if (ticket === undefined) {
    return (
      <div className="mx-auto max-w-2xl">
        <RowsSkeleton label="Loading your messages…" />
      </div>
    );
  }
  if (ticket === null) {
    return (
      <p>
        This conversation could not be opened. Use the link in our email, or{' '}
        <Link to="/support">write to us again</Link>.
      </p>
    );
  }
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{ticket.subject}</h1>
      <p className="text-text-secondary">
        Ticket #{ticket.number}
        {ticket.orderNumber ? `, order #${ticket.orderNumber}` : ''}
        {ticket.status === 'resolved' ? ', resolved' : ''}
        {ticket.status === 'closed' ? ', closed' : ''}
      </p>
      <ol aria-live="polite" className="flex flex-col gap-3">
        {ticket.messages.map((m) => (
          <li
            key={m.seq}
            className={`flex max-w-[85%] flex-col gap-1 rounded-md border border-border p-3 ${
              m.author === 'shopper' ? 'self-end' : 'self-start bg-surface-raised'
            }`}
          >
            <span className="text-sm text-text-secondary">
              {m.author === 'shopper' ? 'You' : 'Store'}, {when(m.createdAt)}
            </span>
            <p className="whitespace-pre-line break-words">{m.body}</p>
          </li>
        ))}
      </ol>
      {error ? <Banner tone="danger" title={error} live /> : null}
      {ticket.verified ? null : (
        <form onSubmit={(e) => void confirm(e)} className="flex flex-col gap-2">
          <p>
            We emailed a six-digit code to the address you gave. Enter it to read our replies, so
            nobody else can read this chat in your name.
          </p>
          <Input
            label="Code"
            name="code"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
          />
          {notice ? <p role="status">{notice}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>
              Confirm
            </Button>
            <Button type="button" variant="secondary" onClick={() => void resend()}>
              Send a new code
            </Button>
          </div>
        </form>
      )}
      {ticket.status === 'closed' ? (
        <p>
          This ticket is closed. <Link to="/support">Send a new message</Link>.
        </p>
      ) : (
        <form onSubmit={(e) => void send(e)} className="flex flex-col gap-2">
          <Textarea label="Reply" name="body" required maxLength={4000} />
          <Button type="submit" loading={busy}>
            Send
          </Button>
        </form>
      )}
      {ticket.channel === 'chat' && ticket.verified ? (
        <p className="text-sm text-text-secondary">
          You can leave this page. If we reply while you are away, we email you a link.
        </p>
      ) : null}
    </div>
  );
}
