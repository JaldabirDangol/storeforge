/**
 * The bar that stays at the bottom of the product screen, above the home indicator: the chosen
 * variant's price and stock (as the API sent them), quantity, the wishlist heart, Add to bag and
 * Buy now. Its height is reported so the content above can leave room for it.
 */
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Price as Money } from '@/api';
import { Button, Icon, Price, QuantityStepper, Text, selectionHaptic, useTheme } from '@/ui';

export function WishlistHeart({
  saved,
  onPress,
  busy,
  title,
}: {
  saved: boolean;
  onPress: () => void;
  busy?: boolean;
  title: string;
}) {
  const { colors, radii, motion } = useTheme();
  const scale = useSharedValue(1);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (motion.reduced || !saved) return;
    scale.value = withSequence(
      withTiming(1.3, { duration: motion.duration.micro, easing: motion.easing.out }),
      withSpring(1, { damping: 10, stiffness: 260 }),
    );
  }, [saved, motion.reduced, motion.duration.micro, motion.easing.out, scale]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={saved ? `Remove ${title} from wishlist` : `Save ${title} to wishlist`}
      accessibilityState={{ selected: saved, busy: Boolean(busy) }}
      disabled={busy}
      onPress={() => {
        selectionHaptic();
        onPress();
      }}
      testID="wishlist-toggle"
      style={({ pressed }) => [
        styles.heart,
        {
          borderRadius: radii.md,
          borderColor: saved ? colors.danger : colors.borderStrong,
          backgroundColor: pressed ? colors.surfaceSunken : colors.surface,
        },
      ]}
    >
      <Animated.View style={style}>
        <Icon
          name={saved ? 'heart' : 'heart-outline'}
          size="lg"
          color={saved ? 'danger' : 'textPrimary'}
        />
      </Animated.View>
    </Pressable>
  );
}

export interface PurchaseBarProps {
  title: string;
  price: Money;
  compareAt: Money | null;
  stock: { text: string; tone: 'success' | 'warning' | 'danger' };
  canBuy: boolean;
  quantity: number;
  /** The API's `left` when it gave one; otherwise the stepper's usual limit. */
  maxQuantity: number;
  onQuantity: (n: number) => void;
  saved: boolean;
  onWishlist: () => void;
  wishlistBusy?: boolean;
  pending: 'add' | 'buy' | null;
  onAdd: () => void;
  onBuy: () => void;
  onHeight?: (height: number) => void;
}

export function PurchaseBar({
  title,
  price,
  compareAt,
  stock,
  canBuy,
  quantity,
  maxQuantity,
  onQuantity,
  saved,
  onWishlist,
  wishlistBusy,
  pending,
  onAdd,
  onBuy,
  onHeight,
}: PurchaseBarProps) {
  const { colors, spacing, elevation } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      onLayout={(e: LayoutChangeEvent) => onHeight?.(e.nativeEvent.layout.height)}
      style={[
        styles.bar,
        elevation.raised,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          paddingHorizontal: spacing[4],
          paddingTop: spacing[3],
          paddingBottom: Math.max(insets.bottom, spacing[3]),
          gap: spacing[3],
        },
      ]}
      testID="purchase-bar"
    >
      <View style={[styles.row, { gap: spacing[3] }]}>
        <View style={styles.fill}>
          <Price price={price} compareAt={compareAt} size="md" />
          <Text variant="footnote" tone={stock.tone} accessibilityLiveRegion="polite">
            {stock.text}
          </Text>
        </View>
        {canBuy ? (
          <QuantityStepper
            value={quantity}
            onChange={onQuantity}
            min={1}
            max={maxQuantity}
            itemLabel={title}
          />
        ) : null}
      </View>
      <View style={[styles.row, { gap: spacing[2] }]}>
        <WishlistHeart saved={saved} onPress={onWishlist} busy={wishlistBusy} title={title} />
        <Button
          label={canBuy ? 'Add to bag' : 'Sold out'}
          variant="secondary"
          size="xl"
          onPress={onAdd}
          loading={pending === 'add'}
          disabled={!canBuy || pending === 'buy'}
          style={styles.fill}
          testID="add-to-bag"
        />
        <Button
          label="Buy now"
          size="xl"
          onPress={onBuy}
          loading={pending === 'buy'}
          disabled={!canBuy || pending === 'add'}
          style={styles.fill}
          testID="buy-now"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  fill: { flex: 1 },
  heart: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
});
