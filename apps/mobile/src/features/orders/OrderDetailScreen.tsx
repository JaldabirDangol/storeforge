/**
 * One order: where it is (tracking steps the backend has), what to do next (pay, cancel, order
 * again, return), the lines, totals and address exactly as the API sent them.
 *
 * Read from the account, or as a guest with a `token` route param or a token saved on this phone
 * (see `loadOrder`). Cancel and reorder exist only for account orders.
 */
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { formatMoney, isApiError, type StoreOrder } from '@/api';
import { payOrderHref } from '@/features/payment';
import { useIsOffline, useSession } from '@/state';
import {
  Badge,
  BottomSheet,
  Button,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  Timeline,
  notifyHaptic,
  useTheme,
  useToast,
} from '@/ui';
import { ConfirmSheet } from '../account/components/ConfirmSheet';
import { KeyValue, Section } from '../account/components/Card';
import { OfflineBanner } from '../account/components/OfflineBanner';
import { OrderReturnsSection } from '../returns/OrderReturnsSection';
import { oneParam } from '../returns/routes';
import { splitOffers } from '../checkout/offers';
import { useCancelOrder, useOrder, useReorder, type OrderAccess, type ReorderResult } from './api';
import { PAYMENT_METHOD, formatDate, orderState, paymentState, trackingSteps } from './status';

export function OrderDetailScreen() {
  const params = useLocalSearchParams<{ id: string; token?: string; payment?: string }>();
  const id = oneParam(params.id) ?? '';
  const token = oneParam(params.token);
  const { spacing } = useTheme();
  const { isSignedIn } = useSession();
  const offline = useIsOffline();
  const view = useOrder(id, token);
  const { refetch } = view;
  const first = useRef(true);

  // Back from paying (a modal) or from a return: read the order again.
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      void refetch();
    }, [refetch]),
  );

  const title = view.data ? `Order #${view.data.order.number}` : 'Order';
  const header = <Header title={title} back />;

  if (view.isPending) {
    return (
      <Screen header={header}>
        <SkeletonGroup label="Loading your order" style={{ padding: spacing[4], gap: spacing[4] }}>
          <Skeleton width="50%" height={28} />
          <Skeleton width="35%" height={16} />
          <Skeleton height={160} radius="lg" />
          <Skeleton height={120} radius="lg" />
          <Skeleton height={140} radius="lg" />
        </SkeletonGroup>
      </Screen>
    );
  }

  if (view.isError) {
    const notFound = isApiError(view.error) && view.error.isNotFound;
    return (
      <Screen header={header}>
        {notFound ? (
          <EmptyState
            icon="receipt-outline"
            title="Order not found"
            message={
              isSignedIn
                ? 'This order is not in your account. If you placed it as a guest with another email, open the link in its email.'
                : 'Sign in to see the orders in your account, or open the link in the order email.'
            }
            action={
              isSignedIn
                ? { label: 'See your orders', onPress: () => router.replace('/orders') }
                : {
                    label: 'Sign in',
                    onPress: () =>
                      router.push({ pathname: '/sign-in', params: { next: `/orders/${id}` } }),
                  }
            }
          />
        ) : (
          <ErrorState error={view.error} onRetry={() => void view.refetch()} />
        )}
      </Screen>
    );
  }

  const { order, access } = view.data;
  return (
    <Screen header={header}>
      <ScrollView
        contentContainerStyle={{ padding: spacing[4], gap: spacing[5], paddingBottom: spacing[10] }}
        refreshControl={
          <RefreshControl refreshing={view.isRefetching} onRefresh={() => void view.refetch()} />
        }
      >
        {offline ? (
          <View style={{ marginHorizontal: -spacing[4] }}>
            <OfflineBanner />
          </View>
        ) : null}
        <Overview order={order} paymentParam={oneParam(params.payment)} />
        <Actions order={order} access={access} offline={offline} />
        <PaymentDetails order={order} />
        <Section title="Tracking">
          <Timeline items={trackingSteps(order)} />
        </Section>
        <Lines order={order} />
        <OrderReturnsSection orderId={order.id} access={access} />
        <Address order={order} />
      </ScrollView>
    </Screen>
  );
}

