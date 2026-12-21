import { Button, Dialog, Input, RadioGroup, Select, Sheet, Textarea } from '@storeforge/ui';
import { useState } from 'react';
import { fieldMessage } from '../catalog/messages';
import { useResource } from '../catalog/use-resource';
import {
  useStockApi,
  type StockAdjust,
  type StockAdjustResult,
  type StockItem,
  type StockMovement,
} from './api';

export const MAX_STOCK = 1_000_000_000;

type Mode = 'add' | 'remove' | 'set';

const REASONS: Record<StockMovement['reason'], string> = {
  received: 'Received new stock',
  recount: 'Counted the shelf',
  damaged: 'Damaged',
  lost: 'Lost',
  returned: 'Returned by a customer',
  correction: 'Correcting a mistake',
  other: 'Other',
  order_placed: 'Order placed',
  order_cancelled: 'Order cancelled',
  order_returned: 'Returned by customer',
};
const MANUAL = [
  'received',
  'recount',
  'damaged',
  'lost',
  'returned',
  'correction',
  'other',
] as const;
const DEFAULT_REASON: Record<Mode, (typeof MANUAL)[number]> = {
  add: 'received',
  remove: 'damaged',
  set: 'recount',
};

export function itemName(item: StockItem): string {
  return item.variantLabel ? `${item.productTitle} (${item.variantLabel})` : item.productTitle;
}

/** Add, remove or set the stock of one variant, with a reason. */
export function AdjustDialog({
  item,
  onClose,
  onSaved,
}: {
  item: StockItem;
  onClose: () => void;
  onSaved: (result: StockAdjustResult) => void;
}) {
  const api = useStockApi();
  const [mode, setMode] = useState<Mode>('add');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState<(typeof MANUAL)[number]>('received');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const typed = /^\d+$/.test(amount.trim()) ? Number(amount.trim()) : null;
  const after =
    typed === null
      ? null
      : mode === 'set'
        ? typed
        : item.available + (mode === 'add' ? typed : -typed);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    if (typed === null || typed > MAX_STOCK) return setError('Enter a whole number.');
    if (mode !== 'set' && typed === 0) return setError('Enter a number above zero.');
    if (mode === 'remove' && typed > item.available) {
      return setError(`Only ${item.available} in stock.`);
    }
    if (mode === 'set' && typed === item.available) {
      return setError('Stock already has that quantity.');
    }
    setError(undefined);
    setSaving(true);
    const body: StockAdjust = {
      reason,
      ...(mode === 'set' ? { quantity: typed } : { delta: mode === 'add' ? typed : -typed }),
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    const result = await api.adjust(item.variantId, body);
    setSaving(false);
    if (!result.ok) {
      const field = result.fields.delta ?? result.fields.quantity;
      if (field && result.status === 422) setError(fieldMessage(field));
      setFailure(result.message);
      return;
    }
    onSaved(result.data);
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title={`Adjust stock: ${itemName(item)}`}
      description={`${item.available} in stock now.`}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="adjust-stock" variant="primary" loading={saving}>
            Save adjustment
          </Button>
        </>
      }
    >
      <form id="adjust-stock" noValidate onSubmit={(e) => void submit(e)}>
        <div className="flex flex-col gap-4">
          {failure ? (
            <p role="alert" className="text-danger">
              {failure}
            </p>
          ) : null}
          <RadioGroup
            legend="What happened"
            name="mode"
            value={mode}
            onValueChange={(value) => {
              setMode(value as Mode);
              setReason(DEFAULT_REASON[value as Mode]);
              setError(undefined);
            }}
            options={[
              { value: 'add', label: 'Add stock' },
              { value: 'remove', label: 'Remove stock' },
              { value: 'set', label: 'Set the counted total' },
            ]}
          />
          <Input
            label={mode === 'set' ? 'Counted total' : 'How many'}
            inputMode="numeric"
            data-autofocus
            required
            value={amount}
            error={error}
            helper={after !== null && after >= 0 ? `Stock will be ${after}.` : undefined}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Select
            label="Reason"
            value={reason}
            options={MANUAL.map((value) => ({ value, label: REASONS[value] }))}
            onChange={(e) => setReason(e.target.value as (typeof MANUAL)[number])}
          />
          <Textarea
            label="Note (optional)"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </form>
    </Dialog>
  );
}

const when = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function who(movement: StockMovement, myUserId: string | undefined): string {
  if (!movement.actorUserId) return 'Automatic';
  return movement.actorUserId === myUserId ? 'You' : 'A team member';
}

/** The stock history of one variant, newest first. */
export function HistorySheet({
  item,
  myUserId,
  onClose,
}: {
  item: StockItem;
  myUserId: string | undefined;
  onClose: () => void;
}) {
  const api = useStockApi();
  const first = useResource(() => api.movements(item.variantId), item.variantId);
  const [more, setMore] = useState<{ rows: StockMovement[]; cursor: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const page = first.state.status === 'ready' ? first.state.data : null;
  const rows = page ? [...page.data, ...(more?.rows ?? [])] : [];
  const cursor = more ? more.cursor : (page?.page.nextCursor ?? null);

  async function loadOlder(from: string) {
    setLoading(true);
    setFailure(null);
    const result = await api.movements(item.variantId, from);
    setLoading(false);
    if (!result.ok) return setFailure(result.message);
    setMore({
      rows: [...(more?.rows ?? []), ...result.data.data],
      cursor: result.data.page.nextCursor,
    });
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()} title={`History: ${itemName(item)}`}>
      <div className="flex flex-col gap-3 pb-5">
        {first.state.status === 'loading' ? <p role="status">Loading history…</p> : null}
        {first.state.status === 'error' ? (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p>{first.state.error.message}</p>
            <Button onClick={first.retry}>Try again</Button>
          </div>
        ) : null}
        {page && rows.length === 0 ? (
          <p className="text-text-secondary">No changes yet for this item.</p>
        ) : null}
        {rows.length > 0 ? (
          <ul className="flex flex-col divide-y divide-border">
            {rows.map((m) => (
              <li key={m.id} className="flex items-start gap-3 py-2">
                <span className="w-14 shrink-0 text-right font-semibold tabular">
                  {m.delta > 0 ? `+${m.delta}` : `−${-m.delta}`}
                </span>
                <div className="min-w-0 flex-1">
                  <p>{REASONS[m.reason]}</p>
                  {m.note ? <p className="text-sm text-text-secondary">{m.note}</p> : null}
                  <p className="text-sm text-text-muted">
                    {when.format(new Date(m.createdAt))} · {who(m, myUserId)}
                  </p>
                </div>
                <span className="shrink-0 text-sm text-text-secondary">{m.balanceAfter} left</span>
              </li>
            ))}
          </ul>
        ) : null}
        {failure ? (
          <p role="alert" className="text-danger">
            {failure}
          </p>
        ) : null}
        {cursor ? (
          <Button loading={loading} onClick={() => void loadOlder(cursor)}>
            Show older changes
          </Button>
        ) : null}
      </div>
    </Sheet>
  );
}
