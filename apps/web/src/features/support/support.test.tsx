import { ToastProvider } from '@storeforge/ui';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { SupportPage } from '../store/support-page';
import { TicketPage } from '../store/ticket-page';
import type { SupportApi, Ticket } from './api';
import { TicketDetail } from './ticket-detail';

const ok = <T,>(data: T) => ({ ok: true as const, data, etag: null });
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

const ticket: Ticket = {
  id: '0198a000-0000-7000-8000-000000000001',
  number: 7,
  subject: 'Where is it?',
  status: 'open',
  priority: 'normal',
  channel: 'form',
  name: 'Sita',
  email: 'sita@shop.test',
  senderVerified: false,
  orderId: null,
  orderNumber: null,
  assigneeUserId: null,
  assigneeName: null,
  createdAt: '2026-12-21T04:00:00.000Z',
  lastMessageAt: '2026-12-21T04:00:00.000Z',
  messages: [
    {
      seq: 1,
      author: 'shopper',
      staffName: null,
      body: 'My parcel',
      internal: false,
      createdAt: '2026-12-21T04:00:00.000Z',
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the shopper’s help page', () => {
  it('offers the form, not a chat, when nobody is there', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(reply({ chat: 'offline' })));
    render(<TestRouter path="/support" ui={<SupportPage />} />);
    expect(await screen.findByText(/Nobody is there to chat/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Chat with us/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  it('tells a guest to look in their mail when no link comes back', async () => {
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(
        reply(url.endsWith('/status') ? { chat: 'off' } : { id: ticket.id, number: 7 }),
      ),
    );
    const user = userEvent.setup();
    render(<TestRouter path="/support" ui={<SupportPage />} />);
    await user.type(await screen.findByRole('textbox', { name: /Your name/ }), 'Sita');
    await user.type(screen.getByRole('textbox', { name: /^Email/ }), 'sita@shop.test');
    await user.type(screen.getByRole('textbox', { name: /Subject/ }), 'Parcel');
    await user.type(screen.getByRole('textbox', { name: /Message/ }), 'Where?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/emailed you a link/)).toBeTruthy();
  });

  it('shows a thread', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(reply(ticket)));
    render(<TestRouter path="/support/tickets/x" ui={<TicketPage ticketId={ticket.id} />} />);
    expect(await screen.findByText('My parcel')).toBeTruthy();
  });
});

describe('a ticket for staff', () => {
  it('adds an internal note as one', async () => {
    const write = vi.fn(async () => ok(ticket));
    const api = {
      ticket: vi.fn(async () => ok(ticket)),
      assignees: vi.fn(async () => ok({ items: [] })),
      online: vi.fn(async () => ok(undefined)),
      write,
    } as unknown as SupportApi;
    const user = userEvent.setup();
    render(
      <TestRouter
        path="/admin/support/x"
        ui={
          <ToastProvider>
            <TicketDetail ticketId={ticket.id} api={api} />
          </ToastProvider>
        }
      />,
    );
    expect(await screen.findByText('Unverified sender')).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /Internal note/ }));
    await user.type(screen.getByRole('textbox', { name: /^Internal note/ }), 'Call her');
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    expect(write).toHaveBeenCalledWith(ticket.id, 'Call her', true);
  });
});
