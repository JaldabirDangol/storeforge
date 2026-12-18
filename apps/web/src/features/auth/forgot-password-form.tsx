import { Banner, Button, Input } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { requestPasswordReset } from '../../server/staff-auth';
import { FailureBanner } from './failure-banner';
import { validateEmail } from './messages';
import { useAuthForm } from './use-auth-form';

/** Always the same answer whether or not the email has an account. */
export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useAuthForm<'email', null>({
    validate: ({ email }) => {
      const error = validateEmail(email);
      return error ? { email: error } : {};
    },
    submit: ({ email }) => requestPasswordReset({ data: { email: email.trim() } }),
    onSuccess: (_data, { email }) => setSentTo(email.trim()),
  });

  if (sentTo) {
    return (
      <div className="flex flex-col gap-4">
        <Banner tone="success" live title="Check your inbox">
          If an account exists for {sentTo}, we sent a link to choose a new password. The link works
          for one hour.
        </Banner>
        <Link to="/admin/sign-in" className="font-medium">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={form.onSubmit} className="flex flex-col gap-4">
      <FailureBanner failure={form.failure} />
      <Input
        label="Email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="username"
        error={form.errors.email}
      />
      <Button type="submit" variant="primary" loading={form.pending} className="w-full">
        Send reset link
      </Button>
      <Link to="/admin/sign-in" className="self-start text-sm font-medium">
        Back to sign in
      </Link>
    </form>
  );
}
