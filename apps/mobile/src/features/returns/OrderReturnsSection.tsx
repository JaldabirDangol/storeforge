/** On an order: the returns asked for so far, and "Request a return" when the API allows one. */
import { router } from 'expo-router';
import { View } from 'react-native';
import { Button, Skeleton, Text, useTheme } from '@/ui';
import { Section } from '../account/components/Card';
import type { OrderAccess } from '../orders/api';
import { formatDate } from '../orders/status';
import { BLOCKED_TEXT, returnsHidden, useOrderReturns } from './api';
import { ReturnCard } from './ReturnCard';
import { newReturnHref, returnHref } from './routes';

export function OrderReturnsSection({ orderId, access }: { orderId: string; access: OrderAccess }) {
  const { spacing } = useTheme();
  const returns = useOrderReturns(orderId, access);

  if (returns.isPending) return <Skeleton height={56} radius="lg" />;
  if (returns.isError) {
    return (
      <Section title="Returns">
        <Text variant="bodySm" tone="secondary">
          Returns for this order could not be loaded.
        </Text>
        <Button
          label="Try again"
          variant="secondary"
          size="md"
          onPress={() => void returns.refetch()}
        />
      </Section>
    );
  }
  const state = returns.data;
  if (returnsHidden(state)) return null;
  const note = state.blocked ? BLOCKED_TEXT[state.blocked] : null;

  return (
    <View style={{ gap: spacing[2] }}>
      <Text variant="labelSm" tone="secondary" header style={{ paddingHorizontal: spacing[1] }}>
        Returns
      </Text>
      {state.returns.map((item) => (
        <ReturnCard
          key={item.id}
          item={item}
          onPress={() => router.push(returnHref(item.id, orderId, access))}
        />
      ))}
      {state.blocked === null ? (
        <View style={{ gap: spacing[2] }}>
          {state.windowEndsAt ? (
            <Text variant="bodySm" tone="secondary">
              You can ask for a return until {formatDate(state.windowEndsAt)}.
            </Text>
          ) : null}
          <Button
            label="Request a return"
            variant="secondary"
            icon="return-down-back-outline"
            onPress={() => router.push(newReturnHref(orderId, access))}
            fullWidth
            testID="request-return"
          />
        </View>
      ) : note ? (
        <Text variant="bodySm" tone="secondary">
          {note}
        </Text>
      ) : null}
    </View>
  );
}
