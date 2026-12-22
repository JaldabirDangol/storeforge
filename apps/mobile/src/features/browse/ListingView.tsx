/**
 * A category or search listing: toolbar, sort and filter sheets, the infinite grid, and every
 * state (skeleton, empty, filtered empty, error with retry, offline). The screen owns the state
 * (order and filters) so it survives the sheets opening and closing.
 */
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { useMemo, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { StoreCategoryPage, StoreSearchPage } from '@/api';
import { useIsOffline } from '@/state/network';
import { useSession } from '@/state/session';
import { EmptyState, ErrorState, Icon, Text, useTheme } from '@/ui';
import { FilterSheet } from './FilterSheet';
import { GridSkeleton, ProductGrid } from './ProductGrid';
import { SortSheet } from './SortSheet';
import { ListingToolbar } from './ListingToolbar';
import {
  filterCount,
  listingCurrency,
  sortsFor,
  type ListingFilters,
  type ListingState,
} from './listing';

type Page = StoreCategoryPage | StoreSearchPage;

export interface ListingViewProps {
  kind: 'category' | 'search';
  query: UseInfiniteQueryResult<InfiniteData<Page>>;
  state: ListingState;
  onChange: (state: ListingState) => void;
  /** Above the toolbar (subcategories, a notice). */
  header?: ReactElement | null;
  /** When there are no products and no filters are in use. */
  empty: ReactElement;
  /** E.g. "similar results" when the API answered with close matches. */
  totalLabel?: string;
  bottomInset?: number;
}

export function OfflineNotice() {
  const { colors, radii, spacing } = useTheme();
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.notice,
        {
          backgroundColor: colors.warningSubtle,
          borderRadius: radii.md,
          marginHorizontal: spacing[4],
          padding: spacing[3],
          gap: spacing[2],
        },
      ]}
    >
      <Icon name="cloud-offline-outline" size="sm" color="warning" />
      <Text variant="footnote" style={styles.fill}>
        You are offline. Showing what was already loaded.
      </Text>
    </View>
  );
}

export function ListingView({
  kind,
  query,
  state,
  onChange,
  header,
  empty,
  totalLabel,
  bottomInset = 0,
}: ListingViewProps) {
  const { colors, elevation, radii, spacing } = useTheme();
  const { isSignedIn } = useSession();
  const offline = useIsOffline();
  const [sheet, setSheet] = useState<'sort' | 'filter' | null>(null);

  const pages = query.data?.pages;
  const first = pages?.[0];
  const products = useMemo(() => pages?.flatMap((p) => p.data) ?? [], [pages]);
  const facets = first?.facets;
  const currency = listingCurrency(facets, products[0]);
  const count = filterCount(state.filters);
  const sorts = sortsFor(kind, isSignedIn);
  const sortLabel = sorts.find((s) => s.value === state.sort)?.label ?? sorts[0]?.label ?? 'Sort';
  const setFilters = (filters: ListingFilters) => onChange({ ...state, filters });

  if (!first) {
    if (query.isError) {
      return (
        <View style={styles.fill}>
          {header}
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </View>
      );
    }
    return (
      <View style={[styles.fill, { gap: spacing[4] }]}>
        {header}
        <GridSkeleton count={6} />
      </View>
    );
  }

  const listHeader = (
    <View style={{ gap: spacing[3] }}>
      {header}
      {offline ? <OfflineNotice /> : null}
      <ListingToolbar
        total={first.total}
        totalLabel={totalLabel}
        sortLabel={sortLabel}
        onSort={() => setSheet('sort')}
        filterCount={count}
        onFilter={() => setSheet('filter')}
        filters={state.filters}
        facets={facets}
        currency={currency}
        onChangeFilters={setFilters}
      />
    </View>
  );

  const emptyView =
    count > 0 ? (
      <EmptyState
        icon="options-outline"
        title="No products match these filters"
        message="Change or reset the filters to see more."
        action={{ label: 'Reset filters', onPress: () => setFilters({}) }}
      />
    ) : (
      empty
    );

  return (
    <View style={styles.fill}>
      <ProductGrid
        products={products}
        header={listHeader}
        empty={emptyView}
        hasMore={query.hasNextPage}
        loadingMore={query.isFetchingNextPage}
        onEndReached={() => {
          if (!offline) void query.fetchNextPage();
        }}
        refreshing={query.isRefetching && !query.isFetchingNextPage && !query.isPlaceholderData}
        onRefresh={() => void query.refetch()}
        stale={query.isPlaceholderData}
        bottomInset={bottomInset}
        testID={`${kind}-grid`}
      />
      {query.isFetchNextPageError ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void query.fetchNextPage()}
          style={[
            styles.retry,
            elevation.raised,
            {
              bottom: bottomInset + spacing[4],
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.full,
              paddingHorizontal: spacing[4],
            },
          ]}
        >
          <Text variant="labelSm" tone="accent">
            Could not load more. Tap to try again.
          </Text>
        </Pressable>
      ) : null}
      <SortSheet
        visible={sheet === 'sort'}
        onClose={() => setSheet(null)}
        options={sorts}
        value={state.sort}
        onChange={(sort) => onChange({ ...state, sort })}
      />
      {facets ? (
        <FilterSheet
          visible={sheet === 'filter'}
          onClose={() => setSheet(null)}
          facets={facets}
          value={state.filters}
          currency={currency}
          onApply={(filters) => {
            setSheet(null);
            setFilters(filters);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  notice: { flexDirection: 'row', alignItems: 'center' },
  retry: {
    position: 'absolute',
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