function Overview({ order, paymentParam }: { order: StoreOrder; paymentParam: string | null }) {
  const { spacing, motion } = useTheme();
  const state = orderState(order.status, order.fulfillment?.status ?? null);
  const payment = paymentState(order.payment.method, order.payment.status, order.status);
  const unpaid = order.payment.status === 'pending' && order.status !== 'cancelled';
  const notice =
    paymentParam === 'failed' && unpaid
      ? { text: 'The payment did not go through. You can try again.', tone: 'danger' as const }
      : paymentParam === 'pending' && unpaid
        ? {
            text: 'The payment is not confirmed yet. Pull down to check again in a moment.',
            tone: 'warning' as const,
          }
        : paymentParam === 'paid' && order.payment.status === 'paid'
          ? { text: 'Payment received. Thank you!', tone: 'success' as const }
          : null;
  return (
    <Animated.View
      entering={motion.reduced ? undefined : FadeIn.duration(motion.duration.small)}
      style={{ gap: spacing[2] }}
      accessible
      accessibilityLabel={[
        state.label,
        payment?.label,
        `placed ${formatDate(order.createdAt)}`,
        `total ${formatMoney(order.total)}`,
      ]
        .filter(Boolean)
        .join(', ')}
    >
      <Text variant="titleLg" header>
        {state.label}
      </Text>
      <Text variant="body" tone="secondary">
        Placed {formatDate(order.createdAt)} · {formatMoney(order.total)}
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing[2], flexWrap: 'wrap' }}>
        <Badge label={state.label} tone={state.tone} />
        {payment ? <Badge label={payment.label} tone={payment.tone} /> : null}
      </View>
      {notice ? (
        <Text variant="bodySm" tone={notice.tone} accessibilityRole="alert">
          {notice.text}
        </Text>
      ) : null}
    </Animated.View>
  );
}

function Actions({
  order,
  access,
  offline,
}: {
  order: StoreOrder;
  access: OrderAccess;
  offline: boolean;
}) {
  const { spacing } = useTheme();
  const toast = useToast();
  const cancel = useCancelOrder(order.id);
  const reorder = useReorder(order.id);
  const [asking, setAsking] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [missed, setMissed] = useState<ReorderResult['missed'] | null>(null);
  const account = access.kind === 'account';
  const canCancel = account && order.status === 'pending';

  async function confirmCancel() {
    setCancelError(null);
    try {
      await cancel.mutateAsync();
      setAsking(false);
      notifyHaptic('success');
      toast.show({ message: `Order #${order.number} was cancelled`, tone: 'success' });
    } catch (error) {
      setCancelError(
        isApiError(error) && error.code === 'ORDER_NOT_CANCELLABLE'
          ? 'This order can no longer be cancelled. The store may have confirmed it already.'
          : isApiError(error) && error.isNetwork
            ? 'No connection. Check your internet and try again.'
            : 'The order could not be cancelled. Try again.',
      );
    }
  }

  async function orderAgain() {
    try {
      const result = await reorder.mutateAsync();
      if (result.missed.length === 0) {
        toast.show({ message: 'Added to your bag', tone: 'success' });
        router.navigate('/cart');
      } else {
        setMissed(result.missed);
      }
    } catch (error) {
      toast.show({
        message:
          isApiError(error) && error.isNetwork
            ? 'No connection. The items were not added.'
            : 'The items could not be added to your bag. Try again.',
        tone: 'danger',
      });
    }
  }

  const buttons = [
    order.payment.canPayOnline ? (
      <Button
        key="pay"
        label="Pay now"
        icon="card-outline"
        disabled={offline}
        onPress={() =>
          router.push(payOrderHref(order.id, access.kind === 'guest' ? access.token : null))
        }
        fullWidth
      />
    ) : null,
    account ? (
      <Button
        key="again"
        label="Order again"
        variant="secondary"
        icon="refresh-outline"
        loading={reorder.isPending}
        disabled={offline}
        onPress={() => void orderAgain()}
        fullWidth
        testID="order-again"
      />
    ) : null,
    canCancel ? (
      <Button
        key="cancel"
        label="Cancel order"
        variant="ghost"
        disabled={offline}
        onPress={() => {
          setCancelError(null);
          setAsking(true);
        }}
        fullWidth
        testID="order-cancel"
      />
    ) : null,
  ].filter(Boolean);

  return (
    <>
      {buttons.length > 0 ? <View style={{ gap: spacing[2] }}>{buttons}</View> : null}
      <ConfirmSheet
        visible={asking}
        title={`Cancel order #${order.number}?`}
        message={
          order.payment.status === 'paid'
            ? 'The store will be asked to refund you. This cannot be undone.'
            : 'This cannot be undone.'
        }
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        destructive
        busy={cancel.isPending}
        error={cancelError}
        onConfirm={() => void confirmCancel()}
        onClose={() => setAsking(false)}
      />
      <BottomSheet
        visible={missed !== null}
        onClose={() => setMissed(null)}
        title="Not everything could be added"
        footer={
          <Button
            label="Go to your bag"
            onPress={() => {
              setMissed(null);
              router.navigate('/cart');
            }}
            fullWidth
          />
        }
      >
        <View style={{ gap: spacing[3] }}>
          <Text variant="body" tone="secondary">
            The rest of the order is in your bag. These items are sold out or no longer sold:
          </Text>
          {(missed ?? []).map((m, i) => (
            <View
              key={i}
              style={{ flexDirection: 'row', gap: spacing[3], alignItems: 'flex-start' }}
            >
              <Icon name="alert-circle-outline" size="sm" color="warning" />
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">
                  {m.productTitle}
                  {m.variantLabel ? ` (${m.variantLabel})` : ''}
                </Text>
                <Text variant="bodySm" tone="secondary">
                  {m.added} of {m.requested} added
                </Text>
              </View>
            </View>
          ))}
        </View>
      </BottomSheet>
    </>
  );
}

