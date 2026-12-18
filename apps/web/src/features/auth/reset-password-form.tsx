import { Banner, Button, Input } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { resetPassword } from '../../server/staff-auth';
import { FailureBanner } from './failure-banner';
import { MIN_PASSWORD_LENGTH, validateNewPassword } from './messages';
import { useAuthForm } from './use-auth-form';

function ExpiredLink() {
  return (
    <div className="flex flex-col gap-4">
      <Banner tone="warning" title="This link has expired">
        Reset links work once, for one hour. Ask for a new one.
      </Banner>
      <Link to="/admin/forgot-password" className="font-medium">
        Send a new link
      </Link>
    </div>
  );
}

/** New password form for the emailed link; `token` is missing when the link was bad. */
export function ResetPasswordForm({ token }: { token: string | null }) {
  const [done, setDone] = useState(false);
  const form = useAuthForm<'password' | 'confirm', null>({
    validate: ({ password, confirm }) => {
      const error = validateNewPassword(password);
      if (error) return { password: error };
      return password === confirm ? {} : { confirm: 'The two passwords are not the same.' };
    },
    submit: ({ password }) =>
      resetPassword({ data: { token: token ?? '', newPassword: password } }),
    onSuccess: () => setDone(true),
  });

  if (!token || form.failure?.code === 'INVALID_TOKEN') return <ExpiredLink />;
  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <Banner tone="success" live title="Password changed">
          You were signed out everywhere else. Sign in with your new password.
        </Banner>
        <Link to="/admin/sign-in" className="font-medium">
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={form.onSubmit} className="flex flex-col gap-4">
      <FailureBanner failure={form.failure} />
      <Input
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        helper={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        error={form.errors.password}
      />
      <Input
        label="Repeat new password"
        name="confirm"
        type="password"
        autoComplete="new-password"
        error={form.errors.confirm}
      />
      <Button type="submit" variant="primary" loading={form.pending} className="w-full">
        Change password
      </Button>
    </form>
  );
}
