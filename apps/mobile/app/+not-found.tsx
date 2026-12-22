import { router, Stack } from 'expo-router';
import { EmptyState, Header, Screen } from '@/ui';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen header={<Header title="Not found" back />}>
        <EmptyState
          icon="help-circle-outline"
          title="This page is not in the app"
          message="The link may be old, or the page only exists on the website."
          action={{ label: 'Go to the shop', onPress: () => router.replace('/') }}
        />
      </Screen>
    </>
  );
}
