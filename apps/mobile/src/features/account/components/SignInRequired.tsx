import { router } from 'expo-router';
import { EmptyState } from '@/ui';

/** For an account screen opened while signed out: one way forward, back here after sign-in. */
export function SignInRequired({
  title,
  message,
  next,
}: {
  title: string;
  message: string;
  /** The route to return to after signing in. */
  next: string;
}) {
  return (
    <EmptyState
      icon="person-circle-outline"
      title={title}
      message={message}
      action={{
        label: 'Sign in',
        onPress: () => router.push({ pathname: '/sign-in', params: { next } }),
      }}
    />
  );
}