function PaymentDetails({ order }: { order: StoreOrder }) {
  const { spacing } = useTheme();
  const { payment } = order;
  const line =
    payment.status === 'paid'
      ? 'Payment received.'
      : order.status === 'cancelled'
        ? null
        : payment.method === 'cod'
          ? 'Pay in cash when your order arrives.'
          : payment.method === 'bank_transfer'
            ? null
            : `Payment through ${PAYMENT_METHOD[payment.method]} is not confirmed yet.`;
  return (
    <Section title="Payment">
      <KeyValue label="Method" value={PAYMENT_METHOD[payment.method]} />
      {line ? (
        <Text variant="bodySm" tone={payment.status === 'paid' ? 'success' : 'secondary'}>
          {line}
        </Text>
      ) : null}
      {payment.instructions && payment.status === 'pending' && order.status !== 'cancelled' ? (
        <View style={{ gap: spacing[1], marginTop: spacing[1] }}>
          <Text variant="bodyStrong">How to pay by bank transfer</Text>
          <Text variant="body" selectable>
            {payment.instructions}
          </Text>
          <Text variant="bodySm" tone="secondary">
            Quote order #{order.number} with your payment.
          </Text>
        </View>
      ) : null}
    </Section>
  );
}

function Lines({ order }: { order: StoreOrder }) {
  const { spacing, colors } = useTheme();
  const offers = splitOffers(order.discounts, order.discount);
  return (
    <Section title={`Items (${order.lines.length})`}>
      {order.lines.map((line, i) => (
        <View
          key={i}
          accessible
          accessibilityLabel={`${line.quantity} × ${line.productTitle}${
            line.variantLabel ? `, ${line.variantLabel}` : ''
          }, ${formatMoney(line.lineTotal)}`}
          style={{
            flexDirection: 'row',
            gap: spacing[3],
            paddingBottom: spacing[2],
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="body">{line.productTitle}</Text>
            {line.variantLabel ? (
              <Text variant="bodySm" tone="secondary">
                {line.variantLabel}
              </Text>
            ) : null}
            <Text variant="bodySm" tone="secondary" tabular>
              {line.quantity} × {formatMoney(line.unitPrice)}
            </Text>
          </View>
          <Text variant="body" tabular>
            {formatMoney(line.lineTotal)}
          </Text>
        </View>
      ))}
      <KeyValue label="Subtotal" value={formatMoney(order.subtotal)} />
      {offers.deductions.map((offer, i) => (
        <KeyValue
          key={`${offer.kind}-${offer.name}-${i}`}
          label={offer.kind === 'code' ? `Discount (${offer.name})` : offer.name}
          value={`\u2212${formatMoney(offer.amount)}`}
          tone="success"
        />
      ))}
      <KeyValue
        label={
          offers.freeShipping[0]
            ? `Delivery (${offers.freeShipping[0].name})`
            : `Delivery (${order.delivery.rateName})`
        }
        value={
          order.delivery.price.amount === 0 && offers.freeShipping.length > 0
            ? 'Free'
            : formatMoney(order.delivery.price)
        }
      />
      <KeyValue label="Total" value={formatMoney(order.total)} strong />
    </Section>
  );
}

function Address({ order }: { order: StoreOrder }) {
  const lines = [
    order.street,
    order.landmark ? `Near ${order.landmark}` : null,
    [order.municipality, order.district].filter(Boolean).join(', '),
    order.province,
  ].filter((l): l is string => Boolean(l));
  return (
    <Section title="Delivery">
      {order.name ? <Text variant="bodyStrong">{order.name}</Text> : null}
      {lines.map((l, i) => (
        <Text key={i} variant="body" tone="secondary">
          {l}
        </Text>
      ))}
      {order.phone ? (
        <Text variant="body" tone="secondary" selectable>
          {order.phone}
        </Text>
      ) : null}
      {order.delivery.zoneName ? (
        <Text variant="bodySm" tone="muted">
          {order.delivery.zoneName} · {order.delivery.rateName}
        </Text>
      ) : null}
    </Section>
  );
}
