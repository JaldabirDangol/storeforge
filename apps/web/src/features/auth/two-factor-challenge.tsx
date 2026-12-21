import { Button, Input } from '@storeforge/ui';
import { Link, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { verifyRecoveryCode, verifyTwoFactorCode } from '../../server/staff-auth';
import { FailureBanner } from './failure-banner';
import { forgetStaffSession } from './session';
import { useAuthForm } from './use-auth-form';

/** The second step of signing in: a code from the authenticator app, or a recovery code. */
export function TwoFactorChallenge({ redirectTo }: { redirectTo: string }) {
  const [recovery, setRecovery] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      {/* Keyed: switching the kind of code starts with an empty form and no old error. */}
      <CodeForm key={String(recovery)} recovery={recovery} redirectTo={redirectTo} />
      <button
        type="button"
        className="self-start text-sm font-medium underline"
        onClick={() => setRecovery(!recovery)}
      >
        {recovery ? 'Use your authenticator app' : 'Use a recovery code'}
      </button>
      <Link to="/admin/sign-in" className="self-start text-sm font-medium">
        Back to sign in
      </Link>
    </div>
  );
}

function CodeForm({ recovery, redirectTo }: { recovery: boolean; redirectTo: string }) {
  const router = useRouter();
  const form = useAuthForm<'code', null>({
    validate: ({ code }) =>
      code.trim() ? {} : { code: recovery ? 'Enter a recovery code.' : 'Enter the 6-digit code.' },
    submit: ({ code }) =>
      recovery
        ? verifyRecoveryCode({ data: { code: code.trim() } })
        : verifyTwoFactorCode({ data: { code: code.replace(/\s/g, '') } }),
    onSuccess: async () => {
      forgetStaffSession();
      await router.navigate({ href: redirectTo });
      await router.invalidate();
    },
  });

  return (
    <form noValidate onSubmit={form.onSubmit} className="flex flex-col gap-4">
      <FailureBanner failure={form.failure} />
      <Input
        label={recovery ? 'Recovery code' : 'Code from your authenticator app'}
        name="code"
        inputMode={recovery ? 'text' : 'numeric'}
        autoComplete={recovery ? 'off' : 'one-time-code'}
        autoCapitalize="none"
        spellCheck={false}
        error={form.errors.code}
      />
      <Button type="submit" variant="primary" loading={form.pending} className="w-full">
        Continue
      </Button>
    </form>
  );
}
