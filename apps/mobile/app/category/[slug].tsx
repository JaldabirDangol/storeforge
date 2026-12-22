/**
 * A category listing (GET /store/categories/{slug}): subcategory chips that open the next level,
 * the sort and filter sheets built from the API's facets, and a two-column grid that loads more
 * by cursor. With `kind=collection` it is a merchant collection (GET /store/collections/{slug}),
 * which the API serves as one list without filters.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isApiError } from '@/api';
import { Chip, EmptyState, ErrorState, Header, IconButton, Text, useTheme } from '@/ui';
import { ListingView } from '@/features/browse/ListingView';
import { GridSkeleton, ProductGrid } from '@/features/browse/ProductGrid';
import { openCategory } from '@/features/browse/hooks';
import { EMPTY_LISTING, type ListingState } from '@/features/browse/listing';
import { useCategoryListing, useCollection } from '@/features/browse/queries';

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

const searchButton = (
  <IconButton icon="search" accessibilityLabel="Search" onPress={() => router.push('/search')} />
);

function CategoryListing({ slug }: { slug: string }) {
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<ListingState>(EMPTY_LISTING);
  const query = useCategoryListing(slug, state);
  const category = query.data?.pages[0]?.category;

  const header = category ? (
    <View style={{ gap: spacing[3], paddingTop: spacing[2] }}>
      {category.description ? (
        <Text
          variant="bodySm"
          tone="secondary"
          style={{ paddingHorizontal: spacing[4] }}
          numberOfLines={3}
        >
          {category.description}
        </Text>
      ) : null}
      {category.parent || category.children.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: spacing[4], gap: spacing[2] }}
          accessibilityLabel="Subcategories"
        >
          {category.parent ? (
            <Chip
              icon="arrow-up"
              label={category.parent.name}
              accessibilityLabel={`Up to ${category.parent.name}`}
              onPress={() => openCategory(category.parent!.slug)}
            />
          ) : null}
          {category.children.map((child) => (
            <Chip key={child.slug} label={child.name} onPress={() => openCategory(child.slug)} />
          ))}
        </ScrollView>
      ) : null}
    </View>
  ) : null;

  const notFound = isApiError(query.error) && query.error.isNotFound;

  return (
    <View style={styles.fill}>
      <Header title={category?.name ?? ''} back right={searchButton} />
      {notFound && !query.data ? (
        <EmptyState
          icon="folder-open-outline"
          title="Category not found"
          message="It may have been removed or renamed."
          action={{ label: 'Browse categories', onPress: () => router.replace('/categories') }}
        />
      ) : (
        <ListingView
          kind="category"
          query={query}
          state={state}
          onChange={setState}
          header={header}
          bottomInset={insets.bottom}
          empty={
            <EmptyState
              icon="cube-outline"
              title="No products here yet"
              message="Check back soon, or look in another category."
              action={{ label: 'Browse categories', onPress: () => router.navigate('/categories') }}
            />
          }
        />
      )}
    </View>
  );
}

function CollectionListing({ slug }: { slug: string }) {
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const query = useCollection(slug);
  const collection = query.data?.collection;

  let body;
  if (!query.data) {
    body = query.isError ? (
      <ErrorState error={query.error} onRetry={() => void query.refetch()} />
    ) : (
      <View style={{ paddingTop: spacing[4] }}>
        <GridSkeleton count={6} />
      </View>
    );
  } else {
    body = (
      <ProductGrid
        products={query.data.data}
        bottomInset={insets.bottom}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
        testID="collection-grid"
        header={
          <View style={{ paddingHorizontal: spacing[4], paddingTop: spacing[2], gap: spacing[1] }}>
            {collection?.description ? (
              <Text variant="bodySm" tone="secondary">
                {collection.description}
              </Text>
            ) : null}
            <Text variant="bodySm" tone="secondary" tabular>
              {query.data.data.length} {query.data.data.length === 1 ? 'product' : 'products'}
            </Text>
          </View>
        }
        empty={
          <EmptyState
            icon="albums-outline"
            title="This collection is empty"
            message="Check back soon."
          />
        }
      />
    );
  }

  return (
    <View style={styles.fill}>
      <Header title={collection?.name ?? ''} back right={searchButton} />
      {body}
    </View>
  );
}

export default function CategoryScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ slug: string; kind?: string }>();
  const slug = first(params.slug);
  const isCollection = first(params.kind) === 'collection';
  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      {isCollection ? (
        <CollectionListing key={slug} slug={slug} />
      ) : (
        <CategoryListing key={slug} slug={slug} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
