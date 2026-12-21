/**
 * A horizontal carousel of product cards under a section header. `size` varies the treatment so
 * consecutive sections do not look the same: `sm` (148 pt cards) or `lg` (about 60 % of the
 * screen, for a collection). Snaps card by card.
 */
import { useCallback } from 'react';
import { FlatList, View, useWindowDimensions, type ListRenderItem } from 'react-native';
import type { StoreListingCard } from '@/api';
import { ProductCard, SectionHeader, useTheme } from '@/ui';
import { Entrance } from './Entrance';
import { openProduct, useCardWishlist } from './hooks';

export interface ProductRailProps {
  title: string;
  subtitle?: string;
  products: readonly StoreListingCard[];
  size?: 'sm' | 'lg';
  action?: { label: string; onPress: () => void; accessibilityLabel?: string };
  testID?: string;
}

export function ProductRail({
  title,
  subtitle,
  products,
  size = 'sm',
  action,
  testID,
}: ProductRailProps) {
  const { spacing } = useTheme();
  const { width } = useWindowDimensions();
  const wishlistFor = useCardWishlist();
  const cardWidth = size === 'lg' ? Math.round(Math.min(280, width * 0.62)) : 148;
  const gap = spacing[3];

  const renderItem: ListRenderItem<StoreListingCard> = useCallback(
    ({ item, index }) => (
      <Entrance index={index} from="left">
        <ProductCard
          product={item}
          variant="compact"
          width={cardWidth}
          onPress={() => openProduct(item.slug)}
          wishlist={size === 'lg' ? wishlistFor(item.slug) : undefined}
        />
      </Entrance>
    ),
    [cardWidth, size, wishlistFor],
  );

  if (products.length === 0) return null;
  return (
    <View testID={testID} style={{ gap: spacing[3] }}>
      <SectionHeader title={title} subtitle={subtitle} action={action} />
      <FlatList
        horizontal
        data={products}
        keyExtractor={(item) => item.slug}
        renderItem={renderItem}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: spacing[4], gap }}
        snapToInterval={cardWidth + gap}
        decelerationRate="fast"
        initialNumToRender={4}
        accessibilityLabel={title}
      />
    </View>
  );
}
