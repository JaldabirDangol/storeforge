import type { PaymentStart } from '@storeforge/contracts';
import { Button } from '@storeforge/ui';
import { useRef, useState } from 'react';
import type { Reply } from './checkout-client';

export const PROVIDER_NAMES = { khalti: 'Khalti', esewa: 'eSewa' } as const;

/** Whether a payment method sends the shopper to a provider. */
export const isOnline = (method: string): method is keyof typeof PROVIDER_NAMES =>
  method in PROVIDER_NAMES;

// The order's token, kept for this tab while the shopper is away at the provider: the page they
// come back to has no token in its address.
const key = (orderId: string) => `order-token:${orderId}`;

export function keepOrderToken(orderId: string, token: string): void {
  try {
    sessionStorage.setItem(key(orderId), token);
  } catch {
    // Storage is off: the emailed link still opens the order.
  }
}

export function keptOrderToken(orderId: string): string {
  try {
    return sessionStorage.getItem(key(orderId)) ?? '';
  } catch {
    return '';
  }
}

/** Takes the browser to the provider. False when there is nowhere to go (already paid). */
export function goToProvider(start: PaymentStart): boolean {
  if (start.type === 'paid' || !start.url.startsWith('https://')) return false;
  if (start.type === 'redirect') {
    window.location.assign(start.url);
    return true;
  }
  // eSewa takes a form the browser posts itself.
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = start.url;
  for (const [name, value] of Object.entries(start.fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  form.submit();
  return true;
}

const ERRORS: Record<string, string> = {
  PAYMENT_PENDING: 'Your earlier payment is still being processed. Do not pay again yet.',
  PAYMENT_NOT_POSSIBLE: 'This order can no longer be paid online. Contact the store.',
  PAYMENT_PROVIDER_UNAVAILABLE: 'The payment service did not answer. Try again in a moment.',
  RATE_LIMITED: 'Too many attempts. Wait a while and try again.',
};

export function PayButton({
  method,
  pay,
  onPaid,
}: {
  method: keyof typeof PROVIDER_NAMES;
  /** Starts the payment with an idempotency key. */
  pay: (key: string) => Promise<Reply<PaymentStart>>;
  /** The server found the order already paid. */
  onPaid: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef('');

  async function start() {
    setBusy(true);
    setError('');
    attempt.current ||= crypto.randomUUID();
    const reply = await pay(attempt.current);
    // A retry of an unanswered request keeps its key; any answer ends it.
    if (reply.ok || reply.code !== 'NETWORK') attempt.current = '';
    if (reply.ok && goToProvider(reply.data)) return;
    setBusy(false);
    if (reply.ok) onPaid();
    else setError(ERRORS[reply.code] ?? 'The payment could not be started. Try again.');
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="primary" size="lg" loading={busy} onClick={() => void start()}>
        Pay with {PROVIDER_NAMES[method]}
      </Button>
      <p role="alert" className="text-danger empty:hidden">
        {error}
      </p>
    </div>
  );
}
