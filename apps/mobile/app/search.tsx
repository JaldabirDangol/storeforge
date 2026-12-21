/**
 * Search: a focused field; while typing, the API's suggestions (debounced); with nothing typed,
 * recent searches (kept on this device) and the store's popular searches. Submitting shows the
 * results of GET /store/search in the listing grid with the same sort and filter sheets, a note
 * when the API answered with close matches, and suggestions when nothing matched.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState, Icon, IconButton, Text, useTheme } from '@/ui';
import { ListingView } from '@/features/browse/ListingView';
import { ProductRail } from '@/features/browse/ProductRail';
import { SearchField } from '@/features/browse/SearchField';
import { SearchSuggestions } from '@/features/browse/SearchSuggestions';
import { openCategory, openProduct, useDebounced } from '@/features/browse/hooks';
import { EMPTY_LISTING, type ListingState } from '@/features/browse/listing';
import {
  useRecommendations,
  useSearchResults,
  useSearchSuggestions,
} from '@/features/browse/queries';
import { recentSearches, useRecentSearches } from '@/features/browse/recent-searches';

/** How long typing must pause before suggestions are asked for. */
const SUGGEST_DELAY_MS = 250;

function NoResults({ q }: { q: string }) {
  const { spacing } = useTheme();
  const recommended = useRecommendations('search');
  return (
    <View style={{ gap: spacing[6] }}>
      <EmptyState
        icon="search-outline"
        title={`No results for “${q}”`}
        message="Check the spelling, or try a shorter or more general word."
      />
      {(recommended.data?.sections ?? []).map((list) => (
        <ProductRail key={list.strategy} title={list.title} products={list.products} />
      ))}
    </View>
  );
}

export default function SearchScreen() {
  const { colors, spacing, radii } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ q?: string }>();
  const initial = (Array.isArray(params.q) ? params.q[0] : params.q)?.trim().slice(0, 100) ?? '';

  const [text, setText] = useState(initial);
  const [q, setQ] = useState(initial);
  const [editing, setEditing] = useState(initial.length === 0);
  const [state, setState] = useState<ListingState>(EMPTY_LISTING);

  const typed = text.trim();
  const settled = useDebounced(typed, SUGGEST_DELAY_MS);
  const suggestions = useSearchSuggestions(settled, editing && settled.length > 0);
  const popular = useSearchSuggestions('', editing && typed.length === 0);
  const recent = useRecentSearches();
  const results = useSearchResults(q, state);
  const page = results.data?.pages[0];

  const submit = (term: string) => {
    const words = term.trim().slice(0, 100);
    if (!words) return;
    Keyboard.dismiss();
    recentSearches.add(words);
    setText(words);
    if (words !== q) setState((s) => ({ sort: s.sort, filters: {} }));
    setQ(words);
    setEditing(false);
  };

  const closeMatches = page?.closeMatches ?? false;
  const noun = page?.total === 1 ? 'result' : 'results';

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <View
        style={[
          styles.bar,
          { paddingHorizontal: spacing[2], paddingVertical: spacing[2], gap: spacing[1] },
        ]}
      >
        <IconButton icon="chevron-back" accessibilityLabel="Back" onPress={() => router.back()} />
        <SearchField
          value={text}
          autoFocus={initial.length === 0}
          onChangeText={(next) => {
            setText(next);
            setEditing(true);
          }}
          onFocus={() => {
            if (q) setEditing(true);
          }}
          onSubmitEditing={() => submit(text)}
          testID="search-input"
        />
        <View style={{ width: spacing[2] }} />
      </View>

      {editing ? (
        <SearchSuggestions
          text={typed}
          suggestions={typed ? suggestions.data : undefined}
          recent={recent}
          popular={popular.data?.queries ?? []}
          onSearch={submit}
          onCategory={(slug) => {
            Keyboard.dismiss();
            openCategory(slug);
          }}
          onProduct={(slug) => {
            Keyboard.dismiss();
            openProduct(slug);
          }}
        />
      ) : (
        <ListingView
          kind="search"
          query={results}
          state={state}
          onChange={setState}
          bottomInset={insets.bottom}
          totalLabel={closeMatches ? `similar ${noun}` : noun}
          header={
            closeMatches ? (
              <View
                accessibilityRole="text"
                style={[
                  styles.notice,
                  {
                    backgroundColor: colors.infoSubtle,
                    borderRadius: radii.md,
                    marginHorizontal: spacing[4],
                    padding: spacing[3],
                    gap: spacing[2],
                  },
                ]}
                testID="close-matches"
              >
                <Icon name="information-circle-outline" size="sm" color="info" />
                <Text variant="footnote" style={styles.fill}>
                  No exact matches for “{q}”. Showing close matches.
                </Text>
              </View>
            ) : null
          }
          empty={<NoResults q={q} />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center' },
  notice: { flexDirection: 'row', alignItems: 'center' },
});
