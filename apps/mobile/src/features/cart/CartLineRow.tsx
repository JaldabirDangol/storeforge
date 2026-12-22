import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, FadeOutLeft, LinearTransition } from 'react-native-reanimated';
import { formatMoney, mediaUrl, type CartLine } from '@/api';
import { Badge, Button, Icon, Price, QuantityStepper, Text, useTheme } from '@/ui';
import { canChangeQuantity, lineName, lineNotice } from './line-status';

export interface CartLineRowProps {
  line: CartLine;
  /** The quantity waiting for the API's answer, if any. */
  pendingQuantity: number | undefined;
  /** Offline or otherwise read only: every action is off. */
  readOnly: boolean;
  onQuantity: (line: CartLine, quantity: number) => void;
  onRemove: (line: CartLine) => void;
  onSaveForLater: (line: CartLine) => void;
}

const THUMB_WIDTH = 88;

export function CartLineThumb({ line, width = THUMB_WIDTH }: { line: CartLine; width?: number }) {
  const { colors, radii, motion } = useTheme();
  const uri = mediaUrl(line.image?.url);
  return (
    <View
      style={{
        width,
        aspectRatio: 4 / 5,
        borderRadius: radii.md,
        overflow: 'hidden',
        backgroundColor: colors.surfaceSunken,
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={motion.reduced ? 0 : motion.duration.small}
          cachePolicy="memory-disk"
          recyclingKey={line.id}
          accessible={false}
        />
      ) : (
        <View style={styles.center}>
          <Icon name="image-outline" size="lg" color="borderStrong" />
        </View>
      )}
    </View>
  );
}

export function CartLineRow({
  line,
  pendingQuantity,
  readOnly,
  onQuantity,
  onRemove,
  onSaveForLater,
}: CartLineRowProps) {
  const { colors, spacing, motion } = useTheme();
  const notice = lineNotice(line);
  const quantity = pendingQuantity ?? line.quantity;
  const waiting = pendingQuantity !== undefined && pendingQuantity !== line.quantity;
  const changeable = canChangeQuantity(line);
  const name = lineName(line);
  const available = line.availableQuantity ?? 0;
  const openProduct = line.productSlug
    ? () => router.push(`/product/${encodeURIComponent(line.productSlug!)}`)
    : undefined;

  const exiting = motion.reduced
    ? FadeOut.duration(motion.duration.reduced)
    : FadeOutLeft.duration(motion.duration.smallExit);

  return (
    <Animated.View
      exiting={exiting}
      layout={motion.reduced ? undefined : LinearTransition.duration(motion.duration.small)}
      testID={`cart-line-${line.id}`}
      style={[styles.row, { paddingVertical: spacing[4], gap: spacing[3] }]}
    >
      {/* The title is the link for screen readers; the picture is a second, larger target. */}
      <Pressable
        onPress={openProduct}
        disabled={!openProduct}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <CartLineThumb line={line} />
      </Pressable>

      <View style={[styles.body, { gap: spacing[1] }]}>
        <View style={[styles.top, { gap: spacing[2] }]}>
          <View style={styles.titles}>
            <Text
              variant="bodyStrong"
              numberOfLines={2}
              onPress={openProduct}
              accessibilityRole={openProduct ? 'link' : 'text'}
            >
              {line.productTitle}
            </Text>
            {line.variantLabel ? (
              <Text variant="bodySm" tone="secondary" numberOfLines={1}>
                {line.variantLabel}
              </Text>
            ) : null}
          </View>
          {line.lineTotal ? (
            <View
              style={{ opacity: waiting ? 0.45 : 1 }}
              accessibilityState={{ busy: waiting }}
              accessibilityLabel={waiting ? 'Updating price' : undefined}
            >
              <Animated.View
                key={line.lineTotal.amount}
                entering={FadeIn.duration(motion.reduced ? 0 : motion.duration.micro)}
              >
                <Price price={line.lineTotal} size="md" />
              </Animated.View>
            </View>
          ) : null}
        </View>

        {line.unitPrice && line.quantity > 1 ? (
          <View style={[styles.inline, { gap: spacing[1] }]}>
            <Price price={line.unitPrice} compareAt={line.compareAtPrice} size="sm" />
            <Text variant="footnote" tone="muted">
              each
            </Text>
          </View>
        ) : line.unitPrice && line.compareAtPrice ? (
          <Price price={line.unitPrice} compareAt={line.compareAtPrice} size="sm" />
        ) : null}

        {line.discount && line.discount.amount > 0 ? (
          <Text variant="footnote" tone="success" tabular>
            Offer saves {formatMoney(line.discount)}
          </Text>
        ) : null}

        {notice ? (
          <View
            style={[styles.notice, { gap: spacing[1] }]}
            accessible
            accessibilityRole="alert"
            accessibilityLabel={`${notice.label}. ${notice.message}`}
          >
            <Badge label={notice.label} tone={notice.tone} />
            <Text variant="footnote" tone="secondary">
              {notice.message}
            </Text>
          </View>
        ) : null}

        <View style={[styles.controls, { gap: spacing[2], marginTop: spacing[2] }]}>
          {changeable ? (
            <QuantityStepper
              value={quantity}
              min={1}
              // More cannot be asked for than is left; lowering is always allowed.
              max={line.status === 'insufficient_stock' ? Math.max(1, quantity) : 999}
              disabled={readOnly}
              itemLabel={name}
              onChange={(next) => onQuantity(line, next)}
              onRemove={() => onRemove(line)}
            />
          ) : null}
          {line.status === 'insufficient_stock' && available > 0 && quantity > available ? (
            <Button
              label={`Change to ${available}`}
              variant="secondary"
              size="md"
              disabled={readOnly}
              accessibilityLabel={`Change quantity of ${name} to ${available}`}
              onPress={() => onQuantity(line, available)}
            />
          ) : null}
        </View>

        <View style={[styles.inline, { marginStart: -spacing[3] }]}>
          {line.productSlug ? (
            <Button
              label="Save for later"
              variant="ghost"
              size="md"
              icon="heart-outline"
              disabled={readOnly}
              accessibilityLabel={`Save ${name} for later`}
              accessibilityHint="Moves it to your wishlist"
              onPress={() => onSaveForLater(line)}
            />
          ) : null}
          <Button
            label="Remove"
            variant="ghost"
            size="md"
            icon="trash-outline"
            disabled={readOnly}
            accessibilityLabel={`Remove ${name}`}
            onPress={() => onRemove(line)}
          />
        </View>
      </View>
      <View
        pointerEvents="none"
        style={[styles.divider, { backgroundColor: colors.border }]}
        importantForAccessibility="no"
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  body: { flex: 1, minWidth: 0 },
  top: { flexDirection: 'row', alignItems: 'flex-start' },
  titles: { flex: 1, minWidth: 0, gap: 2 },
  inline: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  notice: { alignItems: 'flex-start' },
  controls: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  divider: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
});
