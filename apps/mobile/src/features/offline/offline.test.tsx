import NetInfo, { useNetInfo } from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { useCart } from '@/data/cart';
import { useWishlist } from '@/data/wishlist';
import { writeCache } from '@/state/offline-cache';
import { tokens } from '@/state/token-store';
import { cart, mockApi, renderApp, resetState, teardown } from '../security/testing';
import { BACK_ONLINE_MESSAGE, OFFLINE_MESSAGE, OfflineBanner } from './OfflineBanner';

const netInfo = useNetInfo as jest.Mock;
const online = { type: 'wifi', isConnected: true, isInternetReachable: true, details: null };
const offline = { type: 'none', isConnected: false, isInternetReachable: false, details: null };

function Probe() {
  const bag = useCart();
  const wishlist = useWishlist();
  return (
    <Text>
      bag {bag.itemCount}|saved {wishlist.count}|{bag.isOffline ? 'offline' : 'online'}
    </Text>
  );
}

beforeEach(async () => {
  await resetState();
  netInfo.mockReturnValue(online);
});

afterEach(async () => {
  await teardown();
  onlineManager.setOnline(true);
});

describe('offline viewing', () => {
  it('shows the saved bag and wishlist without a connection', async () => {
    await tokens.setSession('session-1');
    await writeCache('cart', cart, 1_700_000_000_000);
    await writeCache('wishlist', { slugs: ['blue-kurta', 'red-shawl'] }, 1_700_000_000_000);
    netInfo.mockReturnValue(offline);
    // Every request fails, as it would without a connection.
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as typeof fetch;
    onlineManager.setOnline(false);

    await renderApp(
      <>
        <Probe />
        <OfflineBanner />
      </>,
    );
    await waitFor(() => expect(screen.getByText('bag 3|saved 2|offline')).toBeOnTheScreen());
    expect(screen.getByLabelText(OFFLINE_MESSAGE)).toBeOnTheScreen();
    // Paused while offline: TanStack Query does not even try.
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('follows NetInfo in TanStack Query', async () => {
    mockApi();
    await renderApp(<Probe />);
    const listener = (NetInfo.addEventListener as jest.Mock).mock.calls.at(-1)?.[0] as
      ((state: typeof offline) => void) | undefined;
    expect(listener).toBeDefined();
    await act(async () => listener!(offline));
    expect(onlineManager.isOnline()).toBe(false);
    await act(async () => listener!(online));
    expect(onlineManager.isOnline()).toBe(true);
  });
});

describe('OfflineBanner', () => {
  it('is hidden while online', async () => {
    mockApi();
    await renderApp(<OfflineBanner />);
    expect(screen.queryByLabelText(OFFLINE_MESSAGE)).toBeNull();
    expect(screen.queryByLabelText(BACK_ONLINE_MESSAGE)).toBeNull();
  });

  it('shows and announces itself when NetInfo is offline', async () => {
    mockApi();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    netInfo.mockReturnValue(offline);
    await renderApp(<OfflineBanner />);
    expect(await screen.findByLabelText(OFFLINE_MESSAGE)).toBeOnTheScreen();
    expect(screen.getByText(OFFLINE_MESSAGE)).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith(OFFLINE_MESSAGE);
  });

  it('says "Back online" when the connection returns', async () => {
    mockApi();
    netInfo.mockReturnValue(offline);
    let setOnline: () => void = () => undefined;
    function Toggle() {
      const [isOnline, set] = useState(false);
      setOnline = () => set(true);
      netInfo.mockReturnValue(isOnline ? online : offline);
      return <OfflineBanner />;
    }
    await renderApp(<Toggle />);
    expect(await screen.findByLabelText(OFFLINE_MESSAGE)).toBeOnTheScreen();
    await act(async () => setOnline());
    expect(await screen.findByLabelText(BACK_ONLINE_MESSAGE)).toBeOnTheScreen();
  });
});
