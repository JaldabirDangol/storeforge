import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useEffect } from 'react';

/**
 * A business can require two-factor of all its staff. Whoever has none yet is taken to the page
 * that sets it up: the API refuses every other call (403 TWO_FACTOR_REQUIRED) until it is on.
 * Checked only for accounts without two-factor, so it costs everybody else nothing.
 */
export function RequiredTwoFactorGate({ enabled }: { enabled: boolean }) {
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const onSetupPage = path.startsWith('/admin/security');
  useEffect(() => {
    if (enabled || onSetupPage) return;
    let live = true;
    void fetch('/api/v1/admin/me', { credentials: 'same-origin' })
      .then((r) => (r.ok ? (r.json() as Promise<{ twoFactor?: { required?: boolean } }>) : null))
      .then((me) => {
        if (live && me?.twoFactor?.required) {
          void navigate({ to: '/admin/security', search: { required: true } });
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled, onSetupPage, navigate, path]);
  return null;
}
