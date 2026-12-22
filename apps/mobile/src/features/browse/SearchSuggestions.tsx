/**
 * What the search screen shows while the shopper types: recent searches (this device) and the
 * store's popular searches when the field is empty; the API's suggested searches, categories and
 * products as they type.
 */
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { formatMoney, type StoreSearchSuggestions } from '@/api';
import { Chip, Divider, Icon, IconButton, Text, useTheme, type IconName } from '@/ui';
import { recentSearches } from './recent-searches';

function Row({
  icon,
  title,
  detail,
  onPress,
  accessibilityLabel,
  testID,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  onPress: () => void;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const { spacing, colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (detail ? `${title}, ${detail}` : title)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          paddingHorizontal: spacing[4],
          gap: spacing[3],
          backgroundColor: pressed ? colors.surfaceSunken : 'transparent',
        },
      ]}
    >
      <Icon name={icon} size="md" color="textSecondary" />
      <Text variant="body" style={styles.fill} numberOfLines={1}>
        {title}
      </Text>
      {detail ? (
        <Text variant="bodySm" tone="secondary" tabular>
          {detail}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Heading({
  title,
  action,
}: {
  title: string;
  action?: { label: string; onPress: () => void };
}) {
  const { spacing } = useTheme();
  return (
    <View style={[styles.heading, { paddingHorizontal: spacing[4], paddingTop: spacing[5] }]}>
      <Text variant="label" header style={styles.fill}>
        {title}
      </Text>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={10}>
          <Text variant="labelSm" tone="accent">
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export interface SearchSuggestionsProps {
  /** What is typed (trimmed). */
  text: string;
  suggestions: StoreSearchSuggestions | undefined;
  recent: readonly string[];
  /** The store's popular searches (suggest with no words). */
  popular: readonly string[];
  onSearch: (term: string) => void;
  onCategory: (slug: string) => void;
  onProduct: (slug: string) => void;
}

export function SearchSuggestions({
  text,
  suggestions,
  recent,
  popular,
  onSearch,
  onCategory,
  onProduct,
}: SearchSuggestionsProps) {
  const { spacing } = useTheme();

  if (!text) {
    return (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        testID="search-idle"
      >
        {recent.length > 0 ? (
          <>
            <Heading
              title="Recent searches"
              action={{ label: 'Clear', onPress: () => recentSearches.clear() }}
            />
            {recent.map((term) => (
              <View key={term} style={styles.recent}>
                <View style={styles.fill}>
                  <Row icon="time-outline" title={term} onPress={() => onSearch(term)} />
                </View>
                <IconButton
                  icon="close"
                  color="textSecondary"
                  accessibilityLabel={`Remove ${term} from recent searches`}
                  onPress={() => recentSearches.remove(term)}
                  style={{ marginEnd: spacing[2] }}
                />
              </View>
            ))}
          </>
        ) : null}
        {popular.length > 0 ? (
          <>
            <Heading title="Popular searches" />
            <View style={[styles.wrap, { padding: spacing[4], gap: spacing[2] }]}>
              {popular.map((term) => (
                <Chip key={term} label={term} icon="trending-up" onPress={() => onSearch(term)} />
              ))}
            </View>
          </>
        ) : null}
        {recent.length === 0 && popular.length === 0 ? (
          <View style={{ padding: spacing[8], gap: spacing[2] }}>
            <Text variant="body" tone="secondary" align="center">
              Search by product name, brand or category.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    );
  }

  const queries = suggestions?.queries ?? [];
  const categories = suggestions?.categories ?? [];
  const products = suggestions?.products ?? [];
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      testID="search-suggestions"
    >
      <Row
        icon="search"
        title={`Search for “${text}”`}
        accessibilityLabel={`Search for ${text}`}
        onPress={() => onSearch(text)}
      />
      {queries
        .filter((q) => q.toLowerCase() !== text.toLowerCase())
        .map((q) => (
          <Row
            key={`q:${q}`}
            icon="search-outline"
            title={q}
            onPress={() => onSearch(q)}
            testID={`suggest-query-${q}`}
          />
        ))}
      {categories.length > 0 ? (
        <>
          <Divider style={{ marginVertical: spacing[2] }} />
          {categories.map((c) => (
            <Row
              key={`c:${c.slug}`}
              icon="folder-outline"
              title={c.name}
              accessibilityLabel={`Category ${c.name}`}
              onPress={() => onCategory(c.slug)}
            />
          ))}
        </>
      ) : null}
      {products.length > 0 ? (
        <>
          <Divider style={{ marginVertical: spacing[2] }} />
          {products.map((p) => (
            <Row
              key={`p:${p.slug}`}
              icon="pricetag-outline"
              title={p.title}
              detail={formatMoney(p.priceFrom)}
              onPress={() => onProduct(p.slug)}
              testID={`suggest-product-${p.slug}`}
            />
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center' },
  heading: { flexDirection: 'row', alignItems: 'center', minHeight: 32, paddingBottom: 4 },
  recent: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
