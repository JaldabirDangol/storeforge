/**
 * After placing an order, or coming back from a payment: the order as the API has it
 * (`GET /store/orders/{id}` with the guest's token, or `/store/me/orders/{id}`), what happens
 * next for its payment method, and the way on. A payment the provider has not confirmed yet is
 * checked again for a while; nothing here decides that an order is paid.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMoney, isApiError, type StoreOrder } from '@/api';
import { useSession } from '@/state/session';
import {
  Button,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  IconButton,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  notifyHaptic,
  useTheme,
} from '@/ui';
import { payOrderHref } from '../payment/href';
import { useOrder, useOrderToken } from './api';
import { PAYMENT_LABELS, PROVIDER_NAMES, isOnlineMethod } from './constants';
import { splitOffers } from './offers';
import { Notice, SummaryRow } from './parts';

/** How long a payment the provider has not confirmed is checked again, and how often. */
const POLL_FOR_MS = 90_000;
const POLL_EVERY_MS = 4_000;

function SuccessMark() {
  const { colors, motion } = useTheme();
  const scale = useSharedValue(motion.reduced ? 1 : 0.6);
  const opacity = useSharedValue(0);
  const check = useSharedValue(motion.reduced ? 1 : 0);

  useEffect(() => {
    const fade = { duration: motion.reduced ? motion.duration.reduced : motion.duration.small };
    opacity.value = withTiming(1, fade);
    if (!motion.reduced) {
      scale.value = withSpring(1, { damping: 14, stiffness: 180 });
      check.value = withDelay(
        motion.duration.micro,
        withTiming(1, { duration: motion.duration.small }),
      );
    }
    notifyHaptic('success');
  }, [motion, opacity, scale, check]);

  const circle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));
  const mark = useAnimatedStyle(() => ({
    opacity: check.value,
    transform: [{ scale: 0.7 + check.value * 0.3 }],
  }));

  return (
    <Animated.View
      style={[styles.mark, { backgroundColor: colors.successSubtle }, circle]}
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={mark}>
        <Icon name="checkmark" size={40} color="success" />
      </Animated.View>
    </Animated.View>
  );
}

/** What happens next with the payment, by method and state. */
function PaymentNext({
  order,
  returned,
  checking,
  onCheck,
  onPay,
}: {
  order: StoreOrder;
  /** The payment result the provider's return page named, if the shopper came from there. */
  returned: string | null;
  checking: boolean;
  onCheck: () => void;
  onPay: () => void;
}) {
  const { spacing } = useTheme();
  const { payment } = order;
  const total = formatMoney(order.total);

  if (order.status === 'cancelled') {
    return (
      <Notice tone="warning" title="This order was cancelled">
        <Text variant="footnote" tone="secondary">
          Contact the store if you have questions about it.
        </Text>
      </Notice>
    );
  }
  if (payment.status === 'paid') {
    return (
      <Notice tone="success" title="Payment received">
        <Text variant="footnote" tone="secondary">
          {total} paid with {PAYMENT_LABELS[payment.method]}.
        </Text>
      </Notice>
    );
  }
  if (payment.method === 'cod') {
    return (
      <Notice tone="info" title="Pay on delivery">
        <Text variant="footnote" tone="secondary">
          Pay {total} in cash when your order arrives.
        </Text>
      </Notice>
    );
  }
  if (payment.method === 'bank_transfer') {
    return (
      <Notice tone="info" title="Pay by bank transfer">
        {payment.instructions ? (
          <Text variant="bodySm" selectable>
            {payment.instructions}
          </Text>
        ) : null}
        <Text variant="footnote" tone="secondary">
          Transfer {total} and quote order #{order.number} with your payment.
        </Text>
      </Notice>
    );
  }

  const provider = isOnlineMethod(payment.method) ? PROVIDER_NAMES[payment.method] : 'online';
  if (returned === 'failed') {
    return (
      <Notice tone="danger" title="Your payment did not go through">
        <Text variant="footnote" tone="secondary">
          {payment.canPayOnline
            ? `Your order is saved. You can try paying with ${provider} again.`
            : 'This order can no longer be paid online. Contact the store.'}
        </Text>
        {payment.canPayOnline ? (
          <Button
            label="Try again"
            size="md"
            onPress={onPay}
            style={{ alignSelf: 'flex-start', marginTop: spacing[2] }}
          />
        ) : null}
      </Notice>
    );
  }
  if (returned === 'pending' || returned === 'paid') {
    return (
      <Notice tone="info" title="We are still checking your payment">
        <Text variant="footnote" tone="secondary">
          {checking
            ? `Waiting for ${provider} to confirm it. This can take a minute.`
            : `${provider} has not confirmed it yet. If you paid, do not pay again; check again in a while.`}
        </Text>
        <Button
          label={checking ? 'Checking…' : 'Check again'}
          variant="secondary"
          size="md"
          loading={checking}
          onPress={onCheck}
          style={{ alignSelf: 'flex-start', marginTop: spacing[2] }}
        />
      </Notice>
    );
  }
  return (
    <Notice tone="warning" title="Not paid yet">
      <Text variant="footnote" tone="secondary">
        {payment.canPayOnline
          ? `Your order is saved. Pay ${total} with ${provider} to complete it.`
          : 'This order can no longer be paid online. Contact the store.'}
      </Text>
      {payment.canPayOnline ? (
        <Button
          label={`Pay with ${provider}`}
          size="md"
          onPress={onPay}
          style={{ alignSelf: 'flex-start', marginTop: spacing[2] }}
        />
      ) : null}
    </Notice>
  );
}

