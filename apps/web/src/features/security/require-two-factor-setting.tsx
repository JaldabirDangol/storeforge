import { Banner, Checkbox } from '@storeforge/ui';
import { useEffect, useState } from 'react';

const URL = '/api/v1/admin/settings/security';

/**
 * The owner's switch for requiring two-factor of every member. Shown to anybody who may read
 * the setting; only an owner with two-factor on can change it, and the API says why if not.
 */
export function RequireTwoFactorSetting() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void fetch(URL, { credentials: 'same-origin' })
      .then((r) => (r.ok ? (r.json() as Promise<{ requireTwoFactor: boolean }>) : null))
      .then((s) => live && s && setOn(s.requireTwoFactor))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (on === null) return null;

  async function change(next: boolean) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(URL, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requireTwoFactor: next }),
      });
      if (res.ok) setOn(next);
      else {
        const body = (await res.json().catch(() => ({}))) as { code?: string };
        setError(
          body.code === 'OWNER_ONLY'
            ? 'Only an owner can change this.'
            : 'Could not save. Try again.',
        );
      }
    } catch {
      setError('No connection. Check your internet and try again.');
    }
    setBusy(false);
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Require two-factor for the whole team</h2>
      <Checkbox
        label="Every staff member must use two-factor sign-in"
        helper="Members without it can open nothing but this page until they set it up. Only an owner who has it on can switch this on. If you lose your phone, the server operator can reset your two-factor."
        checked={on}
        disabled={busy}
        onChange={(e) => void change(e.currentTarget.checked)}
      />
      {error ? <Banner tone="danger" title={error} live /> : null}
    </section>
  );
}
