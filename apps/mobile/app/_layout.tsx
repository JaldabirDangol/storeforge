/**
 * Root layout: providers, the splash screen and the root stack. Screens draw their own headers
 * (src/ui Header), so every navigator header is off.
 */
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { OfflineBanner } from '@/features/offline';
import { PushProvider } from '@/features/push';
import { SecurityGate } from '@/features/security';
import { AppProviders } from '@/state/providers';
import { useSession } from '@/state/session';
import { useTheme } from '@/ui';

export { ErrorBoundary } from 'expo-router';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Keeps the splash screen up until the saved session has been read. */
function SplashGate() {
  const { status } = useSession();
  useEffect(() => {
    if (status !== 'loading') SplashScreen.hide();
  }, [status]);
  return null;
}

function RootStack() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: 'default',
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="sign-in" options={{ presentation: 'modal' }} />
      <Stack.Screen
        name="pay/[orderId]"
        options={{ presentation: 'modal', gestureEnabled: false }}
      />
      <Stack.Screen name="addresses/edit" options={{ presentation: 'modal' }} />
      <Stack.Screen name="returns/new" options={{ presentation: 'modal' }} />
      <Stack.Screen
        name="lock"
        options={{ presentation: 'fullScreenModal', gestureEnabled: false, animation: 'fade' }}
      />
      <Stack.Screen name="checkout/confirmation" options={{ gestureEnabled: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AppProviders>
      <SplashGate />
      <SecurityGate>
        <PushProvider>
          <RootStack />
          <OfflineBanner />
        </PushProvider>
      </SecurityGate>
    </AppProviders>
  );
}
