import { View } from 'react-native';
import { formatMoney, type ShopperOrderSummary } from '@/api';
import { Badge, Icon, PressableCard, Skeleton, SkeletonGroup, Text, useTheme } from '@/ui';
import { formatDate, orderState, paymentState } from './status';

/** One order in the history: number, date, items, total and its states, as the API sent them. */
export function OrderCard({ order, onPress }: { order: ShopperOrderSummary; onPress: () => void }) {
  const { spacing } = useTheme();
  const state = orderState(order.status, order.fulfillmentStatus);
  const payment = paymentState(order.paymentMethod, order.paymentStatus, order.status);
  const items = `${order.itemCount} ${order.itemCount === 1 ? 'item' : 'items'}`;
  const total = formatMoney(order.total);
  return (
    <PressableCard
      onPress={onPress}
      accessibilityLabel={[
        `Order ${order.number}`,
        state.label,
        payment?.label,
        `placed ${formatDate(order.createdAt)}`,
        items,
        `total ${total}`,
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint="Opens the order"
      testID={`order-${order.id}`}
    >
      <View style={{ gap: spacing[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
          <Text variant="bodyStrong" tabular style={{ flex: 1 }}>
            Order #{order.number}
          </Text>
          <Icon name="chevron-forward" size="sm" color="textMuted" />
        </View>
        <Text variant="bodySm" tone="secondary">
          {formatDate(order.createdAt)} · {items}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
          <View style={{ flexDirection: 'row', gap: spacing[2], flex: 1, flexWrap: 'wrap' }}>
            <Badge label={state.label} tone={state.tone} />
            {payment ? <Badge label={payment.label} tone={payment.tone} /> : null}
          </View>
          <Text variant="bodyStrong" tabular>
            {total}
          </Text>
        </View>
      </View>
    </PressableCard>
  );
}

/** A guest order saved on this phone: only what the phone knows until it is opened. */
export function DeviceOrderCard({
  number,
  placedAt,
  onPress,
}: {
  number: number;
  placedAt: string;
  onPress: () => void;
}) {
  const { spacing } = useTheme();
  return (
    <PressableCard
      onPress={onPress}
      accessibilityLabel={`Order ${number}, placed ${formatDate(placedAt)} on this phone`}
      accessibilityHint="Opens the order"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
        <Icon name="receipt-outline" size="md" color="textSecondary" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong" tabular>
            Order #{number}
          </Text>
          <Text variant="bodySm" tone="secondary">
            Placed {formatDate(placedAt)} on this phone
          </Text>
        </View>
        <Icon name="chevron-forward" size="sm" color="textMuted" />
      </View>
    </PressableCard>
  );
}

export function OrderCardSkeleton() {
  const { spacing, radii, colors } = useTheme();
  return (
    <View
      style={{
        padding: spacing[4],
        gap: spacing[2],
        borderRadius: radii.lg,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <Skeleton width="40%" height={20} />
      <Skeleton width="55%" height={14} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Skeleton width={90} height={20} radius="full" />
        <Skeleton width={70} height={20} />
      </View>
    </View>
  );
}

export function OrderListSkeleton({ count = 4 }: { count?: number }) {
  const { spacing } = useTheme();
  return (
    <SkeletonGroup label="Loading your orders" style={{ gap: spacing[3], padding: spacing[4] }}>
      {Array.from({ length: count }, (_, i) => (
        <OrderCardSkeleton key={i} />
      ))}
    </SkeletonGroup>
  );
}
