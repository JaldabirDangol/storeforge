/** Browser calls for tickets, chat and product questions; the session cookie stays same-origin. */
import {
  TICKET_TOKEN_HEADER,
  type QuestionWrite,
  type StoreQuestionList,
  type StoreSupportStatus,
  type StoreTicket,
  type StoreTicketList,
  type TicketCreate,
  type TicketCreated,
} from '@storeforge/contracts';

export type Reply<T> = { ok: true; data: T } | { ok: false; status: number; code: string };

async function send<T>(path: string, init: RequestInit = {}): Promise<Reply<T>> {
  try {
    const res = await fetch(`/api/v1/store/${path}`, { credentials: 'same-origin', ...init });
    if (res.ok) {
      const text = await res.text();
      return { ok: true, data: (text ? JSON.parse(text) : undefined) as T };
    }
    const body = (await res.json().catch(() => ({}))) as { code?: string };
    return { ok: false, status: res.status, code: body.code ?? 'UNKNOWN' };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
}

const post = (body: unknown, token?: string): RequestInit => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    ...(token ? { [TICKET_TOKEN_HEADER]: token } : {}),
  },
  body: JSON.stringify(body),
});

export const supportError = (code: string): string =>
  ({
    RATE_LIMITED: 'Too many messages. Wait a while and try again.',
    CHAT_OFFLINE: 'Nobody is there to chat any more. Send a message instead.',
    TOO_MANY_OPEN_TICKETS: 'You already have many open tickets. Reply on one of them.',
    TOO_MANY_QUESTIONS: 'Your earlier questions are still waiting for an answer.',
    CODE_INVALID: 'That code is wrong or has expired. Ask for a new one.',
    TICKET_CLOSED: 'This ticket is closed. Send a new message instead.',
    VALIDATION_FAILED: 'Check the fields. A message may hold at most 4 links.',
    NETWORK: 'No connection. Check your internet and try again.',
  })[code] ?? 'Something went wrong. Try again.';

export const fetchSupportStatus = () => send<StoreSupportStatus>('support/status');
export const createTicket = (input: TicketCreate) =>
  send<TicketCreated>('support/tickets', post(input));
export const fetchTicket = (id: string, token: string, after: number) =>
  send<StoreTicket>(`support/tickets/${encodeURIComponent(id)}?after=${after}`, {
    headers: token ? { [TICKET_TOKEN_HEADER]: token } : {},
  });
export const replyToTicket = (id: string, token: string, body: string) =>
  send<StoreTicket>(`support/tickets/${encodeURIComponent(id)}/messages`, post({ body }, token));
export const verifyTicketCode = (id: string, token: string, code: string) =>
  send<StoreTicket>(`support/tickets/${encodeURIComponent(id)}/verify`, post({ code }, token));
export const resendTicketCode = (id: string, token: string) =>
  send<void>(`support/tickets/${encodeURIComponent(id)}/verify/resend`, post({}, token));
export const fetchMyTickets = () => send<StoreTicketList>('me/tickets');
export const fetchQuestions = (slug: string) =>
  send<StoreQuestionList>(`support/questions/${encodeURIComponent(slug)}`);
export const askQuestion = (slug: string, input: QuestionWrite) =>
  send<void>(`me/questions/${encodeURIComponent(slug)}`, post(input));
