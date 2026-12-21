import { Button, Input } from '@storeforge/ui';
import { useState } from 'react';
import {
  disableTwoFactor,
  enableTwoFactor,
  newRecoveryCodes,
  verifyTwoFactorCode,
} from '../../server/staff-auth';
import type { AuthFailure } from '../../server/auth-response';
import { FailureBanner } from '../auth/failure-banner';
import { forgetStaffSession } from '../auth/session';
import { useAuthForm } from '../auth/use-auth-form';
import { QrCode } from './qr-code';

type Step =
  | { name: 'off' }
  | { name: 'confirm'; totpURI: string; recoveryCodes: string[] }
  | { name: 'codes'; recoveryCodes: string[] }
  | { name: 'on' };

/** A wrong password on this page is not "email and password do not match". */
function failureTitle(failure: AuthFailure | null): string | undefined {
  return failure?.code === 'INVALID_PASSWORD' ? 'That password is not right.' : undefined;
}

/** Turning two-factor sign-in on and off, and replacing recovery codes, for one's own account. */
export function TwoFactorSection({ enabled }: { enabled: boolean }) {
  const [step, setStep] = useState<Step>(enabled ? { name: 'on' } : { name: 'off' });

  if (step.name === 'off') {
    return (
      <PasswordForm
        intro="Two-factor sign-in is off. With it on, signing in needs your password and a code from an authenticator app on your phone."
        submitLabel="Set up two-factor sign-in"
        action={(password) => enableTwoFactor({ data: { password } })}
        onDone={(data) => setStep({ name: 'confirm', ...data })}
      />
    );
  }
  if (step.name === 'confirm') {
    return (
      <ConfirmStep
        totpURI={step.totpURI}
        onDone={() => {
          forgetStaffSession();
          setStep({ name: 'codes', recoveryCodes: step.recoveryCodes });
        }}
      />
    );
  }
  if (step.name === 'codes') {
    return <RecoveryCodes codes={step.recoveryCodes} onDone={() => setStep({ name: 'on' })} />;
  }
  return (
    <div className="flex flex-col gap-8">
      <p>Two-factor sign-in is on.</p>
      <PasswordForm
        intro="New recovery codes replace the old ones, which stop working."
        submitLabel="Get new recovery codes"
        action={(password) => newRecoveryCodes({ data: { password } })}
        onDone={(data) => setStep({ name: 'codes', recoveryCodes: data.recoveryCodes })}
      />
      <PasswordForm
        intro="Turning it off leaves your password as the only check."
        submitLabel="Turn off two-factor sign-in"
        variant="destructive"
        action={(password) => disableTwoFactor({ data: { password } })}
        onDone={() => {
          forgetStaffSession();
          setStep({ name: 'off' });
        }}
      />
    </div>
  );
}

function PasswordForm<T>({
  intro,
  submitLabel,
  variant = 'primary',
  action,
  onDone,
}: {
  intro: string;
  submitLabel: string;
  variant?: 'primary' | 'destructive';
  action: (password: string) => Promise<{ ok: true; data: T } | AuthFailure>;
  onDone: (data: T) => void;
}) {
  const form = useAuthForm<'password', T>({
    validate: ({ password }) => (password ? {} : { password: 'Enter your password.' }),
    submit: ({ password }) => action(password),
    onSuccess: (data) => onDone(data),
  });
  return (
    <form noValidate onSubmit={form.onSubmit} className="flex flex-col items-start gap-3">
      <p className="text-text-secondary">{intro}</p>
      <FailureBanner failure={form.failure} title={failureTitle(form.failure)} />
      <Input
        label="Your password"
        name="password"
        type="password"
        autoComplete="current-password"
        error={form.errors.password}
      />
      <Button type="submit" variant={variant} loading={form.pending}>
        {submitLabel}
      </Button>
    </form>
  );
}

function ConfirmStep({ totpURI, onDone }: { totpURI: string; onDone: () => void }) {
  const form = useAuthForm<'code', null>({
    validate: ({ code }) => (code.trim() ? {} : { code: 'Enter the 6-digit code.' }),
    submit: ({ code }) => verifyTwoFactorCode({ data: { code: code.replace(/\s/g, '') } }),
    onSuccess: () => onDone(),
  });
  const secret = new URL(totpURI).searchParams.get('secret') ?? '';
  return (
    <div className="flex flex-col items-start gap-4">
      <p>Scan this code with your authenticator app, then enter the code the app shows.</p>
      <QrCode value={totpURI} label="QR code for your authenticator app" />
      <p className="text-sm text-text-secondary">
        Cannot scan it? Enter this key in the app:{' '}
        <code className="font-mono break-all text-text-primary">{secret}</code>
      </p>
      <form noValidate onSubmit={form.onSubmit} className="flex flex-col items-start gap-3">
        <FailureBanner failure={form.failure} />
        <Input
          label="Code from your authenticator app"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          error={form.errors.code}
        />
        <Button type="submit" variant="primary" loading={form.pending}>
          Turn on
        </Button>
      </form>
    </div>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <p>
        Keep these recovery codes somewhere safe. Each one signs you in once if you do not have your
        phone. They are not shown again.
      </p>
      <ul className="grid grid-cols-2 gap-x-8 gap-y-1 font-mono">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button variant="primary" onClick={onDone}>
        I have saved them
      </Button>
    </div>
  );
}
