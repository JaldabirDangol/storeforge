/**
 * Products for an empty bag: the API's suggestions for the cart (`GET /store/recommendations`,
 * placement `cart`), or the store's newest products (`GET /store/home` -> `latest`) when it has
 * none. Hidden when neither has anything.
 */
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { FlatList, View } from 'react-native';
import { api, unwrap, type StoreListingCard } from '@/api';
import { ProductCard, SectionHeader, Skeleton, SkeletonGroup, useTheme } from '@/ui';

interface Suggestions {
  title: string;
  products: StoreListingCard[];
}

export const bagSuggestionsKey = ['bag-suggestions'] as const;

async function fetchSuggestions(): Promise<Suggestions | null> {
  try {
    const recommended = await unwrap(
      api.GET('/api/v1/store/recommendations', { params: { query: { placement: 'cart' } } }),
    );
    const section = recommended.sections.find((s) => s.products.length > 0);
    if (section) return { title: section.title, products: section.products };
  } catch {
    // Fall back to the newest products below.
  }
  const home = await unwrap(api.GET('/api/v1/store/home'));
  return home.latest.length > 0 ? { title: 'New arrivals', products: home.latest } : null;
}

const CARD_WIDTH = 148;

export function BagSuggestions() {
  const { spacing } = useTheme();
  const query = useQuery({
    queryKey: bagSuggestionsKey,
    queryFn: fetchSuggestions,
    staleTime: 5 * 60_000,
  });

  if (query.isPending) {
    return (
      <SkeletonGroup label="Loading suggestions" style={{ gap: spacing[3] }}>
        <View style={{ paddingHorizontal: spacing[4] }}>
          <Skeleton width={160} height={22} />
        </View>
        <View style={{ flexDirection: 'row', gap: spacing[3], paddingHorizontal: spacing[4] }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ width: CARD_WIDTH, gap: spacing[2] }}>
              <Skeleton radius="lg" height="auto" style={{ aspectRatio: 4 / 5 }} />
              <Skeleton width="80%" height={14} />
              <Skeleton width="40%" height={14} />
            </View>
          ))}
        </View>
      </SkeletonGroup>
    );
  }
  const data = query.data;
  if (!data) return null;

  return (
    <View style={{ gap: spacing[3] }}>
      <SectionHeader title={data.title} />
      <FlatList
        horizontal
        data={data.products}
        keyExtractor={(p) => p.slug}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: spacing[4], gap: spacing[3] }}
        getItemLayout={(_, index) => ({
          length: CARD_WIDTH + spacing[3],
          offset: (CARD_WIDTH + spacing[3]) * index,
          index,
        })}
        renderItem={({ item, index }) => (
          <ProductCard
            product={item}
            variant="compact"
            width={CARD_WIDTH}
            priority={index < 3}
            onPress={() => router.push(`/product/${encodeURIComponent(item.slug)}`)}
          />
        )}
      />
    </View>
  );
}
