import { Badge, Button, Money } from '@storeforge/ui';
import { shortDate } from '../catalog/status';
import type { Attempt } from './api';

const STATUS = {
  open: ['neutral', 'Waiting'],
  completed: ['success', 'Paid'],
  closed: ['neutral', 'Not paid'],
  review: ['warning', 'Needs a look'],
} as const;

export const PROVIDER = { khalti: 'Khalti', esewa: 'eSewa' } as const;

/** One try at paying, and the button that asks the provider about it now. */
export function AttemptLine({
  attempt: a,
  onCheck,
  busy,
}: {
  attempt: Attempt;
  onCheck?: (() => void) | undefined;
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
      {onCheck && a.status !== 'completed' ? (
        <Button variant="quiet" disabled={busy} onClick={onCheck}>
          Check now
        </Button>
      ) : null}
    </span>
  );
}
