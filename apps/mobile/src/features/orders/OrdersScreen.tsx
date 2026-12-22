/**
 * Order history. Signed in: the account's orders (`GET /store/me/orders`), newest first, loaded a
 * page at a time as the list scrolls. Signed out: the guest orders saved on this phone.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSession, useIsOffline } from '@/state';
import {
  Button,
  EmptyState,
  ErrorState,
  Header,
  LargeTitle,
  Screen,
  Spinner,
  Text,
  useTheme,
} from '@/ui';
import { OfflineBanner } from '../account/components/OfflineBanner';
import { useOrders } from './api';
import { useDeviceOrders } from './device-orders';
import { DeviceOrderCard, OrderCard, OrderListSkeleton } from './OrderCard';

const openOrder = (id: string) => router.push(`/orders/${encodeURIComponent(id)}`);

export function OrdersScreen() {
  const { status, isSignedIn } = useSession();
  const header = <Header title="Orders" back />;
  return (
    <Screen header={header}>
      {status === 'loading' ? (
        <OrderListSkeleton />
      ) : isSignedIn ? (
        <AccountOrders />
      ) : (
        <GuestOrders />
      )}
    </Screen>
  );
}

function AccountOrders() {
  const { spacing, motion } = useTheme();
  const offline = useIsOffline();
  const orders = useOrders();
  const list = useMemo(() => orders.data?.pages.flatMap((page) => page.data) ?? [], [orders.data]);

  const { refetch, isStale } = orders;
  useFocusEffect(
    useCallback(() => {
      if (isStale) void refetch();
    }, [isStale, refetch]),
  );

  if (orders.isPending) return <OrderListSkeleton />;
  if (orders.isError && list.length === 0) {
    return <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />;
  }

  return (
    <FlatList
      data={list}
      keyExtractor={(order) => order.id}
      contentContainerStyle={{
        padding: spacing[4],
        paddingBottom: spacing[10],
        gap: spacing[3],
        flexGrow: 1,
      }}
      ListHeaderComponent={
        <View style={{ marginHorizontal: -spacing[4], marginTop: -spacing[2] }}>
          <LargeTitle title="Your orders" />
          {offline ? <OfflineBanner /> : null}
        </View>
      }
      renderItem={({ item, index }) => (
        <Animated.View
          entering={
            motion.reduced || index > 8
              ? undefined
              : FadeIn.duration(motion.duration.small).delay(index * 30)
          }
        >
          <OrderCard order={item} onPress={() => openOrder(item.id)} />
        </Animated.View>
      )}
      ListEmptyComponent={
        <EmptyState
          icon="receipt-outline"
          title="No orders yet"
          message="When you place an order, you can follow it here."
          action={{ label: 'Start shopping', onPress: () => router.navigate('/') }}
        />
      }
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (orders.hasNextPage && !orders.isFetchingNextPage && !offline) {
          void orders.fetchNextPage();
        }
      }}
      ListFooterComponent={
        orders.isFetchingNextPage ? (
          <View style={{ padding: spacing[4], alignItems: 'center' }}>
            <Spinner />
          </View>
        ) : orders.isFetchNextPageError ? (
          <View style={{ alignItems: 'center', gap: spacing[2] }}>
            <Text variant="bodySm" tone="secondary">
              Older orders could not be loaded.
            </Text>
            <Button
              label="Try again"
              variant="secondary"
              size="md"
              onPress={() => void orders.fetchNextPage()}
            />
          </View>
        ) : undefined
      }
      refreshControl={
        <RefreshControl
          refreshing={orders.isRefetching && !orders.isFetchingNextPage}
          onRefresh={() => void orders.refetch()}
        />
      }
    />
  );
}

function GuestOrders() {
  const { spacing } = useTheme();
  const device = useDeviceOrders();
  const orders = device.data ?? [];
  if (device.isPending) return <OrderListSkeleton count={2} />;
  return (
    <FlatList
      data={orders}
      keyExtractor={(order) => order.orderId}
      contentContainerStyle={{
        padding: spacing[4],
        paddingBottom: spacing[10],
        gap: spacing[3],
        flexGrow: 1,
      }}
      ListHeaderComponent={
        <View style={{ gap: spacing[3], marginBottom: spacing[2] }}>
          <View style={{ marginHorizontal: -spacing[4], marginTop: -spacing[2] }}>
            <LargeTitle
              title="Your orders"
              subtitle={orders.length > 0 ? 'Orders placed on this phone as a guest' : undefined}
            />
          </View>
          <View style={{ gap: spacing[2] }}>
            <Text variant="body" tone="secondary">
              Sign in to see every order made with your email address, on any device.
            </Text>
            <Button
              label="Sign in"
              variant="secondary"
              onPress={() => router.push({ pathname: '/sign-in', params: { next: '/orders' } })}
              fullWidth
            />
          </View>
        </View>
      }
      renderItem={({ item }) => (
        <DeviceOrderCard
          number={item.number}
          placedAt={item.placedAt}
          onPress={() => openOrder(item.orderId)}
        />
      )}
      ListEmptyComponent={
        <EmptyState
          icon="receipt-outline"
          title="No orders on this phone"
          message="Orders you place here as a guest appear in this list."
          action={{ label: 'Start shopping', onPress: () => router.navigate('/') }}
        />
      }
    />
  );
}
