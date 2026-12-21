/**
 * The bar above a listing: how many products the API counted, the order, the filters with the
 * number in use, and the filters in use as chips that take themselves off.
 */
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Text, selectionHaptic, useTheme, type IconName } from '@/ui';
import { appliedFilters, type Facets, type ListingFilters } from './listing';

function ToolButton({
  icon,
  label,
  count,
  onPress,
  accessibilityLabel,
  testID,
}: {
  icon: IconName;
  label: string;
  count?: number;
  onPress: () => void;
  accessibilityLabel: string;
  testID?: string;
}) {
  const { colors, radii, spacing } = useTheme();
  const active = (count ?? 0) > 0;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={{ top: 2, bottom: 2 }}
      style={({ pressed }) => [
        styles.tool,
        {
          borderRadius: radii.md,
          paddingHorizontal: spacing[3],
          gap: spacing[1] + 2,
          borderColor: active ? colors.accent : colors.borderStrong,
          backgroundColor: pressed ? colors.surfaceSunken : colors.surface,
        },
      ]}
    >
      <Icon name={icon} size="sm" color={active ? 'accent' : 'textPrimary'} />
      <Text variant="labelSm" tone={active ? 'accent' : 'primary'} numberOfLines={1}>
        {label}
      </Text>
      {active ? (
        <View style={[styles.count, { backgroundColor: colors.accent }]}>
          <Text variant="caption" tone="onAccent" tabular>
            {count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export interface ListingToolbarProps {
  /** The API's count of matching products; null while unknown. */
  total: number | null;
  /** E.g. "similar results" for close matches. */
  totalLabel?: string;
  sortLabel: string;
  onSort: () => void;
  filterCount: number;
  /** Leave out when the listing has nothing to filter on. */
  onFilter?: () => void;
  filters: ListingFilters;
  facets: Facets | undefined;
  currency: string | undefined;
  onChangeFilters: (filters: ListingFilters) => void;
}

export function ListingToolbar({
  total,
  totalLabel,
  sortLabel,
  onSort,
  filterCount,
  onFilter,
  filters,
  facets,
  currency,
  onChangeFilters,
}: ListingToolbarProps) {
  const { colors, radii, spacing } = useTheme();
  const chips = appliedFilters(filters, facets, currency);
  const noun = totalLabel ?? (total === 1 ? 'product' : 'products');

  return (
    <View style={{ gap: spacing[3], paddingBottom: spacing[3] }}>
      <View style={[styles.row, { paddingHorizontal: spacing[4], gap: spacing[2] }]}>
        <Text
          variant="bodySm"
          tone="secondary"
          tabular
          style={styles.fill}
          accessibilityLiveRegion="polite"
          numberOfLines={1}
        >
          {total === null ? ' ' : `${total} ${noun}`}
        </Text>
        <ToolButton
          icon="swap-vertical"
          label={sortLabel}
          onPress={onSort}
          accessibilityLabel={`Sort by, ${sortLabel}`}
          testID="open-sort"
        />
        {onFilter ? (
          <ToolButton
            icon="options-outline"
            label="Filters"
            count={filterCount}
            onPress={onFilter}
            accessibilityLabel={filterCount > 0 ? `Filters, ${filterCount} in use` : 'Filters'}
            testID="open-filters"
          />
        ) : null}
      </View>
      {chips.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: spacing[4], gap: spacing[2] }}
          accessibilityLabel="Filters in use"
        >
          {chips.map((chip) => (
            <Pressable
              key={chip.key}
              accessibilityRole="button"
              accessibilityLabel={`Remove filter ${chip.label}`}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => {
                selectionHaptic();
                onChangeFilters(chip.without);
              }}
              style={({ pressed }) => [
                styles.applied,
                {
                  borderRadius: radii.full,
                  paddingStart: spacing[3],
                  paddingEnd: spacing[2],
                  gap: spacing[1],
                  backgroundColor: pressed ? colors.accentSubtle : colors.neutralSubtle,
                },
              ]}
            >
              <Text variant="labelSm">{chip.label}</Text>
              <Icon name="close" size="sm" color="textSecondary" />
            </Pressable>
          ))}
          {chips.length > 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear all filters"
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => onChangeFilters({})}
              style={[styles.applied, { paddingHorizontal: spacing[2] }]}
            >
              <Text variant="labelSm" tone="accent">
                Clear all
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  fill: { flex: 1 },
  tool: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  count: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applied: { minHeight: 36, flexDirection: 'row', alignItems: 'center' },
});
