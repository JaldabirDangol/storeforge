/**
 * The pieces of the home screen, each with its own treatment so the page does not repeat
 * itself: a promo strip, a photographic hero, round category shortcuts, carousels, a 2 x 2
 * spotlight grid, a brand-colour banner and a quiet text block. All content comes from
 * GET /store/home and GET /store/storefront.
 */
import { Image } from 'expo-image';
import { FlatList, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { imageSources, type StoreImage, type StoreListingCard } from '@/api';
import {
  Button,
  Icon,
  ProductCard,
  ProductImage,
  SectionHeader,
  Skeleton,
  SkeletonGroup,
  Text,
  useTheme,
} from '@/ui';
import { Entrance } from './Entrance';
import { openCategory, openProduct, useCardWishlist } from './hooks';
import { openStoreLink } from './links';

export function PromoStrip({ text }: { text: string }) {
  const { colors, spacing, radii } = useTheme();
  return (
    <View
      accessibilityRole="text"
      style={[
        styles.row,
        {
          marginHorizontal: spacing[4],
          backgroundColor: colors.accentSubtle,
          borderRadius: radii.md,
          paddingHorizontal: spacing[3],
          paddingVertical: spacing[2],
          gap: spacing[2],
        },
      ]}
    >
      <Icon name="pricetag-outline" size="sm" color="accent" />
      <Text variant="labelSm" tone="accent" style={styles.fill}>
        {text}
      </Text>
    </View>
  );
}

export interface HeroProps {
  title: string;
  text: string;
  image: StoreImage | null;
  cta?: { label: string; onPress: () => void };
}

/** A photograph (the newest product's) under a scrim, with the store's words and one action. */
export function Hero({ title, text, image, cta }: HeroProps) {
  const { colors, spacing, radii, motion } = useTheme();
  const sources = imageSources(image?.files);
  const ink = { color: sources.length > 0 ? '#ffffff' : colors.onBrand };
  return (
    <Entrance>
      <View
        style={[
          styles.hero,
          { marginHorizontal: spacing[4], borderRadius: radii.lg, backgroundColor: colors.brand },
        ]}
      >
        {sources.length > 0 ? (
          <>
            <Image
              source={sources}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              priority="high"
              transition={motion.reduced ? 0 : motion.duration.small}
              accessible={false}
            />
            <View style={[StyleSheet.absoluteFill, styles.scrim]} />
          </>
        ) : null}
        <View style={{ padding: spacing[5], gap: spacing[2] }}>
          <Text variant="titleLg" header tone="inherit" style={ink} numberOfLines={3}>
            {title}
          </Text>
          <Text variant="body" tone="inherit" style={ink} numberOfLines={3}>
            {text}
          </Text>
          {cta ? (
            <View style={{ marginTop: spacing[2], alignSelf: 'flex-start' }}>
              <Button
                label={cta.label}
                variant="secondary"
                onPress={cta.onPress}
                icon="arrow-forward"
                iconPosition="end"
              />
            </View>
          ) : null}
        </View>
      </View>
    </Entrance>
  );
}

export interface ShortcutCategory {
  slug: string;
  name: string;
  image: StoreImage | null;
}

/** Round picture shortcuts to the top categories, scrolling sideways. */
export function CategoryShortcuts({
  title,
  categories,
  onSeeAll,
}: {
  title?: string | null;
  categories: readonly ShortcutCategory[];
  onSeeAll?: () => void;
}) {
  const { colors, spacing } = useTheme();
  if (categories.length === 0) return null;
  return (
    <View style={{ gap: spacing[3] }}>
      <SectionHeader
        title={title ?? 'Shop by category'}
        action={
          onSeeAll
            ? { label: 'All', onPress: onSeeAll, accessibilityLabel: 'All categories' }
            : undefined
        }
      />
      <FlatList
        horizontal
        data={categories}
        keyExtractor={(c) => c.slug}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: spacing[4], gap: spacing[4] }}
        renderItem={({ item, index }) => (
          <Entrance index={index} from="left">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.name}
              accessibilityHint="Opens the category"
              onPress={() => openCategory(item.slug)}
              style={({ pressed }) => [
                styles.shortcut,
                { gap: spacing[2], opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <View
                style={[
                  styles.circle,
                  { backgroundColor: colors.surfaceSunken, borderColor: colors.border },
                ]}
              >
                <ProductImage image={item.image} aspectRatio={1} recyclingKey={item.slug} />
              </View>
              <Text variant="caption" align="center" numberOfLines={2}>
                {item.name}
              </Text>
            </Pressable>
          </Entrance>
        )}
      />
    </View>
  );
}

/** Four products of a category in a 2 x 2 grid with "See all": the category spotlight. */
export function SpotlightGrid({
  title,
  products,
  onSeeAll,
}: {
  title: string;
  products: readonly StoreListingCard[];
  onSeeAll: () => void;
}) {
  const { spacing } = useTheme();
  const { width } = useWindowDimensions();
  const wishlistFor = useCardWishlist();
  const cell = (width - spacing[4] * 2 - spacing[3]) / 2;
  if (products.length === 0) return null;
  return (
    <View style={{ gap: spacing[3] }}>
      <SectionHeader title={title} action={{ label: 'See all', onPress: onSeeAll }} />
      <View
        style={[
          styles.grid,
          { paddingHorizontal: spacing[4], gap: spacing[3], rowGap: spacing[5] },
        ]}
      >
        {products.slice(0, 4).map((p, i) => (
          <Entrance key={p.slug} index={i} style={{ width: cell }}>
            <ProductCard
              product={p}
              onPress={() => openProduct(p.slug)}
              wishlist={wishlistFor(p.slug)}
            />
          </Entrance>
        ))}
      </View>
    </View>
  );
}

/** A merchant banner in the store's own colour. */
export function Banner({
  title,
  text,
  linkLabel,
  href,
}: {
  title: string;
  text: string | null;
  linkLabel: string | null;
  href: string | null;
}) {
  const { colors, spacing, radii } = useTheme();
  return (
    <Entrance>
      <View
        style={{
          marginHorizontal: spacing[4],
          padding: spacing[6],
          gap: spacing[2],
          borderRadius: radii.lg,
          backgroundColor: colors.brand,
          alignItems: 'flex-start',
        }}
      >
        <Text variant="title" header tone="inherit" style={{ color: colors.onBrand }}>
          {title}
        </Text>
        {text ? (
          <Text variant="body" tone="inherit" style={{ color: colors.onBrand }}>
            {text}
          </Text>
        ) : null}
        {href ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={linkLabel ?? `See more: ${title}`}
            onPress={() => openStoreLink(href)}
            hitSlop={8}
            style={({ pressed }) => [
              styles.row,
              styles.link,
              { gap: spacing[1], opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text variant="label" tone="inherit" style={{ color: colors.onBrand }}>
              {linkLabel ?? 'See more'}
            </Text>
            <Icon name="arrow-forward" size="sm" color={colors.onBrand} />
          </Pressable>
        ) : null}
      </View>
    </Entrance>
  );
}

export function TextBlock({ title, body }: { title: string | null; body: string }) {
  const { spacing } = useTheme();
  return (
    <View style={{ paddingHorizontal: spacing[6], gap: spacing[2] }}>
      {title ? (
        <Text variant="titleSm" header align="center">
          {title}
        </Text>
      ) : null}
      <Text variant="body" tone="secondary" align="center">
        {body}
      </Text>
    </View>
  );
}

export function HomeSkeleton() {
  const { spacing, radii } = useTheme();
  return (
    <SkeletonGroup label="Loading the shop" style={{ gap: spacing[6], paddingTop: spacing[2] }}>
      <View style={{ paddingHorizontal: spacing[4] }}>
        <Skeleton height={220} radius={radii.lg} />
      </View>
      <View style={[styles.row, { paddingHorizontal: spacing[4], gap: spacing[4] }]}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={{ alignItems: 'center', gap: spacing[2] }}>
            <Skeleton width={64} height={64} radius="full" />
            <Skeleton width={52} height={12} />
          </View>
        ))}
      </View>
      <View style={{ paddingHorizontal: spacing[4], gap: spacing[3] }}>
        <Skeleton width={160} height={20} />
        <View style={[styles.row, { gap: spacing[3] }]}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ width: 148, gap: spacing[2] }}>
              <Skeleton height="auto" radius="lg" style={{ aspectRatio: 4 / 5 }} />
              <Skeleton width="80%" height={14} />
              <Skeleton width="40%" height={14} />
            </View>
          ))}
        </View>
      </View>
    </SkeletonGroup>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  hero: { minHeight: 240, overflow: 'hidden', justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(10, 12, 14, 0.45)' },
  shortcut: { width: 72, alignItems: 'center' },
  circle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  link: { minHeight: 44, marginTop: 4 },
});
