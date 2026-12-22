/**
 * Every provider the app needs, in order. app/_layout.tsx renders it once; tests render it (or a
 * part of it) around a screen.
 */
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  type Metrics,
} from 'react-native-safe-area-context';
import { useStorefront } from '../data/storefront';
import { ToastProvider, useToast } from '../ui/components/Toast';
import { ThemeProvider, useTheme } from '../ui/theme/theme';
import { OfflineSeed } from './offline-seed';
import { createQueryClient, wireQueryEnvironment } from './query-client';
import { SessionProvider, useSession } from './session';

function StoreTheme({ children }: { children: ReactNode }) {
  const storefront = useStorefront();
  return <ThemeProvider storeTheme={storefront.data?.theme ?? null}>{children}</ThemeProvider>;
}

function ThemedStatusBar() {
  const { scheme } = useTheme();
  return <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />;
}

/** Tells the shopper once when the server ended their session. */
function SessionExpiredNotice() {
  const { expired } = useSession();
  const toast = useToast();
  useEffect(() => {
    if (expired) toast.show({ message: 'You were signed out. Sign in again to see your account.' });
  }, [expired, toast]);
  return null;
}

export interface AppProvidersProps {
  children: ReactNode;
  /** Tests pass their own client. */
  queryClient?: QueryClient;
  /** Safe-area metrics before the first native measurement; tests pass fixed ones. */
  initialMetrics?: Metrics | null;
}

export function AppProviders({
  children,
  queryClient,
  initialMetrics = initialWindowMetrics,
}: AppProvidersProps) {
  const [client] = useState(() => queryClient ?? createQueryClient());
  useEffect(() => wireQueryEnvironment(), []);
  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider initialMetrics={initialMetrics}>
        <QueryClientProvider client={client}>
          <SessionProvider>
            <OfflineSeed />
            <StoreTheme>
              <ThemedStatusBar />
              <ToastProvider>
                <SessionExpiredNotice />
                {children}
              </ToastProvider>
            </StoreTheme>
          </SessionProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
