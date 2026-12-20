import type { ActivityState } from '@storeforge/contracts';
import { Switch } from '@storeforge/ui';
import { useEffect, useState } from 'react';
import { fetchActivityState, setPersonalised } from './activity';

/** The shopper's say over personal suggestions, for guests and customers alike. */
export function SuggestionsChoice({ onChanged }: { onChanged?: () => void }) {
  const [state, setState] = useState<ActivityState | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stale = false;
    void fetchActivityState().then((s) => !stale && setState(s));
    return () => {
      stale = true;
    };
  }, []);

  if (!state) return null;

  async function choose(personalised: boolean) {
    setSaving(true);
    const ok = await setPersonalised(personalised);
    setSaving(false);
    setFailed(!ok);
    if (!ok) return;
    setState({ personalised, offBecause: personalised ? null : 'shopper', hasHistory: false });
    onChanged?.();
  }

  return (
    <div className="max-w-xl">
      <Switch
        label="Suggestions from what I look at"
        description={
          state.offBecause === 'browser'
            ? 'Your browser asks shops not to track you, so nothing you do here is kept.'
            : 'This shop keeps the products you view, search for, save and buy to suggest others. Turning it off also deletes what was kept.'
        }
        checked={state.personalised}
        disabled={state.offBecause === 'browser'}
        saving={saving}
        onCheckedChange={(on) => void choose(on)}
      />
      <p role="alert" className="mt-1 text-sm text-danger empty:hidden">
        {failed ? 'Could not save your choice. Try again.' : ''}
      </p>
    </div>
  );
}
