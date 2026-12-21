/**
 * Returns across orders. The API reads returns per order only (there is no list of all of a
 * shopper's returns), so this screen asks each fulfilled order in the loaded pages of the order
 * history, or each guest order saved on this phone, and lists what they hold, newest first.
 * "Look in older orders" loads the next page of the history.
 */
import { router } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useQueries } from '@tanstack/react-query';
import { useIsOffline, useSession } from '@/state';
import { Button, EmptyState, ErrorState, Header, LargeTitle, Screen, Text, useTheme } from '@/ui';
import { OfflineBanner } from '../account/components/OfflineBanner';
import { useOrders, type OrderAccess } from '../orders/api';
import { useDeviceOrders } from '../orders/device-orders';
import { OrderListSkeleton } from '../orders/OrderCard';
import { fetchReturns, returnKeys, type StoreReturn } from './api';
import { ReturnCard } from './ReturnCard';
import { returnHref } from './routes';

interface Source {
  orderId: string;
  number: number;
  access: OrderAccess;
}

interface Row {
  item: StoreReturn;
  source: Source;
}

export function ReturnsScreen() {
  const { status, isSignedIn } = useSession();
  const orders = useOrders();
  const device = useDeviceOrders();

  const sources = useMemo<Source[]>(() => {
    if (isSignedIn) {
      return (
        (orders.data?.pages ?? [])
          .flatMap((page) => page.data)
          // Only a fulfilled (delivered) order can hold a return.
          .filter((o) => o.status === 'fulfilled')
          .map((o) => ({ orderId: o.id, number: o.number, access: { kind: 'account' } }))
      );
    }
    return (device.data ?? []).map((o) => ({
      orderId: o.orderId,
      number: o.number,
      access: { kind: 'guest', token: o.accessToken },
    }));
  }, [isSignedIn, orders.data, device.data]);

  const results = useQueries({
    queries: sources.map((s) => ({
      queryKey: returnKeys.forOrder(s.orderId, s.access),
      queryFn: () => fetchReturns(s.orderId, s.access),
    })),
  });

  const header = <Header title="Returns" back />;
  const listLoading = status === 'loading' || (isSignedIn ? orders.isPending : device.isPending);
  if (listLoading) {
    return (
      <Screen header={header}>
        <OrderListSkeleton count={3} />
      </Screen>
    );
  }
  if (isSignedIn && orders.isError && sources.length === 0) {
    return (
      <Screen header={header}>
        <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />
      </Screen>
    );
  }

  const rows: Row[] = results
    .flatMap((r, i) => {
      const source = sources[i];
      return r.data && source ? r.data.returns.map((item) => ({ item, source })) : [];
    })
    .sort((a, b) => b.item.createdAt.localeCompare(a.item.createdAt));
  const waiting = results.some((r) => r.isPending);
  const failed = results.filter((r) => r.isError);

  return (
    <Screen header={header}>
      <ReturnsList
        rows={rows}
        waiting={waiting}
        failedCount={failed.length}
        onRetry={() => failed.forEach((r) => void r.refetch())}
        refreshing={results.some((r) => r.isRefetching) || orders.isRefetching}
        onRefresh={() => {
          if (isSignedIn) void orders.refetch();
          results.forEach((r) => void r.refetch());
        }}
        more={
          isSignedIn && orders.hasNextPage
            ? {
                busy: orders.isFetchingNextPage,
                load: () => void orders.fetchNextPage(),
              }
            : null
        }
        signedIn={isSignedIn}
      />
    </Screen>
  );
}

function ReturnsList({
  rows,
  waiting,
  failedCount,
  onRetry,
  refreshing,
  onRefresh,
  more,
  signedIn,
}: {
  rows: Row[];
  waiting: boolean;
  failedCount: number;
  onRetry: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  more: { busy: boolean; load: () => void } | null;
  signedIn: boolean;
}) {
  const { spacing } = useTheme();
  const offline = useIsOffline();
  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => row.item.id}
      contentContainerStyle={{
        padding: spacing[4],
        paddingBottom: spacing[10],
        gap: spacing[3],
        flexGrow: 1,
      }}
      ListHeaderComponent={
        <View style={{ marginHorizontal: -spacing[4], marginTop: -spacing[2] }}>
          <LargeTitle title="Your returns" />
          {offline ? <OfflineBanner /> : null}
          {failedCount > 0 ? (
            <View style={{ paddingHorizontal: spacing[4], gap: spacing[2] }}>
              <Text variant="bodySm" tone="danger" accessibilityRole="alert">
                Returns of {failedCount} {failedCount === 1 ? 'order' : 'orders'} could not be
                loaded.
              </Text>
              <Button label="Try again" variant="secondary" size="md" onPress={onRetry} />
            </View>
          ) : null}
        </View>
      }
      renderItem={({ item: row }) => (
        <ReturnCard
          item={row.item}
          orderNumber={row.source.number}
          onPress={() =>
            router.push(returnHref(row.item.id, row.source.orderId, row.source.access))
          }
        />
      )}
      ListEmptyComponent={
        waiting ? (
          <OrderListSkeleton count={2} />
        ) : failedCount > 0 ? undefined : (
          <EmptyState
            icon="return-down-back-outline"
            title="No returns"
            message={
              signedIn
                ? 'To send something back, open a delivered order and choose Request a return.'
                : 'Returns of orders placed on this phone appear here. Sign in to see the returns in your account.'
            }
            action={
              signedIn
                ? { label: 'See your orders', onPress: () => router.push('/orders') }
                : {
                    label: 'Sign in',
                    onPress: () =>
                      router.push({ pathname: '/sign-in', params: { next: '/returns' } }),
                  }
            }
          />
        )
      }
      ListFooterComponent={
        more ? (
          <Button
            label="Look in older orders"
            variant="ghost"
            loading={more.busy}
            onPress={more.load}
            fullWidth
          />
        ) : undefined
      }
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    />
  );
}
