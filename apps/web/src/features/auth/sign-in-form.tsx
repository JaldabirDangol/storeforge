import { Button, Input } from '@storeforge/ui';
import { Link, useRouter } from '@tanstack/react-router';
import { signIn } from '../../server/staff-auth';
import { FailureBanner } from './failure-banner';
import { validateEmail } from './messages';
import { forgetStaffSession } from './session';
import { useAuthForm, type FieldErrors } from './use-auth-form';

export interface SignInFormProps {
  /** Dashboard path to open after signing in. */
  redirectTo: string;
  defaultEmail?: string;
}

export function SignInForm({ redirectTo, defaultEmail }: SignInFormProps) {
  const router = useRouter();
  const form = useAuthForm<'email' | 'password', { twoFactor: boolean }>({
    validate: ({ email, password }) => {
      const errors: FieldErrors<'email' | 'password'> = {};
      const emailError = validateEmail(email);
      if (emailError) errors.email = emailError;
      if (!password) errors.password = 'Enter your password.';
      return errors;
    },
    submit: (values) => signIn({ data: { email: values.email.trim(), password: values.password } }),
    onSuccess: async (data) => {
      if (data?.twoFactor) {
        await router.navigate({ to: '/admin/two-factor', search: { redirect: redirectTo } });
        return;
      }
      forgetStaffSession();
      await router.navigate({ href: redirectTo });
      await router.invalidate();
    },
  });

  return (
    <form noValidate onSubmit={form.onSubmit} className="flex flex-col gap-4">
      <FailureBanner failure={form.failure} />
      <Input
        label="Email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="username"
        defaultValue={defaultEmail}
        error={form.errors.email}
      />
      <div className="flex flex-col gap-1.5">
        <Input
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          error={form.errors.password}
        />
        <Link to="/admin/forgot-password" className="self-start text-sm font-medium">
          Forgot password?
        </Link>
      </div>
      <Button type="submit" variant="primary" loading={form.pending} className="w-full">
        Sign in
      </Button>
    </form>
  );
}
