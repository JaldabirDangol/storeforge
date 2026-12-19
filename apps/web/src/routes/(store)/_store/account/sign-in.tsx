import { createFileRoute } from '@tanstack/react-router';
import { SignInPage } from '../../../../features/account/sign-in-page';

interface SignInSearch {
  redirect?: string;
  email?: string;
}

export const Route = createFileRoute('/(store)/_store/account/sign-in')({
  validateSearch: (search: Record<string, unknown>): SignInSearch => ({
    ...(typeof search.redirect === 'string' ? { redirect: search.redirect } : {}),
    ...(typeof search.email === 'string' ? { email: search.email.slice(0, 254) } : {}),
  }),
  head: () => ({
    meta: [{ title: 'Sign in' }, { name: 'robots', content: 'noindex' }],
  }),
  component: SignIn,
});

function SignIn() {
  const { redirect, email } = Route.useSearch();
  return <SignInPage redirect={redirect} email={email} />;
}
