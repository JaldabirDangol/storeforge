/**
 * The right side of Explore: one top-level category, its subcategories and its newest products,
 * from one small GET /store/categories/{slug}?limit=4.
 */
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { StoreImage } from '@/api';
import {
  Button,
  Divider,
  ErrorState,
  Icon,
  ProductCard,
  ProductImage,
  Skeleton,
  SkeletonGroup,
  Text,
  useTheme,
} from '@/ui';
import { Entrance } from './Entrance';
import { openCategory, openProduct } from './hooks';
import { useCategoryPreview } from './queries';

export const RAIL_WIDTH = 112;

export function CategoryPanel({
  slug,
  name,
  image,
}: {
  slug: string;
  name: string;
  image: StoreImage | null;
}) {
  const { colors, spacing, radii } = useTheme();
  const { width } = useWindowDimensions();
  const preview = useCategoryPreview(slug);
  const panelWidth = width - RAIL_WIDTH;
  const cardWidth = (panelWidth - spacing[4] * 2 - spacing[3]) / 2;
  const children = preview.data?.category.children ?? [];
  const products = preview.data?.data ?? [];
  const pictured = (image?.files.length ?? 0) > 0;

  return (
    <ScrollView
      key={slug}
      style={styles.fill}
      contentContainerStyle={{ padding: spacing[4], gap: spacing[5], paddingBottom: spacing[8] }}
      testID={`explore-panel-${slug}`}
    >
      <Entrance>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Shop all ${name}`}
          onPress={() => openCategory(slug)}
          style={({ pressed }) => [
            styles.banner,
            {
              borderRadius: radii.lg,
              backgroundColor: colors.surfaceSunken,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          {pictured ? (
            <ProductImage image={image} aspectRatio={16 / 9} recyclingKey={slug} />
          ) : null}
          <View
            style={[pictured ? styles.bannerText : styles.bannerPlain, { padding: spacing[3] }]}
          >
            <Text
              variant="titleSm"
              header
              tone={pictured ? 'inherit' : 'primary'}
              style={pictured ? styles.white : undefined}
              numberOfLines={2}
            >
              {name}
            </Text>
          </View>
        </Pressable>
      </Entrance>

      {preview.isError && !preview.data ? (
        <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />
      ) : !preview.data ? (
        <SkeletonGroup label={`Loading ${name}`} style={{ gap: spacing[3] }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={44} />
          ))}
        </SkeletonGroup>
      ) : (
        <>
          <View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Shop all ${name}, ${preview.data.total} products`}
              onPress={() => openCategory(slug)}
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Text variant="bodyStrong" style={styles.fill}>
                Shop all
              </Text>
              <Text variant="footnote" tone="muted" tabular>
                {preview.data.total}
              </Text>
              <Icon name="chevron-forward" size="sm" color="textSecondary" />
            </Pressable>
            {children.map((child) => (
              <View key={child.slug}>
                <Divider />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={child.name}
                  onPress={() => openCategory(child.slug)}
                  style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Text variant="body" style={styles.fill} numberOfLines={2}>
                    {child.name}
                  </Text>
                  <Icon name="chevron-forward" size="sm" color="textSecondary" />
                </Pressable>
              </View>
            ))}
          </View>

          {products.length > 0 ? (
            <View style={{ gap: spacing[3] }}>
              <Text variant="label" header>
                New in {name}
              </Text>
              <View style={[styles.grid, { gap: spacing[3], rowGap: spacing[4] }]}>
                {products.map((p, i) => (
                  <Entrance key={p.slug} index={i} style={{ width: cardWidth }}>
                    <ProductCard
                      product={p}
                      variant="compact"
                      width={cardWidth}
                      onPress={() => openProduct(p.slug)}
                    />
                  </Entrance>
                ))}
              </View>
              {preview.data.total > products.length ? (
                <Button
                  label={`See all ${preview.data.total}`}
                  variant="secondary"
                  size="md"
                  onPress={() => openCategory(slug)}
                />
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  banner: { overflow: 'hidden' },
  bannerText: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(10, 12, 14, 0.32)',
  },
  bannerPlain: { minHeight: 88, justifyContent: 'flex-end' },
  white: { color: '#ffffff' },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
});
