/** Staff filing a return on a shopper's behalf, from the order page. */
import { Banner, Button, Input, Select, Textarea } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { toResult } from '../catalog/api';
import { RETURN_REASON, returnsClient, type AdminReturn } from './client';

interface Line {
  id: string;
  productTitle: string;
  variantLabel: string | null;
  quantity: number;
  returnable: boolean;
}

/**
 * Shown for a delivered order. The server decides whether a return is possible and how many
 * units may still go back; this form only asks what the shopper said on the phone.
 */
export function StaffReturnForm({
  orderId,
  lines,
  onFiled,
}: {
  orderId: string;
  lines: Line[];
  onFiled?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filed, setFiled] = useState<AdminReturn | null>(null);
  const eligible = lines.filter((l) => l.returnable);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const items = eligible.flatMap((l) => {
      const quantity = Number(data.get(`qty-${l.id}`) ?? 0);
      return quantity > 0 ? [{ orderLineId: l.id, quantity }] : [];
    });
    if (items.length === 0) {
      setError('Enter how many of at least one item are coming back.');
      return;
    }
    const details = String(data.get('details') ?? '').trim();
    setBusy(true);
    setError(null);
    const result = await toResult(() =>
      returnsClient().POST('/api/v1/admin/returns', {
        body: {
          orderId,
          reason: String(data.get('reason')) as AdminReturn['reason'],
          ...(details ? { details } : {}),
          items,
        },
      }),
    );
    setBusy(false);
    if (result.ok) {
      setFiled(result.data);
      setOpen(false);
      onFiled?.();
    } else {
      setError(result.message);
    }
  }

  return (
    <section aria-labelledby="file-return" className="flex flex-col gap-2">
      <h2 id="file-return" className="font-semibold">
        Return for the customer
      </h2>
      {filed ? (
        <Banner tone="success" title="Return filed">
          <Link to="/admin/returns/$returnId" params={{ returnId: filed.id }}>
            Open the return
          </Link>{' '}
          to approve it.
        </Banner>
      ) : null}
      {!open ? (
        <Button variant="secondary" className="self-start" onClick={() => setOpen(true)}>
          File a return
        </Button>
      ) : (
        <form className="flex max-w-lg flex-col gap-3" onSubmit={(e) => void submit(e)}>
          <p className="text-text-secondary">
            For a customer who asked by phone or at the counter. The same limits apply as on the
            store: the time to return, and the units still left.
          </p>
          {eligible.map((l) => (
            <Input
              key={l.id}
              name={`qty-${l.id}`}
              type="number"
              min={0}
              max={l.quantity}
              defaultValue={0}
              label={`${l.productTitle}${l.variantLabel ? ` (${l.variantLabel})` : ''}: units, of ${l.quantity}`}
            />
          ))}
          {eligible.length === 0 ? <p>None of the items on this order can be returned.</p> : null}
          <Select
            name="reason"
            label="Reason"
            defaultValue="damaged"
            options={Object.entries(RETURN_REASON).map(([value, label]) => ({ value, label }))}
          />
          <Textarea name="details" label="What the customer said (optional)" maxLength={1000} />
          {error ? (
            <p role="alert" className="text-danger">
              {error}
            </p>
          ) : null}
          <span className="flex gap-2">
            <Button type="submit" variant="primary" disabled={busy || eligible.length === 0}>
              File the return
            </Button>
            <Button type="button" variant="quiet" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </span>
        </form>
      )}
    </section>
  );
}
