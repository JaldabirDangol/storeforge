import { Button, Input, Money, useToast } from '@storeforge/ui';
import { useMemo, useState, type FormEvent } from 'react';
import type { ApiResult } from '../catalog/api';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { browserPaymentsApi, type PaymentsApi } from './api';
import { AttemptLine } from './attempt-line';

/** One order's online payment attempts and refunds, inside the order page. */
export function OrderPayments({
  orderId,
  canCheck,
  canRefund,
  onChanged,
  api: injected,
}: {
  orderId: string;
  canCheck: boolean;
  canRefund: boolean;
  onChanged: () => void;
  api?: PaymentsApi;
}) {
  const api = useMemo(() => injected ?? browserPaymentsApi(), [injected]);
  const toast = useToast();
  const { state, reload } = useResource(() => api.ofOrder(orderId), orderId);
  const [busy, setBusy] = useState(false);

  if (state.status !== 'ready') {
    return state.status === 'error' ? <p>The payment details could not be loaded.</p> : null;
  }
  const { attempts, refunds, refundable } = state.data;

  async function run(action: () => Promise<ApiResult<unknown>>) {
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      toast.show({ tone: 'error', title: 'That did not work', description: result.message });
    }
    await reload();
    onChanged();
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    // Typed in rupees, sent in paisa.
    const amount = Math.round(Number(new FormData(form).get('amount')) * 100);
    if (amount > 0) {
      void run(() => api.refund(orderId, amount, crypto.randomUUID())).then(() => form.reset());
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {attempts.length > 0 ? (
        <ul aria-label="Payment attempts" className="flex flex-col gap-1">
          {attempts.map((a) => (
            <li key={a.id}>
              <AttemptLine
                attempt={a}
                busy={busy}
                onCheck={canCheck ? () => void run(() => api.check(a.id)) : undefined}
                onResolve={canCheck ? (note) => void run(() => api.resolve(a.id, note)) : undefined}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {refunds.length > 0 ? (
        <ul aria-label="Refunds" className="flex flex-col gap-2">
          {refunds.map((r) => (
            <li key={r.id}>
              Refund <Money value={r.amount} />
              {r.reason ? ` (${r.reason})` : ''}:{' '}
              {r.paidAt
                ? `sent ${shortDate(r.paidAt)}${r.reference ? `, ${r.reference}` : ''}`
                : 'owed'}
              {r.providerState === 'unknown' || r.providerState === 'sending' ? (
                <p className="text-danger">
                  It may or may not have been sent. Check the provider’s dashboard before sending
                  anything, then mark it as paid.
                </p>
              ) : r.providerState === 'failed' ? (
                <p className="text-danger">The provider refused: {r.providerMessage}</p>
              ) : null}
              {canRefund && r.canSend ? (
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const mobile = String(new FormData(event.currentTarget).get('mobile') ?? '');
                    void run(() => api.send(orderId, r.id, mobile.trim(), crypto.randomUUID()));
                  }}
                >
                  <Input
                    name="mobile"
                    label="Mobile number (only for bank payments)"
                    pattern="9[0-9]{9}"
                  />
                  <Button type="submit" disabled={busy}>
                    Send through Khalti
                  </Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canRefund && refundable.amount > 0 ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={add}>
          <Input
            name="amount"
            type="number"
            label="Refund part or all of it (Rs)"
            min="0.01"
            max={refundable.amount / 100}
            step="0.01"
            required
          />
          <Button type="submit" variant="quiet" disabled={busy}>
            Add refund
          </Button>
        </form>
      ) : null}
    </div>
  );
}