export function ConfirmationScreen() {
  const params = useLocalSearchParams<{ orderId: string; payment?: string; token?: string }>();
  const orderId = params.orderId ?? '';
  const returned = params.payment ?? null;
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const session = useSession();
  const tokenQuery = useOrderToken(orderId, params.token);
  const token = tokenQuery.data;
  const startedAt = useRef(Date.now());
  const [pollOver, setPollOver] = useState(false);
  const [polling, setPolling] = useState(returned === 'pending' || returned === 'paid');

  const orderQuery = useOrder(orderId, token, session.isSignedIn, {
    refetchInterval: polling && !pollOver ? POLL_EVERY_MS : false,
  });
  const order = orderQuery.data;

  // Stop checking once the API says paid (or cancelled), or after a while.
  useEffect(() => {
    if (!polling) return;
    if (order && (order.payment.status === 'paid' || order.status === 'cancelled')) {
      setPolling(false);
      return;
    }
    const left = POLL_FOR_MS - (Date.now() - startedAt.current);
    if (left <= 0) {
      setPollOver(true);
      return;
    }
    const timer = setTimeout(() => setPollOver(true), left);
    return () => clearTimeout(timer);
  }, [polling, order]);

  const continueShopping = () => router.dismissTo('/');

  // Android back leaves for the shop; checkout is behind this screen no more.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      router.dismissTo('/');
      return true;
    });
    return () => sub.remove();
  }, []);

  const guestToken = token ?? null;
  const viewOrder = () =>
    router.push(
      guestToken
        ? `/orders/${encodeURIComponent(orderId)}?token=${encodeURIComponent(guestToken)}`
        : `/orders/${encodeURIComponent(orderId)}`,
    );
  const payAgain = () => router.replace(payOrderHref(orderId, guestToken));
  const checkAgain = () => {
    startedAt.current = Date.now();
    setPollOver(false);
    setPolling(true);
    void orderQuery.refetch();
  };

  const header = (
    <Header
      title="Order placed"
      right={<IconButton icon="close" accessibilityLabel="Close" onPress={continueShopping} />}
    />
  );

  const noAccess = tokenQuery.isSuccess && !token && session.status === 'signedOut';
  const notFound = !order && isApiError(orderQuery.error) && orderQuery.error.isNotFound;
  if (noAccess || notFound) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="receipt-outline"
          title="This order could not be opened"
          message="Sign in to see your orders, or open the link in your order email."
          action={{ label: 'Continue shopping', onPress: continueShopping }}
          secondaryAction={{ label: 'Sign in', onPress: () => router.push('/sign-in') }}
        />
      </Screen>
    );
  }
  if (!order) {
    return (
      <Screen header={header}>
        {orderQuery.isError ? (
          <ErrorState error={orderQuery.error} onRetry={() => void orderQuery.refetch()} />
        ) : (
          <SkeletonGroup
            label="Loading your order"
            style={{ padding: spacing[4], gap: spacing[4], alignItems: 'center' }}
          >
            <Skeleton width={72} height={72} radius="full" />
            <Skeleton width={220} height={28} />
            <Skeleton height={88} />
            <Skeleton height={160} />
          </SkeletonGroup>
        )}
      </Screen>
    );
  }

  const offers = splitOffers(order.discounts, order.discount);
  const checking = polling && !pollOver && order.payment.status !== 'paid';

  return (
    <Screen header={header}>
      <ScrollView contentContainerStyle={{ padding: spacing[4], gap: spacing[5] }}>
        <View style={[styles.center, { gap: spacing[2], paddingTop: spacing[4] }]}>
          <SuccessMark />
          <Text variant="titleLg" header align="center" accessibilityLiveRegion="polite">
            Order #{order.number} placed
          </Text>
          <Text variant="body" tone="secondary" align="center">
            Thank you{order.name ? `, ${order.name.split(' ')[0]}` : ''}. You can follow its status
            from your orders.
          </Text>
        </View>

        <PaymentNext
          order={order}
          returned={returned}
          checking={checking}
          onCheck={checkAgain}
          onPay={payAgain}
        />

        <View
          style={[
            styles.card,
            { borderColor: colors.border, borderRadius: 12, padding: spacing[4], gap: spacing[3] },
          ]}
        >
          <Text variant="titleSm" header>
            Summary
          </Text>
          {order.lines.map((line, i) => (
            <View key={i} style={[styles.between, { gap: spacing[3] }]}>
              <View style={styles.fill}>
                <Text variant="bodySm">
                  {line.quantity} × {line.productTitle}
                </Text>
                {line.variantLabel ? (
                  <Text variant="footnote" tone="secondary">
                    {line.variantLabel}
                  </Text>
                ) : null}
              </View>
              <Text variant="bodySm" tabular>
                {formatMoney(line.lineTotal)}
              </Text>
            </View>
          ))}
          <View style={{ gap: spacing[1] }}>
            <SummaryRow label="Subtotal" value={formatMoney(order.subtotal)} />
            {offers.deductions.map((offer, i) => (
              <SummaryRow
                key={`${offer.kind}-${offer.name}-${i}`}
                label={offer.kind === 'code' ? `Discount (${offer.name})` : offer.name}
                value={`\u2212${formatMoney(offer.amount)}`}
                tone="success"
              />
            ))}
            <SummaryRow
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
            <SummaryRow label="Total" value={formatMoney(order.total)} strong />
          </View>
          <View style={{ gap: 2 }}>
            <Text variant="labelSm" tone="secondary">
              Delivering to
            </Text>
            <Text variant="bodySm">
              {order.name}, {order.phone}
            </Text>
            <Text variant="bodySm" tone="secondary">
              {order.street}
              {order.landmark ? `, near ${order.landmark}` : ''}, {order.municipality},{' '}
              {order.district}, {order.province}
            </Text>
          </View>
        </View>

        {!session.isSignedIn ? (
          <View style={[styles.center, { gap: spacing[1] }]}>
            <Text variant="footnote" tone="secondary" align="center">
              Sign in with {order.email} to keep all your orders from this shop in one place.
            </Text>
            <Button
              label="Sign in"
              variant="ghost"
              size="md"
              onPress={() => router.push('/sign-in')}
              accessibilityLabel={`Sign in with ${order.email}`}
            />
          </View>
        ) : null}
      </ScrollView>
      <View
        style={[
          styles.footer,
          {
            borderTopColor: colors.border,
            backgroundColor: colors.bg,
            padding: spacing[4],
            paddingBottom: Math.max(insets.bottom, spacing[4]),
            gap: spacing[2],
          },
        ]}
      >
        <Button label="View order" size="lg" fullWidth onPress={viewOrder} />
        <Button
          label="Continue shopping"
          variant="secondary"
          size="lg"
          fullWidth
          onPress={continueShopping}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  card: { borderWidth: StyleSheet.hairlineWidth * 2 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth },
  mark: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
});
