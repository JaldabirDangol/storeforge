import { Banner, Button, PageHeader, Select, Skeleton, useToast } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useResource } from '../catalog/use-resource';
import { browserPaymentsApi, type Attempt, type PaymentsApi } from './api';
import { AttemptLine } from './attempt-line';

/** Every online payment attempt, newest first, with those that need a person one filter away. */
export function PaymentsPage({ api: injected }: { api?: PaymentsApi }) {
  const api = useMemo(() => injected ?? browserPaymentsApi(), [injected]);
  const toast = useToast();
  const [status, setStatus] = useState<Attempt['status'] | ''>('');
  const [trail, setTrail] = useState<(string | undefined)[]>([undefined]);
  const [busy, setBusy] = useState(false);
  const cursor = trail.at(-1);
  const { state, reload, retry } = useResource(
    () => api.list({ ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) }),
    `${status}|${cursor ?? ''}`,
  );

  async function run(action: () => ReturnType<PaymentsApi['check']>) {
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      toast.show({ tone: 'error', title: 'That did not work', description: result.message });
    }
    await reload();
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader title="Payments" description="Online payments through Khalti and eSewa." />
      <Select
        label="Show"
        value={status}
        onChange={(e) => {
          setStatus(e.target.value as Attempt['status'] | '');
          setTrail([undefined]);
        }}
        options={[
          { value: '', label: 'All' },
          { value: 'review', label: 'Needs a look' },
          { value: 'open', label: 'Waiting' },
          { value: 'completed', label: 'Paid' },
          { value: 'closed', label: 'Not paid' },
          { value: 'resolved', label: 'Resolved' },
        ]}
      />
      {state.status === 'loading' ? (
        <Skeleton className="h-40 w-full" />
      ) : state.status === 'error' ? (
        <Banner tone="danger" title="We could not load the payments">
          {state.error.message} <Button onClick={retry}>Try again</Button>
        </Banner>
      ) : state.data.data.length === 0 ? (
        <p>No payments here.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {state.data.data.map((a) => (
            <li key={a.id} className="flex flex-col gap-1 py-2">
              <Link to="/admin/orders/$orderId" params={{ orderId: a.orderId }}>
                Order #{a.orderNumber}
              </Link>
              <AttemptLine
                attempt={a}
                busy={busy}
                onCheck={() => void run(() => api.check(a.id))}
                onResolve={(note) => void run(() => api.resolve(a.id, note))}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        {trail.length > 1 ? (
          <Button onClick={() => setTrail((t) => t.slice(0, -1))}>Previous</Button>
        ) : null}
        {state.status === 'ready' && state.data.page.nextCursor ? (
          <Button onClick={() => setTrail((t) => [...t, state.data.page.nextCursor ?? undefined])}>
            Next
          </Button>
        ) : null}
      </div>
    </div>
  );
}
