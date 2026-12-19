import { Banner, Button, Input } from '@storeforge/ui';
import { useState } from 'react';
import { signUp } from '../../server/staff-auth';
import { FailureBanner } from './failure-banner';
import { MIN_PASSWORD_LENGTH, validateEmail, validateNewPassword } from './messages';
import { useAuthForm, type FieldErrors } from './use-auth-form';

type Field = 'name' | 'email' | 'password';

/**
 * Create a staff account (used from an invitation). The API requires email
 * verification before the first sign-in; the emailed link returns to `returnTo`.
 */
export function SignUpForm({ returnTo, invitationId }: { returnTo: string; invitationId: string }) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useAuthForm<Field, null>({
    validate: ({ name, email, password }) => {
      const errors: FieldErrors<Field> = {};
      if (!name.trim()) errors.name = 'Enter your name.';
      const emailError = validateEmail(email);
      if (emailError) errors.email = emailError;
      const passwordError = validateNewPassword(password);
      if (passwordError) errors.password = passwordError;
      return errors;
    },
    submit: ({ name, email, password }) =>
      signUp({
        data: { name: name.trim(), email: email.trim(), password, returnTo, invitationId },
      }),
    onSuccess: (_data, { email }) => setSentTo(email.trim()),
  });

  if (sentTo) {
    return (
      <Banner tone="success" live title="Check your inbox">
        We sent a link to {sentTo}. Open it to verify your email; it brings you back here to accept
        the invitation.
      </Banner>
    );
  }

  return (
    <form noValidate onSubmit={form.onSubmit} className="flex flex-col gap-4">
      <FailureBanner failure={form.failure} />
      <Input label="Your name" name="name" autoComplete="name" error={form.errors.name} />
      <Input
        label="Email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        helper="Use the address the invitation was sent to."
        error={form.errors.email}
      />
      <Input
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        helper={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        error={form.errors.password}
      />
      <Button type="submit" variant="primary" loading={form.pending} className="w-full">
        Create account
      </Button>
    </form>
  );
}
