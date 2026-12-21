/**
 * TanStack Query defaults for a phone on patchy mobile data:
 * - 4xx answers are final (except 408 and 429): retrying a validation error or a 404 only wastes
 *   data. Network errors and 5xx are retried twice with backoff; 429 waits for `Retry-After`.
 * - Mutations never retry by themselves: checkout and pay carry an Idempotency-Key and are
 *   retried by the screen with the same key, on the shopper's tap.
 * - Data is fresh for 30 s, and refetched when the app comes back to the foreground or online.
 */
import { QueryClient, focusManager, onlineManager } from '@tanstack/react-query';
import NetInfo from '@react-native-community/netinfo';
import { AppState, type AppStateStatus } from 'react-native';
import { isApiError } from '../api/errors';

const MAX_RETRIES = 2;

export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES) return false;
  if (isApiError(error) && error.isClientError) {
    return error.status === 408 || error.status === 429;
  }
  return true;
}

export function retryDelay(attempt: number, error: unknown): number {
  if (isApiError(error) && error.retryAfter !== null) {
    return Math.min(error.retryAfter * 1000, 30_000);
  }
  return Math.min(1000 * 2 ** attempt, 8_000);
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 10 * 60_000,
        retry: shouldRetry,
        retryDelay,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

let wired = false;

/** Connects TanStack Query to NetInfo (online) and AppState (focus). Call once at start. */
export function wireQueryEnvironment(): () => void {
  if (wired) return () => undefined;
  wired = true;
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false && state.isInternetReachable !== false);
    }),
  );
  const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
    focusManager.setFocused(status === 'active');
  });
  return () => {
    subscription.remove();
    wired = false;
  };
}
