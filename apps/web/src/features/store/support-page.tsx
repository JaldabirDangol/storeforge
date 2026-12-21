/**
 * Help page: the contact form, and live chat while staff are there. With nobody there, or chat
 * off, the form opens a ticket that is answered by email.
 */
import type { StoreSupportStatus } from '@storeforge/contracts';
import { Banner, Button, Input, Textarea } from '@storeforge/ui';
import { Link, useRouter } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { createTicket, fetchSupportStatus, supportError } from './support-client';

export function SupportPage({ orderNumber }: { orderNumber?: number | undefined }) {
  const router = useRouter();
  const [chat, setChat] = useState<StoreSupportStatus['chat']>('off');
  const [chatting, setChatting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mailed, setMailed] = useState(false);

  useEffect(() => {
    let live = true;
    const ask = () => void fetchSupportStatus().then((r) => live && r.ok && setChat(r.data.chat));
    ask();
    const timer = setInterval(ask, 30_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const number = Number(text('orderNumber').replace(/^#/, ''));
    setBusy(true);
    setError('');
    setMailed(false);
    const formElement = event.currentTarget;
    const reply = await createTicket({
      channel: chatting ? 'chat' : 'form',
      name: text('name'),
      message: text('message'),
      website: text('website'),
      ...(text('email') ? { email: text('email') } : {}),
      ...(text('subject') ? { subject: text('subject') } : {}),
      ...(Number.isInteger(number) && number > 0 ? { orderNumber: number } : {}),
    });
    setBusy(false);
    if (reply.ok && !reply.data.token) {
      formElement.reset();
      setMailed(true);
      return;
    }
    if (reply.ok) {
      void router.navigate({
        to: '/support/tickets/$ticketId',
        params: { ticketId: reply.data.id },
        hash: reply.data.token!,
      });
      return;
    }
    if (reply.code === 'CHAT_OFFLINE') {
      setChat('offline');
      setChatting(false);
    }
    setError(supportError(reply.code));
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Help</h1>
      <p>
        Look in the <Link to="/faq">frequently asked questions</Link>, or write to us.
      </p>
      {chat === 'online' && !chatting ? (
        <Button onClick={() => setChatting(true)}>Chat with us now</Button>
      ) : null}
      {chat === 'offline' ? (
        <p className="text-text-secondary">
          Nobody is there to chat at the moment. Send a message and we will answer by email.
        </p>
      ) : null}
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{chatting ? 'Start a chat' : 'Send a message'}</h2>
        <Input label="Your name" name="name" autoComplete="name" required maxLength={100} />
        <Input label="Email" name="email" type="email" autoComplete="email" required />
        {chatting ? null : (
          <>
            <Input label="Subject" name="subject" maxLength={150} required />
            <Input
              label="Order number (optional)"
              name="orderNumber"
              inputMode="numeric"
              defaultValue={orderNumber}
            />
          </>
        )}
        <Textarea label="Message" name="message" required maxLength={4000} />
        {/* For bots only: people neither see it nor reach it. */}
        <div aria-hidden="true" className="absolute -left-[9999px]">
          <label>
            Website
            <input name="website" tabIndex={-1} autoComplete="off" />
          </label>
        </div>
        {mailed ? (
          <Banner tone="success" title="Sent. We have emailed you a link to your message." live />
        ) : null}
        {error ? <Banner tone="danger" title={error} live /> : null}
        <div className="flex gap-2">
          <Button type="submit" loading={busy}>
            {chatting ? 'Start chat' : 'Send'}
          </Button>
          {chatting ? (
            <Button variant="quiet" onClick={() => setChatting(false)}>
              Send a message instead
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
