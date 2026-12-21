import { Pressable, StyleSheet, View } from 'react-native';
import { formatMoney } from '../../api/money';
import type { StoreListingCard } from '../../api/types';
import { useTheme } from '../theme/theme';
import { Badge } from './Badge';
import { IconButton } from './IconButton';
import { Price } from './Price';
import { ProductImage } from './ProductImage';
import { Text } from './Text';

export type ProductCardData = Pick<
  StoreListingCard,
  | 'slug'
  | 'title'
  | 'image'
  | 'priceFrom'
  | 'priceVaries'
  | 'compareAtPrice'
  | 'inStock'
  | 'rating'
  | 'brand'
>;

export interface ProductCardProps {
  product: ProductCardData;
  onPress: () => void;
  /** `grid`: a cell of a 2-column grid. `compact`: a fixed-width card for carousels. */
  variant?: 'grid' | 'compact';
  /** Width of a compact card (default 148). */
  width?: number;
  /**
   * "Only N left", only when the API says so (a product's variant `left`); listings do not
   * carry it. Never computed in the app.
   */
  left?: number | null;
  /** The heart. Leave out to hide it. */
  wishlist?: { saved: boolean; onToggle: () => void; busy?: boolean };
  /** Load the picture first (the first row on screen). */
  priority?: boolean;
  testID?: string;
}

/** Spoken summary of a card: title, price, was price, stock. */
export function productCardLabel(product: ProductCardData, left?: number | null): string {
  const parts = [product.title];
  parts.push(`${product.priceVaries ? 'from ' : ''}${formatMoney(product.priceFrom)}`);
  if (product.compareAtPrice && product.compareAtPrice.amount > product.priceFrom.amount) {
    parts.push(`was ${formatMoney(product.compareAtPrice)}`);
  }
  if (!product.inStock) parts.push('out of stock');
  else if (left != null && left > 0) parts.push(`only ${left} left`);
  if (product.rating)
    parts.push(`rated ${product.rating.average} from ${product.rating.count} reviews`);
  return parts.join(', ');
}

export function ProductCard({
  product,
  onPress,
  variant = 'grid',
  width = 148,
  left,
  wishlist,
  priority,
  testID,
}: ProductCardProps) {
  const { colors, radii, spacing } = useTheme();
  const compact = variant === 'compact';
  const onSale =
    product.compareAtPrice != null && product.compareAtPrice.amount > product.priceFrom.amount;

  return (
    <View testID={testID} style={[compact ? { width } : styles.grid]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={productCardLabel(product, left)}
        accessibilityHint="Opens the product"
        onPress={onPress}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1, gap: spacing[2] })}
      >
        <View style={{ borderRadius: radii.lg, overflow: 'hidden' }}>
          <ProductImage image={product.image} priority={priority} recyclingKey={product.slug} />
          {!product.inStock ? (
            <Badge label="Out of stock" tone="neutral" shape="tag" style={styles.tag} />
          ) : onSale ? (
            <Badge label="Sale" tone="danger" shape="tag" style={styles.tag} />
          ) : null}
        </View>
        <View style={{ gap: 2, paddingHorizontal: 2 }}>
          {product.brand && !compact ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {product.brand}
            </Text>
          ) : null}
          <Text variant={compact ? 'bodySm' : 'body'} numberOfLines={2}>
            {product.title}
          </Text>
          <Price
            price={product.priceFrom}
            compareAt={product.compareAtPrice}
            from={product.priceVaries}
            size={compact ? 'sm' : 'md'}
          />
          {product.inStock && left != null && left > 0 ? (
            <Text variant="footnote" tone="warning">
              Only {left} left
            </Text>
          ) : null}
          {product.rating && product.rating.count > 0 ? (
            <Text variant="footnote" tone="secondary" tabular>
              <Text variant="footnote" style={{ color: colors.warning }}>
                ★{' '}
              </Text>
              {product.rating.average.toFixed(1)} ({product.rating.count})
            </Text>
          ) : null}
        </View>
      </Pressable>
      {wishlist ? (
        <IconButton
          icon={wishlist.saved ? 'heart' : 'heart-outline'}
          color={wishlist.saved ? 'danger' : 'textPrimary'}
          accessibilityLabel={
            wishlist.saved
              ? `Remove ${product.title} from wishlist`
              : `Save ${product.title} to wishlist`
          }
          selected={wishlist.saved}
          disabled={wishlist.busy}
          onPress={wishlist.onToggle}
          variant="overlay"
          size="sm"
          haptic
          style={styles.heart}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flex: 1 },
  tag: { position: 'absolute', top: 8, left: 8 },
  heart: { position: 'absolute', top: 6, right: 6 },
});
