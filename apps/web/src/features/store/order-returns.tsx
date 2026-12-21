/**
 * Returns on a shopper's order: what can be sent back, the request with its photos, and how each
 * earlier request is going. Used by the guest's order link and by the account.
 */
import {
  MAX_RETURN_PHOTOS,
  type ReturnCreate,
  type StoreOrderReturns,
  type StoreReturn,
  type StoreReturnBlock,
} from '@storeforge/contracts';
import { Badge, Banner, Button, Checkbox, Money, Select, Textarea } from '@storeforge/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { ORDER_TOKEN_HEADER } from './checkout-constants';

const REASONS: { value: ReturnCreate['reason']; label: string }[] = [
  { value: 'damaged', label: 'Arrived damaged or faulty' },
  { value: 'wrong_item', label: 'Wrong item' },
  { value: 'not_as_described', label: 'Not as described' },
  { value: 'changed_mind', label: 'Changed my mind' },
  { value: 'other', label: 'Something else' },
];

const STATUS: Record<StoreReturn['status'], string> = {
  requested: 'Waiting for the store',
  approved: 'Approved, send the items back',
  rejected: 'Declined',
  cancelled: 'Cancelled',
  received: 'Items received',
  completed: 'Finished',
};

/** Why there is no form; nothing is said when returns are off or the order is not delivered. */
const BLOCKED: Partial<Record<StoreReturnBlock, string>> = {
  window_closed: 'The time to return this order has passed.',
  nothing_left: 'There is nothing left to return on this order.',
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kathmandu',
  });

/** `token` is the order link's, for a guest; without it the signed-in shopper's routes are used. */
export function OrderReturns({ orderId, token }: { orderId: string; token?: string }) {
  const [state, setState] = useState<StoreOrderReturns | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = encodeURIComponent(orderId);
  const base = `/api/v1/store/${token === undefined ? 'me/orders' : 'orders'}/${id}/returns`;

  async function send(path: string, init: RequestInit = {}): Promise<StoreOrderReturns | null> {
    try {
      const res = await fetch(base + path, {
        ...init,
        credentials: 'same-origin',
        headers: {
          ...(token === undefined ? {} : { [ORDER_TOKEN_HEADER]: token }),
          ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}),
        },
      });
      return res.ok ? ((await res.json()) as StoreOrderReturns) : null;
    } catch {
      return null;
    }
  }

  useEffect(() => {
    let live = true;
    void send('').then((r) => live && setState(r));
    return () => {
      live = false;
    };
  }, [orderId, token]);

  if (!state || (state.blocked === 'disabled' && state.returns.length === 0)) return null;
  if (state.blocked === 'not_delivered' && state.returns.length === 0) return null;

  async function request(input: ReturnCreate, photos: File[]) {
    setBusy(true);
    setError('');
    let next = await send('', { method: 'POST', body: JSON.stringify(input) });
    if (!next) {
      setBusy(false);
      setError('The return could not be requested. Reload the page and try again.');
      return;
    }
    const created = next.returns.findLast((r) => r.status === 'requested');
    let failed = 0;
    for (const photo of photos) {
      const body = new FormData();
      body.set('file', photo);
      const added = await send(`/${created!.id}/photos`, { method: 'POST', body });
      if (added) next = added;
      else failed += 1;
    }
    setState(next);
    setBusy(false);
    if (failed > 0) {
      setError(`Your request was sent, but ${failed} of the photos could not be added.`);
    }
  }

  async function cancel(returnId: string) {
    setBusy(true);
    setError('');
    const next = await send(`/${returnId}/cancel`, { method: 'POST' });
    setBusy(false);
    if (next) setState(next);
    else setError('The return could not be cancelled. The store may have the items already.');
  }

  const note = state.blocked ? BLOCKED[state.blocked] : null;
  return (
    <section aria-labelledby="returns-heading" className="flex flex-col gap-3">
      <h2 id="returns-heading" className="text-lg font-semibold">
        Returns
      </h2>
      {error ? <Banner tone="danger" title={error} live /> : null}
      {state.returns.map((r) => (
        <article key={r.id} className="flex flex-col gap-2 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{STATUS[r.status]}</Badge>
            <span className="text-sm text-text-secondary">Asked {day(r.createdAt)}</span>
          </div>
          <ul>
            {r.items.map((i, n) => (
              <li key={n}>
                {i.quantity} x {i.productTitle}
                {i.variantLabel ? ` (${i.variantLabel})` : ''}
              </li>
            ))}
          </ul>
          {r.decisionNote ? <p>From the store: {r.decisionNote}</p> : null}
          {r.refund ? (
            <p>
              Refund <Money value={r.refund.amount} />{' '}
              {r.refund.paidAt ? `sent ${day(r.refund.paidAt)}` : 'will be sent by the store'}
            </p>
          ) : null}
          {r.status === 'requested' || r.status === 'approved' ? (
            <Button variant="quiet" disabled={busy} onClick={() => void cancel(r.id)}>
              Cancel this return
            </Button>
          ) : null}
        </article>
      ))}
      {state.blocked === null ? (
        <ReturnForm state={state} busy={busy} onSubmit={request} />
      ) : note ? (
        <p className="text-text-secondary">{note}</p>
      ) : null}
    </section>
  );
}

