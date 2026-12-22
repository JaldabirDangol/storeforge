import { View } from 'react-native';
import { formatMoney } from '@/api';
import { Badge, Icon, PressableCard, Text, useTheme } from '@/ui';
import { formatDate } from '../orders/status';
import { RETURN_STATUS, type StoreReturn } from './api';

export function refundText(refund: NonNullable<StoreReturn['refund']>): string {
  const amount = formatMoney(refund.amount);
  return refund.paidAt
    ? `Refund of ${amount} sent ${formatDate(refund.paidAt)}`
    : `Refund of ${amount} will be sent by the store`;
}

export function itemsText(items: StoreReturn['items']): string {
  return items
    .map((i) => `${i.quantity} × ${i.productTitle}${i.variantLabel ? ` (${i.variantLabel})` : ''}`)
    .join(', ');
}

/** One return request: its state, what is in it, and the refund when there is one. */
export function ReturnCard({
  item,
  orderNumber,
  onPress,
}: {
  item: StoreReturn;
  /** Shown when the list spans several orders. */
  orderNumber?: number;
  onPress: () => void;
}) {
  const { spacing } = useTheme();
  const status = RETURN_STATUS[item.status];
  const title = orderNumber
    ? `Return of order #${orderNumber}`
    : `Return asked ${formatDate(item.createdAt)}`;
  return (
    <PressableCard
      onPress={onPress}
      accessibilityLabel={[
        title,
        status.label,
        orderNumber ? `asked ${formatDate(item.createdAt)}` : null,
        itemsText(item.items),
        item.refund ? refundText(item.refund) : null,
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint="Opens the return"
      testID={`return-${item.id}`}
    >
      <View style={{ gap: spacing[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
          <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
            {title}
          </Text>
          <Icon name="chevron-forward" size="sm" color="textMuted" />
        </View>
        <Badge label={status.label} tone={status.tone} />
        {orderNumber ? (
          <Text variant="bodySm" tone="secondary">
            Asked {formatDate(item.createdAt)}
          </Text>
        ) : null}
        <Text variant="bodySm" tone="secondary" numberOfLines={2}>
          {itemsText(item.items)}
        </Text>
        {item.refund ? (
          <Text variant="bodySm" tone={item.refund.paidAt ? 'success' : 'primary'}>
            {refundText(item.refund)}
          </Text>
        ) : null}
      </View>
    </PressableCard>
  );
}
