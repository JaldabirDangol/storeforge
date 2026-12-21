/**
 * Home: the store's brand, a search entry that stays at the top while scrolling, the promo line,
 * then the sections the merchant arranged (GET /store/home) in their order, each with its own
 * treatment, and the recommendation lists (GET /store/recommendations?placement=home) when the
 * API has any. Pull to refresh reloads all three.
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Fragment, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mediaUrl, type StoreHome } from '@/api';
import { useStorefront } from '@/data';
import { useIsOffline } from '@/state/network';
import { EmptyState, ErrorState, Text, useTheme } from '@/ui';
import {
  Banner,
  CategoryShortcuts,
  Hero,
  HomeSkeleton,
  PromoStrip,
  SpotlightGrid,
  TextBlock,
} from '@/features/browse/HomeSections';
import { OfflineNotice } from '@/features/browse/ListingView';
import { ProductRail } from '@/features/browse/ProductRail';
import { SearchEntry } from '@/features/browse/SearchField';
import { openCategory } from '@/features/browse/hooks';
import { useHome, useRecommendations } from '@/features/browse/queries';

type Section = StoreHome['sections'][number];

function BrandHeader({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const logo = mediaUrl(logoUrl);
  return (
    <View
      style={[
        styles.brand,
        {
          paddingTop: insets.top + spacing[2],
          paddingHorizontal: spacing[4],
          paddingBottom: spacing[2],
        },
      ]}
    >
      {logo ? (
        <Image
          source={{ uri: logo }}
          style={styles.logo}
          contentFit="contain"
          contentPosition="left"
          accessible
          accessibilityRole="header"
          accessibilityLabel={name}
        />
      ) : (
        <Text variant="title" header numberOfLines={1}>
          {name}
        </Text>
      )}
    </View>
  );
}

export default function HomeScreen() {
  const { colors, spacing } = useTheme();
  const storefront = useStorefront();
  const home = useHome();
  const offline = useIsOffline();
  const data = home.data;
  const hasProducts = (data?.latest.length ?? 0) > 0;
  const recommendations = useRecommendations('home', undefined, hasProducts);
  const [refreshing, setRefreshing] = useState(false);
  const storeName = storefront.data?.name ?? '';

  const refresh = async () => {
    setRefreshing(true);
    await Promise.allSettled([home.refetch(), storefront.refetch(), recommendations.refetch()]);
    setRefreshing(false);
  };

  const categories = data?.categories ?? [];
  const shortcuts = (title?: string | null) => (
    <CategoryShortcuts
      title={title}
      categories={categories}
      onSeeAll={() => router.navigate('/categories')}
    />
  );

  function render(section: Section): ReactNode {
    switch (section.type) {
      case 'hero': {
        const first = categories[0];
        return (
          <Hero
            title={section.title ?? storeName}
            text={
              section.text ??
              (hasProducts
                ? 'See what is new in the shop.'
                : 'New arrivals will appear here once the shop adds its first products.')
            }
            image={data?.latest.find((p) => p.image)?.image ?? null}
            cta={
              hasProducts && first
                ? { label: `Shop ${first.name}`, onPress: () => openCategory(first.slug) }
                : undefined
            }
          />
        );
      }
      case 'categories':
        return shortcuts(section.title);
      case 'latest':
        return (
          <ProductRail
            title={section.title ?? 'New arrivals'}
            products={data?.latest ?? []}
            testID="home-latest"
          />
        );
      case 'products':
        return (
          <SpotlightGrid
            title={section.title ?? section.category.name}
            products={section.products}
            onSeeAll={() => openCategory(section.category.slug)}
          />
        );
      case 'collection':
        return (
          <ProductRail
            title={section.title ?? section.collection.name}
            products={section.products}
            size="lg"
            action={{
              label: 'See all',
              onPress: () => openCategory(section.collection.slug, 'collection'),
            }}
            testID={`home-collection-${section.collection.slug}`}
          />
        );
      case 'banner':
        return (
          <Banner
            title={section.title}
            text={section.text}
            linkLabel={section.linkLabel}
            href={section.href}
          />
        );
      case 'text':
        return <TextBlock title={section.title} body={section.body} />;
    }
  }

  let body: ReactNode;
  if (!data) {
    body = home.isError ? (
      <View style={styles.state}>
        <ErrorState error={home.error} onRetry={() => void home.refetch()} />
      </View>
    ) : (
      <HomeSkeleton />
    );
  } else {
    const sections = data.sections;
    const hasShortcuts = sections.some((s) => s.type === 'categories');
    const heroAt = sections.findIndex((s) => s.type === 'hero');
    body = (
      <View style={{ gap: spacing[8] }}>
        {heroAt === -1 && !hasShortcuts ? shortcuts() : null}
        {sections.map((section, i) => (
          <Fragment key={section.id}>
            {render(section)}
            {/* Shortcuts sit right under the hero when the merchant did not place them. */}
            {i === heroAt && !hasShortcuts ? shortcuts() : null}
          </Fragment>
        ))}
        {hasProducts
          ? (recommendations.data?.sections ?? []).map((list, i) => (
              <ProductRail
                key={list.strategy}
                title={list.title}
                products={list.products}
                size={i % 2 === 1 ? 'lg' : 'sm'}
                testID={`home-recommended-${list.strategy}`}
              />
            ))
          : null}
        {hasProducts ? null : (
          <EmptyState
            icon="storefront-outline"
            title="No products yet"
            message="This shop is getting ready. Check back soon, or contact the shop for orders in the meantime."
          />
        )}
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <BrandHeader name={storeName} logoUrl={storefront.data?.logoUrl ?? null} />
      <ScrollView
        style={styles.fill}
        contentContainerStyle={{ paddingBottom: spacing[8] }}
        stickyHeaderIndices={[0]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.textSecondary}
            colors={[colors.accent]}
          />
        }
        testID="home-scroll"
      >
        <View style={{ backgroundColor: colors.bg, paddingBottom: spacing[3] }}>
          <SearchEntry />
        </View>
        <View style={{ gap: spacing[4] }}>
          {offline && data ? <OfflineNotice /> : null}
          {storefront.data?.promo ? <PromoStrip text={storefront.data.promo} /> : null}
          {body}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  logo: { height: 32, width: 160 },
  state: { minHeight: 420 },
});
