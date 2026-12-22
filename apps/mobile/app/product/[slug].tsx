/**
 * Product detail (GET /store/products/{slug}): the gallery with a full-screen pinch-zoom viewer,
 * then name, rating, price, stock, variant choices, delivery, description, specifications,
 * reviews and similar products, and a purchase bar that stays at the bottom. Price, compare-at
 * price and stock follow the chosen variant, exactly as the API sent them for it.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isApiError } from '@/api';
import { env } from '@/config/env';
import { useCart, useStorefront, useWishlist } from '@/data';
import {
  EmptyState,
  ErrorState,
  HEADER_HEIGHT,
  Header,
  IconButton,
  Price,
  Skeleton,
  SkeletonGroup,
  Text,
  useCollapsingHeader,
  useTheme,
  useToastBottomInset,
} from '@/ui';
import { ProductRail } from '@/features/browse/ProductRail';
import { openCategory, useCardWishlist } from '@/features/browse/hooks';
import { openStoreLink } from '@/features/browse/links';
import { useRecommendations } from '@/features/browse/queries';
import { Gallery } from '@/features/product/Gallery';
import {
  DeliveryInfo,
  Expandable,
  Reviews,
  Specifications,
  Stars,
} from '@/features/product/ProductDetails';
import { PurchaseBar } from '@/features/product/PurchaseBar';
import { VariantPicker } from '@/features/product/VariantPicker';
import { useProduct } from '@/features/product/queries';
import { useAddToBag } from '@/features/product/useAddToBag';
import { initialVariant, pickVariant, stockText } from '@/features/product/variants';

const DEFAULT_MAX = 99;

function ProductSkeleton() {
  const { spacing } = useTheme();
  const { width } = useWindowDimensions();
  return (
    <SkeletonGroup label="Loading the product">
      <Skeleton width={width} height={(width * 5) / 4} radius={0} />
      <View style={{ padding: spacing[4], gap: spacing[3] }}>
        <Skeleton width="40%" height={14} />
        <Skeleton width="85%" height={28} />
        <Skeleton width="30%" height={24} />
        <Skeleton height={44} />
      </View>
    </SkeletonGroup>
  );
}

export default function ProductScreen() {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ slug: string }>();
  const slug = (Array.isArray(params.slug) ? params.slug[0] : params.slug) ?? '';
  const query = useProduct(slug);
  const product = query.data;
  const storefront = useStorefront();
  const { itemCount } = useCart();
  const wishlist = useWishlist();
  const cardWishlist = useCardWishlist();
  const heart = cardWishlist(slug);
  const recommended = useRecommendations('product', slug, Boolean(product));
  const { addToBag, buyNow, pending } = useAddToBag();
  const { scrollY, onScroll } = useCollapsingHeader();
  const scroll = useRef<Animated.ScrollView>(null);
  const reviewsY = useRef(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [barHeight, setBarHeight] = useState(140);
  useToastBottomInset(product ? barHeight : 0);

  const variant = useMemo(() => {
    if (!product) return undefined;
    return product.variants.find((v) => v.id === selectedId) ?? initialVariant(product.variants);
  }, [product, selectedId]);

  const maxQuantity = variant?.left != null && variant.left > 0 ? variant.left : DEFAULT_MAX;
  useEffect(() => {
    setQuantity((q) => Math.min(q, maxQuantity));
  }, [maxQuantity]);

  const galleryHeight = (width * 5) / 4;
  const solidAfter = Math.max(80, galleryHeight - HEADER_HEIGHT - insets.top);
  const saved = wishlist.has(slug);

  const share = () => {
    if (!product) return;
    const url = `${env.storeUrl}/p/${encodeURIComponent(product.slug)}`;
    void Share.share({ title: product.title, message: `${product.title}\n${url}`, url }).catch(
      () => undefined,
    );
  };

  const headerRight = (
    <>
      {product ? (
        <IconButton
          icon="share-outline"
          variant="overlay"
          accessibilityLabel="Share"
          onPress={share}
        />
      ) : null}
      <IconButton
        icon="bag-outline"
        variant="overlay"
        accessibilityLabel={
          itemCount > 0 ? `Bag, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}` : 'Bag'
        }
        badge={itemCount}
        onPress={() => router.navigate('/cart')}
      />
    </>
  );

  if (!product || !variant) {
    const notFound = isApiError(query.error) && query.error.isNotFound;
    return (
      <View style={[styles.fill, { backgroundColor: colors.bg }]}>
        {query.isError ? (
          <>
            <Header back right={headerRight} />
            {notFound ? (
              <EmptyState
                icon="pricetag-outline"
                title="This product is not available"
                message="It may have been removed or is no longer sold."
                action={{ label: 'Keep shopping', onPress: () => router.navigate('/') }}
              />
            ) : (
              <ErrorState error={query.error} onRetry={() => void query.refetch()} />
            )}
          </>
        ) : product && !variant ? (
          <>
            <Header back title={product.title} />
            <EmptyState icon="pricetag-outline" title="This product cannot be bought right now" />
          </>
        ) : (
          <>
            <ProductSkeleton />
            <Header variant="transparent" back right={headerRight} />
          </>
        )}
      </View>
    );
  }

  const stock = stockText(variant);
  const onSale =
    variant.compareAtPrice != null &&
    variant.compareAtPrice.currency === variant.price.currency &&
    variant.compareAtPrice.amount > variant.price.amount;
  const trail = product.category
    ? [product.category.parent, product.category].filter((c) => c !== null)
    : [];
  const summary = product.reviews.summary;
  const returnsUrl = storefront.data?.returnsUrl ?? null;

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <Animated.ScrollView
        ref={scroll}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: barHeight + spacing[6] }}
        testID="product-scroll"
      >
        <Gallery product={product} onSale={onSale} />

        <View style={{ padding: spacing[4], gap: spacing[5] }}>
          <View style={{ gap: spacing[2] }}>
            {product.brand || trail.length > 0 ? (
              <View style={[styles.row, styles.wrap, { gap: spacing[1] }]}>
                {product.brand ? (
                  <Text variant="labelSm" tone="secondary">
                    {product.brand}
                    {trail.length > 0 ? ' · ' : ''}
                  </Text>
                ) : null}
                {trail.map((c, i) => (
                  <Pressable
                    key={c.slug}
                    accessibilityRole="link"
                    accessibilityLabel={`Category ${c.name}`}
                    onPress={() => openCategory(c.slug)}
                    hitSlop={{ top: 12, bottom: 12 }}
                  >
                    <Text variant="labelSm" tone="accent">
                      {c.name}
                      {i < trail.length - 1 ? ' ›' : ''}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Text variant="titleLg" header testID="product-title">
              {product.title}
            </Text>
            {summary ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Rated ${summary.average} out of 5, ${summary.count} ${
                  summary.count === 1 ? 'review' : 'reviews'
                }. Show reviews`}
                onPress={() =>
                  scroll.current?.scrollTo({ y: reviewsY.current - 80, animated: true })
                }
                style={[styles.row, { gap: spacing[2], minHeight: 32 }]}
              >
                <Stars value={summary.average} />
                <Text variant="footnote" tone="secondary" tabular>
                  {summary.average.toFixed(1)} · {summary.count}{' '}
                  {summary.count === 1 ? 'review' : 'reviews'}
                </Text>
              </Pressable>
            ) : null}
            <View testID="product-price">
              <Price price={variant.price} compareAt={variant.compareAtPrice} size="lg" showBadge />
            </View>
            <Text variant="bodySm" tone={stock.tone} testID="product-stock">
              {stock.text}
            </Text>
          </View>

          <VariantPicker
            options={product.options}
            variants={product.variants}
            current={variant}
            onChoose={(at, value) =>
              setSelectedId(pickVariant(product.variants, variant, at, value).id)
            }
          />

          <DeliveryInfo zones={product.delivery} />

          {product.description || product.specifications.length > 0 || returnsUrl ? (
            <View>
              {product.description ? (
                <Expandable title="Description" initiallyOpen={product.description.length < 400}>
                  <Text variant="body" tone="secondary" selectable>
                    {product.description}
                  </Text>
                </Expandable>
              ) : null}
              {product.specifications.length > 0 ? (
                <Expandable title="Specifications">
                  <Specifications specs={product.specifications} />
                </Expandable>
              ) : null}
              {returnsUrl ? (
                <Expandable title="Returns">
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => openStoreLink(returnsUrl)}
                    style={styles.linkRow}
                  >
                    <Text variant="body" tone="accent">
                      Read the returns policy
                    </Text>
                  </Pressable>
                </Expandable>
              ) : null}
            </View>
          ) : null}

          {summary ? (
            <View onLayout={(e) => (reviewsY.current = e.nativeEvent.layout.y + galleryHeight)}>
              <Reviews reviews={product.reviews} />
            </View>
          ) : null}
        </View>

        <View style={{ gap: spacing[8], paddingTop: spacing[2] }}>
          {product.related.length > 0 ? (
            <ProductRail
              title="Similar products"
              products={product.related}
              action={
                product.category
                  ? { label: 'See all', onPress: () => openCategory(product.category!.slug) }
                  : undefined
              }
              testID="related"
            />
          ) : null}
          {(recommended.data?.sections ?? []).map((list) => (
            <ProductRail key={list.strategy} title={list.title} products={list.products} />
          ))}
        </View>
      </Animated.ScrollView>

      <Header
        variant="transparent"
        back
        right={headerRight}
        title={product.title}
        scrollY={scrollY}
        solidAfter={solidAfter}
      />

      <PurchaseBar
        title={product.title}
        price={variant.price}
        compareAt={variant.compareAtPrice}
        stock={stock}
        canBuy={variant.inStock}
        quantity={quantity}
        maxQuantity={maxQuantity}
        onQuantity={setQuantity}
        saved={saved}
        wishlistBusy={heart.busy}
        onWishlist={heart.onToggle}
        pending={pending}
        onAdd={() => void addToBag(variant.id, quantity)}
        onBuy={() => void buyNow(variant.id, quantity)}
        onHeight={setBarHeight}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  linkRow: { minHeight: 44, justifyContent: 'center' },
});
