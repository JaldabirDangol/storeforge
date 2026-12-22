/**
 * The Bag tab. Lines, quantities, subtotal and `readyForCheckout` are the API's (`useCart`).
 * Offline, the last good cart shows read only. One shop, so lines are not grouped by seller.
 */
import { router } from 'expo-router';
import { RefreshControl, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { formatMoney } from '@/api';
import {
  Button,
  EmptyState,
  ErrorState,
  Header,
  LargeTitle,
  Screen,
  Text,
  useCollapsingHeader,
  useTheme,
} from '@/ui';
import { splitOffers } from '../checkout/offers';
import { BagSkeleton } from './BagSkeleton';
import { BagSuggestions } from './BagSuggestions';
import { CartLineRow } from './CartLineRow';
import { OfflineBanner } from './OfflineBanner';
import { useBag } from './useBag';

function itemsLabel(count: number): string {
  return count === 1 ? '1 item' : `${count} items`;
}

export function BagScreen() {
  const { colors, spacing, motion } = useTheme();
  const { scrollY, onScroll } = useCollapsingHeader();
  const bag = useBag();
  const { cart, isOffline, lines } = bag;
  const readOnly = isOffline;
  const hasLines = lines.length > 0;

  const header = <Header variant="large" title="Bag" scrollY={scrollY} />;

  if (!cart) {
    return (
      <Screen header={header}>
        {bag.isPending ? (
          <View style={{ paddingTop: spacing[2] }}>
            <LargeTitle title="Bag" />
            <BagSkeleton />
          </View>
        ) : (
          <ErrorState error={bag.error} onRetry={() => void bag.refetch()} />
        )}
      </Screen>
    );
  }

  const blocked = cart.lines.length > 0 && !cart.readyForCheckout;
  const offers = splitOffers(cart.discounts);
  const hasOffers = offers.deductions.length > 0 || cart.freeShipping;
  const canCheckout = cart.readyForCheckout && !readOnly && !bag.saving && hasLines;

  return (
    <Screen header={header}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: spacing[6] }}
        refreshControl={
          <RefreshControl
            refreshing={bag.isRefetching && !bag.saving}
            onRefresh={() => void bag.refetch()}
            enabled={!isOffline}
            tintColor={colors.textSecondary}
          />
        }
      >
        <LargeTitle
          title="Bag"
          {...(cart.itemCount > 0 ? { subtitle: itemsLabel(cart.itemCount) } : {})}
        />
        {isOffline ? (
          <View style={{ marginBottom: spacing[2] }}>
            <OfflineBanner message="This is your bag as it was last loaded. Changes and checkout are off until you are back online." />
          </View>
        ) : null}

        {hasLines ? (
          <View style={{ paddingHorizontal: spacing[4] }}>
            {lines.map((line) => (
              <CartLineRow
                key={line.id}
                line={line}
                pendingQuantity={bag.pending[line.id]}
                readOnly={readOnly}
                onQuantity={bag.setQuantity}
                onRemove={(l) => void bag.removeLine(l)}
                onSaveForLater={(l) => void bag.saveForLater(l)}
              />
            ))}
          </View>
        ) : (
          <View style={{ gap: spacing[6] }}>
            <EmptyState
              icon="bag-handle-outline"
              title="Your bag is empty"
              message="Find something you like and add it to your bag."
              action={{ label: 'Start shopping', onPress: () => router.navigate('/') }}
            />
            {isOffline ? null : <BagSuggestions />}
          </View>
        )}
      </Animated.ScrollView>

      {hasLines ? (
        <Animated.View
          entering={FadeIn.duration(motion.reduced ? 0 : motion.duration.small)}
          style={[
            styles.footer,
            {
              backgroundColor: colors.bg,
              borderTopColor: colors.border,
              paddingHorizontal: spacing[4],
              paddingTop: spacing[3],
              paddingBottom: spacing[3],
              gap: spacing[2],
            },
          ]}
        >
          {blocked ? (
            <Text variant="footnote" tone="warning" accessibilityRole="alert">
              Some items need attention. Update or remove them to check out.
            </Text>
          ) : null}
          <View style={styles.between}>
            <Text variant="labelSm" tone="secondary">
              Subtotal ({itemsLabel(cart.itemCount)})
            </Text>
            <View
              style={{ opacity: bag.saving ? 0.45 : 1 }}
              accessible
              accessibilityLabel={`Subtotal ${formatMoney(cart.subtotal)}${bag.saving ? ', updating' : ''}`}
            >
              <Animated.View
                key={cart.subtotal.amount}
                entering={FadeIn.duration(motion.reduced ? 0 : motion.duration.micro)}
              >
                <Text variant="titleSm" tabular>
                  {formatMoney(cart.subtotal)}
                </Text>
              </Animated.View>
            </View>
          </View>
          {offers.deductions.map((offer, i) => (
            <View key={`${offer.kind}-${offer.name}-${i}`} style={styles.between}>
              <Text variant="bodySm" tone="success" style={styles.grow} numberOfLines={1}>
                {offer.name}
              </Text>
              <Text variant="bodySm" tone="success" tabular>
                {`\u2212${formatMoney(offer.amount)}`}
              </Text>
            </View>
          ))}
          {cart.freeShipping ? (
            <View style={styles.between}>
              <Text variant="bodySm" tone="success" style={styles.grow}>
                {offers.freeShipping[0]?.name ?? 'Free delivery'}
              </Text>
              <Text variant="bodySm" tone="success">
                Free delivery
              </Text>
            </View>
          ) : null}
          {hasOffers ? (
            <View style={styles.between} testID="bag-total">
              <Text variant="labelSm" tone="secondary">
                Total
              </Text>
              <Text variant="titleSm" tabular>
                {formatMoney(cart.total)}
              </Text>
            </View>
          ) : null}
          <Text variant="footnote" tone="muted">
            {cart.freeShipping
              ? 'Codes and points are applied at checkout.'
              : 'Delivery, codes and points are calculated at checkout.'}
          </Text>
          <Button
            label="Checkout"
            size="xl"
            fullWidth
            icon="lock-closed-outline"
            disabled={!canCheckout}
            loading={bag.saving && cart.readyForCheckout && !readOnly}
            accessibilityHint={
              readOnly
                ? 'Unavailable while offline'
                : blocked
                  ? 'Update or remove the items marked in your bag first'
                  : undefined
            }
            onPress={() => router.push('/checkout')}
            testID="bag-checkout"
          />
        </Animated.View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  grow: { flex: 1 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth },
});
