import { Badge, Button, Input, Money } from '@storeforge/ui';
import { shortDate } from '../catalog/status';
import type { Attempt } from './api';

const STATUS = {
  open: ['neutral', 'Waiting'],
  completed: ['success', 'Paid'],
  closed: ['neutral', 'Not paid'],
  review: ['warning', 'Needs a look'],
  resolved: ['neutral', 'Resolved'],
} as const;

export const PROVIDER = { khalti: 'Khalti', esewa: 'eSewa' } as const;

/** One try at paying, and the button that asks the provider about it now. */
export function AttemptLine({
  attempt: a,
  onCheck,
  onResolve,
  busy,
}: {
  attempt: Attempt;
  onCheck?: (() => void) | undefined;
  /** Shown for an attempt that needs a person; takes what was done about it. */
  onResolve?: ((note: string) => void) | undefined;
  busy: boolean;
}) {
  const [tone, label] = STATUS[a.status];
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Badge tone={tone}>{label}</Badge>
      <span>
        {PROVIDER[a.provider]}
        {a.mode === 'test' ? ' (test)' : ''} <Money value={a.amount} />, {shortDate(a.createdAt)}
      </span>
      {a.transactionId ? <span>Transaction {a.transactionId}</span> : null}
      {a.providerStatus ? (
        <span className="text-text-muted">Provider says {a.providerStatus}</span>
      ) : null}
      {a.note ? <span>{a.note}</span> : null}
      {onCheck && a.status !== 'completed' && a.status !== 'resolved' ? (
        <Button variant="quiet" disabled={busy} onClick={onCheck}>
          Check now
        </Button>
      ) : null}
      {onResolve && a.status === 'review' ? (
        <form
          className="flex w-full flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const note = String(new FormData(event.currentTarget).get('note') ?? '').trim();
            if (note) onResolve(note);
          }}
        >
          <Input name="note" label="What did you check and do?" required maxLength={300} />
          <Button type="submit" disabled={busy}>
            Mark as resolved
          </Button>
        </form>
      ) : null}
    </span>
  );
}
