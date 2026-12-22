/**
 * Guest orders saved on this phone by the checkout (`@/features/checkout/guest-orders`), each with
 * the order's access token. They are how a guest finds an order again in the app; the token goes
 * to the API as `X-Order-Token` and is never shown.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { guestOrders, type GuestOrder } from '@/features/checkout/guest-orders';

export type DeviceOrder = GuestOrder;

export const deviceOrdersKey = ['device-orders'] as const;

/** Newest first, as the checkout keeps them; follows additions and removals. */
export function useDeviceOrders() {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      guestOrders.subscribe(() => {
        void queryClient.invalidateQueries({ queryKey: deviceOrdersKey });
      }),
    [queryClient],
  );
  return useQuery<DeviceOrder[]>({
    queryKey: deviceOrdersKey,
    queryFn: () => guestOrders.list(),
    staleTime: 0,
    // Reads the device only: there is nothing to retry.
    retry: false,
  });
}

/** The saved access token for one order, or null. */
export async function deviceOrderToken(orderId: string): Promise<string | null> {
  try {
    return (await guestOrders.get(orderId))?.accessToken ?? null;
  } catch {
    return null;
  }
}
