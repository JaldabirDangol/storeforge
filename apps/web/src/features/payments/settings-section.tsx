import { Banner, Checkbox } from '@storeforge/ui';
import { useMemo, useState } from 'react';
import { useResource } from '../catalog/use-resource';
import { browserPaymentsApi, type OnlineMethod, type PaymentsApi } from './api';

const NAMES = { khalti: 'Khalti', esewa: 'eSewa', fonepay: 'Fonepay' } as const;

/** Which online providers checkout offers. Their keys are set on the server, never here. */
export function PaymentProvidersSection({ api: injected }: { api?: PaymentsApi }) {
  const api = useMemo(() => injected ?? browserPaymentsApi(), [injected]);
  const { state, replace } = useResource(() => api.settings(), 'payment-providers');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (state.status !== 'ready') {
    return state.status === 'error' ? (
      <Banner tone="danger" title="We could not load the payment providers">
        {state.error.message}
      </Banner>
    ) : null;
  }
  const { providers } = state.data;
  const enabled = providers.filter((p) => p.enabled).map((p) => p.provider as OnlineMethod);

  async function set(provider: OnlineMethod, on: boolean) {
    setBusy(true);
    setError('');
    const next = on ? [...enabled, provider] : enabled.filter((p) => p !== provider);
    const result = await api.saveSettings(next);
    setBusy(false);
    if (result.ok) replace(result.data, null);
    else setError(result.message);
  }

  return (
    <section aria-labelledby="online-payments" className="flex flex-col gap-2">
      <h2 id="online-payments" className="font-semibold">
        Online payments
      </h2>
      {providers.map((p) => (
        <div key={p.provider}>
          <Checkbox
            label={`${NAMES[p.provider]}${p.mode === 'test' ? ' (test mode: no real money)' : ''}`}
            checked={p.enabled}
            disabled={busy || (!p.available && !p.enabled)}
            onChange={(e) => p.provider !== 'fonepay' && void set(p.provider, e.target.checked)}
          />
          {p.note ? <p className="text-sm text-text-muted">{p.note}</p> : null}
        </div>
      ))}
      {error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}
