/**
 * The information blocks under the product's price: delivery (the API's zones and rates),
 * expandable description and specifications, and the reviews the API returns.
 */
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { formatMoney, mediaUrl, type StoreProduct } from '@/api';
import { Divider, Icon, Text, useTheme } from '@/ui';

export function Expandable({
  title,
  initiallyOpen = false,
  children,
  testID,
}: {
  title: string;
  initiallyOpen?: boolean;
  children: ReactNode;
  testID?: string;
}) {
  const { spacing, motion } = useTheme();
  const [open, setOpen] = useState(initiallyOpen);
  const chevron = useAnimatedStyle(() => ({
    transform: [
      {
        rotate: withTiming(open ? '180deg' : '0deg', {
          duration: motion.reduced ? 0 : motion.duration.micro,
        }),
      },
    ],
  }));
  return (
    <View testID={testID}>
      <Divider />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => [styles.foldHead, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Text variant="label" header style={styles.fill}>
          {title}
        </Text>
        <Animated.View style={chevron}>
          <Icon name="chevron-down" size="md" color="textSecondary" />
        </Animated.View>
      </Pressable>
      {open ? (
        <Animated.View
          entering={FadeIn.duration(
            motion.reduced ? motion.duration.reduced : motion.duration.small,
          )}
          style={{ paddingBottom: spacing[4] }}
        >
          {children}
        </Animated.View>
      ) : null}
    </View>
  );
}

export function Specifications({ specs }: { specs: StoreProduct['specifications'] }) {
  const { spacing, colors } = useTheme();
  return (
    <View>
      {specs.map((spec, i) => (
        <View
          key={`${spec.name}-${i}`}
          accessible
          accessibilityLabel={`${spec.name}: ${spec.value}`}
          style={[
            styles.spec,
            {
              paddingVertical: spacing[2],
              gap: spacing[3],
              borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
              borderColor: colors.border,
            },
          ]}
        >
          <Text variant="bodySm" tone="secondary" style={styles.specName}>
            {spec.name}
          </Text>
          <Text variant="bodySm" style={styles.specValue}>
            {spec.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The API's delivery zones for this product: each rate with its price ("Free" at zero). */
export function DeliveryInfo({ zones }: { zones: StoreProduct['delivery'] }) {
  const { colors, spacing, radii } = useTheme();
  if (zones.length === 0) return null;
  return (
    <View
      style={{
        borderRadius: radii.lg,
        borderWidth: StyleSheet.hairlineWidth * 2,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        padding: spacing[4],
        gap: spacing[3],
      }}
      testID="delivery"
    >
      <View style={[styles.row, { gap: spacing[2] }]}>
        <Icon name="cube-outline" size="md" color="textSecondary" />
        <Text variant="label" header>
          Delivery
        </Text>
      </View>
      {zones.flatMap((zone) =>
        zone.rates.map((rate) => (
          <View
            key={`${zone.name}:${rate.name}`}
            style={[styles.row, { gap: spacing[3] }]}
            accessible
            accessibilityLabel={`${zone.name}, ${rate.name}: ${
              rate.price.amount === 0 ? 'free' : formatMoney(rate.price)
            }${zone.regions.length > 0 ? `. ${zone.regions.join(', ')}` : ''}`}
          >
            <View style={styles.fill}>
              <Text variant="bodySm">
                {zone.name} · {rate.name}
              </Text>
              {zone.regions.length > 0 ? (
                <Text variant="footnote" tone="muted" numberOfLines={2}>
                  {zone.regions.join(', ')}
                </Text>
              ) : null}
            </View>
            <Text variant="labelSm" tabular tone={rate.price.amount === 0 ? 'success' : 'primary'}>
              {rate.price.amount === 0 ? 'Free' : formatMoney(rate.price)}
            </Text>
          </View>
        )),
      )}
    </View>
  );
}

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.row} importantForAccessibility="no-hide-descendants">
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon
          key={n}
          name={value >= n ? 'star' : value >= n - 0.5 ? 'star-half' : 'star-outline'}
          size={size}
          color={colors.warning}
        />
      ))}
    </View>
  );
}

const dateFormat = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** The review summary, the API's count for each star, and the newest reviews. */
export function Reviews({ reviews }: { reviews: StoreProduct['reviews'] }) {
  const { colors, spacing, radii } = useTheme();
  const { summary, stars, latest } = reviews;
  if (!summary) return null;
  const most = Math.max(1, ...stars);
  return (
    <View style={{ gap: spacing[4] }} testID="reviews">
      <Text variant="titleSm" header>
        Reviews
      </Text>
      <View style={[styles.row, { gap: spacing[5], alignItems: 'flex-start' }]}>
        <View
          style={{ alignItems: 'center', gap: spacing[1] }}
          accessible
          accessibilityLabel={`Rated ${summary.average} out of 5 from ${summary.count} ${
            summary.count === 1 ? 'review' : 'reviews'
          }`}
        >
          <Text variant="display" tabular>
            {summary.average.toFixed(1)}
          </Text>
          <Stars value={summary.average} />
          <Text variant="footnote" tone="secondary">
            {summary.count} {summary.count === 1 ? 'review' : 'reviews'}
          </Text>
        </View>
        <View style={[styles.fill, { gap: spacing[1] }]}>
          {[5, 4, 3, 2, 1].map((n) => {
            const count = stars[n - 1] ?? 0;
            return (
              <View
                key={n}
                style={[styles.row, { gap: spacing[2] }]}
                accessible
                accessibilityLabel={`${n} stars: ${count}`}
              >
                <Text variant="footnote" tone="secondary" tabular style={styles.starNo}>
                  {n}
                </Text>
                <View
                  style={[
                    styles.track,
                    { backgroundColor: colors.neutralSubtle, borderRadius: radii.full },
                  ]}
                >
                  <View
                    style={{
                      width: `${(count / most) * 100}%`,
                      height: '100%',
                      backgroundColor: colors.warning,
                      borderRadius: radii.full,
                    }}
                  />
                </View>
                <Text variant="footnote" tone="muted" tabular style={styles.starCount}>
                  {count}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
      {latest.map((review, i) => (
        <View key={`${review.createdAt}-${i}`} style={{ gap: spacing[2] }}>
          <Divider />
          <View style={[styles.row, { gap: spacing[2], marginTop: spacing[2] }]}>
            <Stars value={review.rating} size={12} />
            <Text variant="footnote" tone="muted">
              {dateFormat(review.createdAt)}
            </Text>
          </View>
          <View
            accessible
            accessibilityLabel={`${review.rating} stars. ${review.title}. ${review.body}. By ${review.authorName}`}
          >
            {review.title ? <Text variant="bodyStrong">{review.title}</Text> : null}
            <Text variant="bodySm" tone="secondary">
              {review.body}
            </Text>
            <Text variant="footnote" tone="muted" style={{ marginTop: spacing[1] }}>
              {review.authorName}
              {review.variantLabel ? ` · ${review.variantLabel}` : ''}
            </Text>
          </View>
          {review.photos.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: spacing[2] }}
            >
              {review.photos.map((path, n) => {
                const uri = mediaUrl(path);
                return uri ? (
                  <Image
                    key={`${path}-${n}`}
                    source={{ uri }}
                    style={[
                      styles.photo,
                      { borderRadius: radii.md, backgroundColor: colors.surfaceSunken },
                    ]}
                    contentFit="cover"
                    accessible
                    accessibilityLabel={`Photo ${n + 1} from ${review.authorName}`}
                  />
                ) : null;
              })}
            </ScrollView>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  foldHead: { minHeight: 52, flexDirection: 'row', alignItems: 'center' },
  spec: { flexDirection: 'row' },
  specName: { flex: 2 },
  specValue: { flex: 3 },
  track: { flex: 1, height: 6, overflow: 'hidden' },
  starNo: { width: 12 },
  starCount: { minWidth: 24, textAlign: 'right' },
  photo: { width: 72, height: 72 },
});
