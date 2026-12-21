import type {
  CheckoutQuote,
  CheckoutQuoteRequest,
  CheckoutRequest,
  CheckoutResult,
  PaymentStart,
  StoreOrder,
} from '@storeforge/contracts';
import { ORDER_TOKEN_HEADER } from './checkout-constants';

/** Checkout calls, from the browser so the cart and session cookies stay same-origin. */

export type Reply<T> = { ok: true; data: T } | { ok: false; code: string; detail: string | null };

export async function send<T>(path: string, init: RequestInit): Promise<Reply<T>> {
  try {
    const res = await fetch(`/api/v1/store/${path}`, init);
    const body = (await res.json()) as unknown;
    if (res.ok) return { ok: true, data: body as T };
    const problem = body as { code?: string; detail?: string };
    return { ok: false, code: problem.code ?? 'UNKNOWN', detail: problem.detail ?? null };
  } catch {
    return { ok: false, code: 'NETWORK', detail: null };
  }
}

const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

export const fetchQuote = (input: CheckoutQuoteRequest) =>
  send<CheckoutQuote>('checkout/quote', post(input));

export const placeOrder = (input: CheckoutRequest, key: string) =>
  send<CheckoutResult>('checkout', post(input, { 'idempotency-key': key }));

export const fetchOrder = (id: string, token: string) =>
  send<StoreOrder>(`orders/${encodeURIComponent(id)}`, {
    method: 'GET',
    headers: { [ORDER_TOKEN_HEADER]: token },
  });

export const payOrder = (id: string, token: string, key: string) =>
  send<PaymentStart>(`orders/${encodeURIComponent(id)}/pay`, {
    method: 'POST',
    headers: { [ORDER_TOKEN_HEADER]: token, 'idempotency-key': key },
  });

export const payMyOrder = (id: string, key: string) =>
  send<PaymentStart>(`me/orders/${encodeURIComponent(id)}/pay`, {
    method: 'POST',
    headers: { 'idempotency-key': key },
  });
