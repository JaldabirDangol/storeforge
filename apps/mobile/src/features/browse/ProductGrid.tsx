/**
 * A virtualised two-column grid of product cards (FlatList), with the wishlist heart, infinite
 * scroll and pull to refresh. Cards keep the 4:5 picture, so rows line up while pictures load.
 */
import { useCallback, type ReactElement } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  View,
  useWindowDimensions,
  type ListRenderItem,
} from 'react-native';
import type { StoreListingCard } from '@/api';
import { ProductCard, Skeleton, SkeletonGroup, useTheme } from '@/ui';
import { Entrance } from './Entrance';
import { openProduct, useCardWishlist } from './hooks';

export interface ProductGridProps {
  products: readonly StoreListingCard[];
  header?: ReactElement | null;
  /** Shown instead of the grid when there are no products. */
  empty?: ReactElement | null;
  hasMore?: boolean;
  loadingMore?: boolean;
  onEndReached?: () => void;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Space under the last row (tab bar, safe area). */
  bottomInset?: number;
  /** Dims the grid while a new filter's answer is on its way. */
  stale?: boolean;
  testID?: string;
}

const ANIMATED = 8;

export function ProductGrid({
  products,
  header,
  empty,
  hasMore,
  loadingMore,
  onEndReached,
  refreshing = false,
  onRefresh,
  bottomInset = 0,
  stale,
  testID,
}: ProductGridProps) {
  const { spacing, colors } = useTheme();
  const { width } = useWindowDimensions();
  const cellWidth = (width - spacing[4] * 2 - spacing[3]) / 2;
  const wishlistFor = useCardWishlist();

  const renderItem: ListRenderItem<StoreListingCard> = useCallback(
    ({ item, index }) => {
      const card = (
        <ProductCard
          product={item}
          onPress={() => openProduct(item.slug)}
          wishlist={wishlistFor(item.slug)}
          priority={index < 4}
          testID={`product-${item.slug}`}
        />
      );
      return (
        <View style={{ width: cellWidth }}>
          {index < ANIMATED ? <Entrance index={index}>{card}</Entrance> : card}
        </View>
      );
    },
    [wishlistFor, cellWidth],
  );

  return (
    <FlatList
      testID={testID}
      data={products}
      keyExtractor={(item) => item.slug}
      renderItem={renderItem}
      numColumns={2}
      columnWrapperStyle={{ gap: spacing[3], paddingHorizontal: spacing[4] }}
      contentContainerStyle={{ gap: spacing[6], paddingBottom: bottomInset + spacing[6] }}
      style={stale ? styles.stale : undefined}
      ListHeaderComponent={header ?? undefined}
      ListEmptyComponent={empty ?? undefined}
      ListFooterComponent={
        loadingMore ? (
          <View style={styles.footer} accessible accessibilityLabel="Loading more products">
            <ActivityIndicator color={colors.textSecondary} />
          </View>
        ) : undefined
      }
      onEndReached={hasMore && !loadingMore ? onEndReached : undefined}
      onEndReachedThreshold={0.6}
      initialNumToRender={6}
      maxToRenderPerBatch={8}
      windowSize={7}
      removeClippedSubviews
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textSecondary}
            colors={[colors.accent]}
          />
        ) : undefined
      }
    />
  );
}

/** Placeholder grid shaped like the cards that are coming. */
export function GridSkeleton({ count = 4 }: { count?: number }) {
  const { spacing } = useTheme();
  return (
    <SkeletonGroup
      label="Loading products"
      style={[styles.skeletonGrid, { paddingHorizontal: spacing[4], gap: spacing[3] }]}
    >
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.skeletonCell, { gap: spacing[2], marginBottom: spacing[4] }]}>
          <Skeleton radius="lg" style={{ aspectRatio: 4 / 5 }} height="auto" />
          <Skeleton width="85%" height={16} />
          <Skeleton width="45%" height={16} />
        </View>
      ))}
    </SkeletonGroup>
  );
}

const styles = StyleSheet.create({
  footer: { paddingVertical: 24, alignItems: 'center' },
  stale: { opacity: 0.6 },
  skeletonGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  skeletonCell: { width: '48%', flexGrow: 1 },
});
