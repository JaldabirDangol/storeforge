import { useNetInfo } from '@react-native-community/netinfo';

/**
 * True when the device has no connection, or has one that cannot reach the internet. Unknown
 * (still checking) counts as online, so screens do not flash an offline banner at start.
 */
export function useIsOffline(): boolean {
  const { isConnected, isInternetReachable } = useNetInfo();
  return isConnected === false || isInternetReachable === false;
}
