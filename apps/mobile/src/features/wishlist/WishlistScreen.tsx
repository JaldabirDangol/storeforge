/**
 * The Wishlist tab: the saved products as a two-column grid, with price and stock as the API sends
 * them now. Remove (with undo) and add to bag (a variant sheet when there is a choice). Signed in
 * the list is the account's; as a guest it is on this phone. Offline it shows the last copy,
 * read only.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { isApiError } from '@/api';
import { useAddToCart, useAddToWishlist, useRemoveFromWishlist, useWishlist } from '@/data';
import {
  Button,
  EmptyState,
  ErrorState,
  Header,
  LargeTitle,
  ProductCard,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  notifyHaptic,
  useCollapsingHeader,
  useTheme,
  useToast,
} from '@/ui';
import { OfflineBanner } from '../account/components/OfflineBanner';
import { formatDateTime } from '../orders/status';
import { cardData, useWishlistProducts, type WishlistEntry, type WishlistItem } from './products';
import { VariantSheet } from './VariantSheet';

const GAP = 12;

export function addToBagMessage(error: unknown): string {
  if (isApiError(error) && error.isNetwork) return 'No connection. It was not added to your bag.';
  if (isApiError(error) && error.status === 409) {
    return error.detail ?? 'There is not enough in stock to add it now.';
  }
  return 'It could not be added to your bag. Try again.';
}

export function WishlistScreen() {
  const { spacing, motion } = useTheme();
  const { width } = useWindowDimensions();
  const toast = useToast();
  const wishlist = useWishlist();
  const { entries, savedAt, refetchAll } = useWishlistProducts(wishlist.slugs);
  const remove = useRemoveFromWishlist();
  const add = useAddToWishlist();
  const addToCart = useAddToCart();
  const { scrollY, onScroll } = useCollapsingHeader();
  const [choosing, setChoosing] = useState<WishlistItem | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  const offline = wishlist.isOffline;
  // Offline, an account's list cannot change; a guest's list is on the phone and still can.
  const readOnly = offline && wishlist.source === 'account';
  const cellWidth = (width - spacing[4] * 2 - GAP) / 2;

  async function removeItem(slug: string, title: string) {
    try {
      await remove.mutateAsync(slug);
      toast.show({
        message: `${title} removed from your wishlist`,
        action: { label: 'Undo', onPress: () => add.mutate(slug) },
      });
    } catch {
      toast.show({ message: 'It could not be removed. Try again.', tone: 'danger' });
    }
  }

  async function addVariant(variantId: string, title: string) {
    setAdding(variantId);
    try {
      await addToCart.mutateAsync({ variantId });
      notifyHaptic('success');
      setSheetOpen(false);
      toast.show({
        message: `${title} added to your bag`,
        tone: 'success',
        action: { label: 'View bag', onPress: () => router.navigate('/cart') },
      });
    } catch (error) {
      toast.show({ message: addToBagMessage(error), tone: 'danger' });
    } finally {
      setAdding(null);
    }
  }

  function onAdd(item: WishlistItem) {
    const only = item.variants.length === 1 ? item.variants[0] : undefined;
    if (only) void addVariant(only.id, item.title);
    else {
      setChoosing(item);
      setSheetOpen(true);
    }
  }

  const subtitle =
    wishlist.count > 0
      ? `${wishlist.count} saved${wishlist.source === 'device' ? ' on this phone' : ''}`
      : undefined;
  const header = <Header variant="large" title="Wishlist" scrollY={scrollY} />;

  if (wishlist.isLoading) {
    return (
      <Screen header={header}>
        <LargeTitle title="Wishlist" />
        <GridSkeleton count={4} cellWidth={cellWidth} />
      </Screen>
    );
  }
  if (wishlist.error && wishlist.count === 0) {
    return (
      <Screen header={header}>
        <ErrorState error={wishlist.error} onRetry={wishlist.refetch} />
      </Screen>
    );
  }

  return (
    <Screen header={header}>
      <Animated.FlatList
        data={entries}
        keyExtractor={(entry) => entry.slug}
        numColumns={2}
        onScroll={onScroll}
        scrollEventThrottle={16}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{
          paddingHorizontal: spacing[4],
          gap: spacing[5],
          paddingBottom: spacing[10],
          flexGrow: 1,
        }}
        itemLayoutAnimation={
          motion.reduced ? undefined : LinearTransition.duration(motion.duration.small)
        }
        ListHeaderComponent={
          <View style={{ marginHorizontal: -spacing[4], gap: spacing[2] }}>
            <LargeTitle title="Wishlist" subtitle={subtitle} />
            {offline ? (
              <OfflineBanner
                message={
                  savedAt > 0
                    ? `You are offline. Prices and stock are as of ${formatDateTime(new Date(savedAt).toISOString())}.`
                    : 'You are offline. Prices and stock may have changed.'
                }
              />
            ) : null}
            {wishlist.source === 'device' && wishlist.count > 0 ? (
              <View style={{ paddingHorizontal: spacing[4] }}>
                <Text variant="bodySm" tone="secondary">
                  Saved on this phone. Sign in to keep your wishlist on your account.
                </Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item: entry, index }) => (
          <Animated.View
            style={{ width: cellWidth }}
            entering={
              motion.reduced || index > 5
                ? undefined
                : FadeIn.duration(motion.duration.small).delay(index * 40)
            }
            exiting={motion.reduced ? undefined : FadeOut.duration(motion.duration.smallExit)}
          >
            <Cell
              entry={entry}
              readOnly={readOnly}
              offline={offline}
              adding={adding !== null && entry.item?.variants.some((v) => v.id === adding) === true}
              onRemove={(title) => void removeItem(entry.slug, title)}
              onAdd={onAdd}
            />
          </Animated.View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="heart-outline"
            title="Your wishlist is empty"
            message="Tap the heart on a product to save it here for later."
            action={{ label: 'Start shopping', onPress: () => router.navigate('/') }}
          />
        }
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={() => {
              wishlist.refetch();
              refetchAll();
            }}
          />
        }
      />
      <VariantSheet
        item={choosing}
        visible={sheetOpen}
        busy={adding !== null}
        onClose={() => setSheetOpen(false)}
        onAdd={(variantId) => choosing && void addVariant(variantId, choosing.title)}
      />
    </Screen>
  );
}

function Cell({
  entry,
  readOnly,
  offline,
  adding,
  onRemove,
  onAdd,
}: {
  entry: WishlistEntry;
  readOnly: boolean;
  offline: boolean;
  adding: boolean;
  onRemove: (title: string) => void;
  onAdd: (item: WishlistItem) => void;
}) {
  const { spacing, colors, radii } = useTheme();
  const { item } = entry;
  if (item === undefined) {
    if (entry.error) {
      return (
        <View style={{ gap: spacing[2] }}>
          <View
            style={{
              aspectRatio: 4 / 5,
              borderRadius: radii.lg,
              backgroundColor: colors.surfaceSunken,
              alignItems: 'center',
              justifyContent: 'center',
              padding: spacing[3],
            }}
          >
            <Text variant="bodySm" tone="secondary" align="center">
              This product could not be loaded.
            </Text>
          </View>
          <Button
            label="Try again"
            variant="secondary"
            size="md"
            onPress={entry.refetch}
            fullWidth
          />
        </View>
      );
    }
    return <CellSkeleton />;
  }
  const card = item ? cardData(item) : null;
  if (!item || !card) {
    return (
      <View style={{ gap: spacing[2] }} testID={`wishlist-gone-${entry.slug}`}>
        <View
          style={{
            aspectRatio: 4 / 5,
            borderRadius: radii.lg,
            backgroundColor: colors.surfaceSunken,
            alignItems: 'center',
            justifyContent: 'center',
            padding: spacing[3],
          }}
        >
          <Text variant="bodySm" tone="secondary" align="center">
            No longer available
          </Text>
        </View>
        <Button
          label="Remove"
          variant="secondary"
          size="md"
          disabled={readOnly}
          onPress={() => onRemove('This product')}
          fullWidth
        />
      </View>
    );
  }
  const single = item.variants.length === 1;
  const left = single ? item.variants[0]?.left : null;
  return (
    <View style={{ gap: spacing[2] }} testID={`wishlist-${item.slug}`}>
      <ProductCard
        product={card}
        left={left}
        onPress={() => router.push(`/product/${encodeURIComponent(item.slug)}`)}
        wishlist={{ saved: true, onToggle: () => onRemove(item.title), busy: readOnly }}
      />
      <Button
        label={!card.inStock ? 'Out of stock' : single ? 'Add to bag' : 'Choose options'}
        accessibilityLabel={
          !card.inStock
            ? `${item.title} is out of stock`
            : single
              ? `Add ${item.title} to your bag`
              : `Choose options for ${item.title}`
        }
        variant="secondary"
        size="md"
        icon={card.inStock ? 'bag-add-outline' : undefined}
        loading={adding}
        disabled={!card.inStock || offline}
        onPress={() => onAdd(item)}
        fullWidth
      />
    </View>
  );
}

function CellSkeleton() {
  const { spacing } = useTheme();
  const { width } = useWindowDimensions();
  const cellWidth = (width - spacing[4] * 2 - GAP) / 2;
  return (
    <View style={{ gap: spacing[2] }}>
      <Skeleton radius="lg" height={(cellWidth * 5) / 4} />
      <Skeleton width="80%" height={16} />
      <Skeleton width="40%" height={16} />
      <Skeleton height={44} />
    </View>
  );
}

function GridSkeleton({ count, cellWidth }: { count: number; cellWidth: number }) {
  const { spacing } = useTheme();
  return (
    <SkeletonGroup
      label="Loading your wishlist"
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: spacing[4] }}
    >
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ width: cellWidth }}>
          <CellSkeleton />
        </View>
      ))}
    </SkeletonGroup>
  );
}