function ReturnForm({
  state,
  busy,
  onSubmit,
}: {
  state: StoreOrderReturns;
  busy: boolean;
  onSubmit: (input: ReturnCreate, photos: File[]) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [problem, setProblem] = useState('');

  if (!open) {
    return (
      <>
        {state.windowEndsAt ? (
          <p className="text-text-secondary">You can ask until {day(state.windowEndsAt)}.</p>
        ) : null}
        <Button onClick={() => setOpen(true)}>Return items</Button>
      </>
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const items = Object.entries(chosen).map(([orderLineId, quantity]) => ({
      orderLineId,
      quantity,
    }));
    const photos = form.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
    if (items.length === 0) return setProblem('Choose what you want to return.');
    if (photos.length > MAX_RETURN_PHOTOS) {
      return setProblem(`Add at most ${MAX_RETURN_PHOTOS} photos.`);
    }
    setProblem('');
    const details = String(form.get('details') ?? '').trim();
    void onSubmit(
      {
        reason: form.get('reason') as ReturnCreate['reason'],
        ...(details ? { details } : {}),
        items,
      },
      photos,
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2">What do you want to return?</legend>
        {state.items.map((item) => {
          const name = `${item.productTitle}${item.variantLabel ? ` (${item.variantLabel})` : ''}`;
          const picked = chosen[item.orderLineId];
          if (item.maxQuantity === 0) {
            return (
              <p key={item.orderLineId} className="text-text-secondary">
                {name}: {item.returnable ? 'already returned' : 'cannot be returned'}
              </p>
            );
          }
          return (
            <div key={item.orderLineId} className="flex flex-wrap items-end gap-3">
              <Checkbox
                label={name}
                checked={picked !== undefined}
                onChange={(e) => {
                  const next = { ...chosen };
                  if (e.target.checked) next[item.orderLineId] = item.maxQuantity;
                  else delete next[item.orderLineId];
                  setChosen(next);
                }}
              />
              {picked !== undefined && item.maxQuantity > 1 ? (
                <Select
                  label={`How many of ${name}`}
                  value={String(picked)}
                  onChange={(e) =>
                    setChosen({ ...chosen, [item.orderLineId]: Number(e.target.value) })
                  }
                  options={Array.from({ length: item.maxQuantity }, (_, i) => ({
                    value: String(i + 1),
                    label: String(i + 1),
                  }))}
                />
              ) : null}
            </div>
          );
        })}
      </fieldset>
      <Select label="Why?" name="reason" required placeholder="Choose" options={REASONS} />
      <Textarea label="Tell the store more (optional)" name="details" maxLength={1000} />
      <label className="flex flex-col gap-1.5">
        <span>Photos (optional, up to {MAX_RETURN_PHOTOS})</span>
        <input type="file" name="photos" multiple accept="image/jpeg,image/png,image/webp" />
      </label>
      {problem ? <Banner tone="danger" title={problem} live /> : null}
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>
          Send request
        </Button>
        <Button variant="quiet" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
    </form>
  );
}
