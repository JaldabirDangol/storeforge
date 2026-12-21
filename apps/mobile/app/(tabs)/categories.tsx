/**
 * Explore: the store's top-level categories (with pictures, from GET /store/home) in a rail on
 * the left; the chosen one's subcategories and newest products on the right. Every row opens
 * category/[slug], whose subcategory chips go deeper. The API has no endpoint that lists the
 * whole tree at once, so each category's children come from its own page.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  EmptyState,
  ErrorState,
  Skeleton,
  SkeletonGroup,
  Text,
  selectionHaptic,
  useTheme,
} from '@/ui';
import { CategoryPanel, RAIL_WIDTH } from '@/features/browse/CategoryPanel';
import { OfflineNotice } from '@/features/browse/ListingView';
import { SearchEntry } from '@/features/browse/SearchField';
import { useHome } from '@/features/browse/queries';
import { useIsOffline } from '@/state/network';

export default function ExploreScreen() {
  const { colors, spacing, radii } = useTheme();
  const insets = useSafeAreaInsets();
  const home = useHome();
  const offline = useIsOffline();
  const categories = home.data?.categories ?? [];
  const [selected, setSelected] = useState<string | null>(null);
  const current = categories.find((c) => c.slug === selected) ?? categories[0];

  let body;
  if (!home.data) {
    body = home.isError ? (
      <ErrorState error={home.error} onRetry={() => void home.refetch()} />
    ) : (
      <SkeletonGroup label="Loading categories" style={[styles.row, styles.fill]}>
        <View style={{ width: RAIL_WIDTH, padding: spacing[3], gap: spacing[3] }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} height={40} />
          ))}
        </View>
        <View style={[styles.fill, { padding: spacing[4], gap: spacing[3] }]}>
          <Skeleton height={140} radius="lg" />
          <Skeleton height={44} />
          <Skeleton height={44} />
        </View>
      </SkeletonGroup>
    );
  } else if (!current) {
    body = (
      <EmptyState
        icon="grid-outline"
        title="No categories yet"
        message="Search to find what the shop has."
        action={{ label: 'Search products', onPress: () => router.push('/search') }}
      />
    );
  } else {
    body = (
      <View style={[styles.row, styles.fill]}>
        <ScrollView
          style={{ width: RAIL_WIDTH, flexGrow: 0, backgroundColor: colors.surfaceSunken }}
          contentContainerStyle={{ paddingVertical: spacing[2] }}
          accessibilityRole="tablist"
          accessibilityLabel="Categories"
        >
          {categories.map((c) => {
            const active = c.slug === current.slug;
            return (
              <Pressable
                key={c.slug}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={c.name}
                onPress={() => {
                  if (!active) selectionHaptic();
                  setSelected(c.slug);
                }}
                testID={`explore-rail-${c.slug}`}
                style={({ pressed }) => [
                  styles.railItem,
                  {
                    paddingHorizontal: spacing[3],
                    backgroundColor: active
                      ? colors.bg
                      : pressed
                        ? colors.neutralSubtle
                        : 'transparent',
                  },
                ]}
              >
                {active ? (
                  <View
                    style={[
                      styles.marker,
                      { backgroundColor: colors.accent, borderRadius: radii.sm },
                    ]}
                  />
                ) : null}
                <Text
                  variant={active ? 'labelSm' : 'bodySm'}
                  tone={active ? 'accent' : 'secondary'}
                  numberOfLines={3}
                >
                  {c.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <CategoryPanel slug={current.slug} name={current.name} image={current.image} />
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <View style={{ paddingTop: spacing[2], paddingBottom: spacing[3], gap: spacing[3] }}>
        <Text variant="titleLg" header style={{ paddingHorizontal: spacing[4] }}>
          Explore
        </Text>
        <SearchEntry />
        {offline && home.data ? <OfflineNotice /> : null}
      </View>
      <View
        style={[
          styles.fill,
          { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
        ]}
      >
        {body}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row' },
  railItem: { minHeight: 56, justifyContent: 'center', paddingVertical: 10 },
  marker: { position: 'absolute', left: 0, top: 12, bottom: 12, width: 3 },
});
