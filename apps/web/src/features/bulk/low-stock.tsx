import { Button, Checkbox, EmptyState, Input, useToast } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { useResource } from '../catalog/use-resource';
import { useBulkApi, type BulkApi, type StockAlertSettings } from './api';

/** The overview's list of what is running out. */
export function LowStock({ api: injected }: { api?: BulkApi }) {
  const api = useBulkApi(injected);
  const { state, retry } = useResource(() => api.lowStock(), 'low-stock');

  if (state.status === 'loading') return <p>Checking stock…</p>;
  if (state.status === 'error') {
    return (
      <div className="flex flex-col items-start gap-2">
        <ErrorMessage error={state.error} what="your stock levels" />
        <Button onClick={retry}>Try again</Button>
      </div>
    );
  }
  const { data, total, threshold } = state.data;
  if (total === 0) {
    return (
      <EmptyState title="Nothing is low on stock">
        Published items with {threshold} or fewer in stock will be listed here.
      </EmptyState>
    );
  }
  return (
    <section aria-labelledby="low-stock" className="rounded-md border border-border bg-surface p-4">
      <h2 id="low-stock" className="font-semibold">
        Low stock ({total})
      </h2>
      <ul className="divide-y divide-border">
        {data.map((item) => (
          <li key={item.variantId} className="flex justify-between gap-4 py-2">
            <Link to="/admin/stock" search={{ productId: item.productId }}>
              {item.productTitle}
              {item.variantLabel ? ` (${item.variantLabel})` : ''}
            </Link>
            <span className={item.available === 0 ? 'text-danger' : 'text-warning'}>
              {item.available === 0 ? 'Out of stock' : `${item.available} left`}
            </span>
          </li>
        ))}
      </ul>
      {total > data.length ? (
        <p className="pt-2 text-sm text-text-secondary">
          And {total - data.length} more. See <Link to="/admin/stock">Stock</Link>.
        </p>
      ) : null}
    </section>
  );
}

/** When stock counts as low. Shown to those who may change the store's settings. */
export function StockAlertForm({ api: injected }: { api?: BulkApi }) {
  const api = useBulkApi(injected);
  const me = useResource(() => api.me(), 'me');
  const settings = useResource(() => api.alertSettings(), 'alert-settings');
  if (me.state.status !== 'ready' || settings.state.status !== 'ready') return null;
  if (!me.state.data.permissions.includes('settings:manage')) return null;
  return <Form api={api} initial={settings.state.data} />;
}

function Form({ api, initial }: { api: BulkApi; initial: StockAlertSettings }) {
  const toast = useToast();
  const [threshold, setThreshold] = useState(String(initial.threshold));
  const [emailEnabled, setEmailEnabled] = useState(initial.emailEnabled);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await api.saveAlertSettings({ threshold: Number(threshold), emailEnabled });
    setBusy(false);
    toast.show(
      r.ok
        ? { tone: 'success', title: 'Low stock alert saved' }
        : { tone: 'error', title: 'Could not save', description: r.message },
    );
  }

  return (
    <form onSubmit={save} className="mt-6 flex flex-wrap items-end gap-3">
      <Input
        label="Low stock at or below"
        type="number"
        min={0}
        max={100000}
        required
        value={threshold}
        onChange={(e) => setThreshold(e.target.value)}
      />
      <Checkbox
        label="Email the store's contact address, once per item"
        checked={emailEnabled}
        onChange={(e) => setEmailEnabled(e.target.checked)}
      />
      <Button type="submit" disabled={busy}>
        Save alert
      </Button>
    </form>
  );
}
