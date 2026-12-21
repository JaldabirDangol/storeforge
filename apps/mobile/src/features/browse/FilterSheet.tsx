/**
 * The filters of a listing in one bottom sheet, built only from the API's facets: availability,
 * subcategories (with the API's counts), brands, option values and a price range. Choices are a
 * draft until "Show results"; reopening starts from the filters in use. "Reset" clears them.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatMoney } from '@/api';
import { BottomSheet, Button, Chip, Divider, Text, TextField, useTheme } from '@/ui';
import {
  cleanFilters,
  filterCount,
  optionKey,
  parsePriceInput,
  priceInputText,
  sortOptionValues,
  toggleIn,
  type Facets,
  type ListingFilters,
} from './listing';

export interface FilterSheetProps {
  visible: boolean;
  onClose: () => void;
  facets: Facets;
  value: ListingFilters;
  onApply: (filters: ListingFilters) => void;
  /** For the price fields; the listing's currency. */
  currency: string | undefined;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const { spacing } = useTheme();
  return (
    <View style={{ gap: spacing[3], paddingVertical: spacing[4] }}>
      <Text variant="label" header>
        {title}
      </Text>
      <View style={[styles.wrap, { gap: spacing[2] }]}>{children}</View>
    </View>
  );
}

export function FilterSheet({
  visible,
  onClose,
  facets,
  value,
  onApply,
  currency,
}: FilterSheetProps) {
  const { spacing } = useTheme();
  const [draft, setDraft] = useState<ListingFilters>(value);
  const [minText, setMinText] = useState('');
  const [maxText, setMaxText] = useState('');

  // Each opening starts from the filters in use.
  useEffect(() => {
    if (!visible) return;
    setDraft(value);
    setMinText(currency ? priceInputText(value.minPrice, currency) : '');
    setMaxText(currency ? priceInputText(value.maxPrice, currency) : '');
  }, [visible]);

  const min = currency ? parsePriceInput(minText, currency) : undefined;
  const max = currency ? parsePriceInput(maxText, currency) : undefined;
  const minInvalid = minText.trim() !== '' && min === undefined;
  const maxInvalid = maxText.trim() !== '' && max === undefined;
  const rangeInvalid = min !== undefined && max !== undefined && min > max;
  const next = cleanFilters({ ...draft, minPrice: min, maxPrice: max });
  const count = filterCount(next);

  const toggle = (key: 'category' | 'brand' | 'option', item: string) =>
    setDraft((d) => ({ ...d, [key]: toggleIn(d[key], item) }));

  const reset = () => {
    setDraft({});
    setMinText('');
    setMaxText('');
  };

  const footer = (
    <View style={[styles.row, { gap: spacing[3] }]}>
      <Button
        label="Reset"
        variant="secondary"
        onPress={reset}
        disabled={count === 0}
        style={styles.fill}
        testID="filters-reset"
      />
      <Button
        label={count > 0 ? `Show results (${count})` : 'Show results'}
        accessibilityLabel={
          count > 0 ? `Show results with ${count} ${count === 1 ? 'filter' : 'filters'}` : undefined
        }
        onPress={() => onApply(next)}
        disabled={minInvalid || maxInvalid || rangeInvalid}
        style={styles.grow}
        testID="filters-apply"
      />
    </View>
  );

  const priceRange = facets.price;
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Filters"
      footer={footer}
      testID="filter-sheet"
    >
      <Group title="Availability">
        <Chip
          label="In stock"
          selected={Boolean(draft.inStock)}
          onPress={() => setDraft((d) => ({ ...d, inStock: !d.inStock }))}
        />
        {facets.onSale || draft.onSale ? (
          <Chip
            label="On sale"
            selected={Boolean(draft.onSale)}
            onPress={() => setDraft((d) => ({ ...d, onSale: !d.onSale }))}
          />
        ) : null}
      </Group>

      {facets.categories.length > 0 ? (
        <>
          <Divider />
          <Group title="Category">
            {facets.categories.map((c) => (
              <Chip
                key={c.slug}
                label={c.name}
                count={c.count}
                selected={draft.category?.includes(c.slug) ?? false}
                onPress={() => toggle('category', c.slug)}
              />
            ))}
          </Group>
        </>
      ) : null}

      {facets.brands.length > 0 ? (
        <>
          <Divider />
          <Group title="Brand">
            {facets.brands.map((brand) => (
              <Chip
                key={brand}
                label={brand}
                selected={draft.brand?.includes(brand) ?? false}
                onPress={() => toggle('brand', brand)}
              />
            ))}
          </Group>
        </>
      ) : null}

      {facets.options.map((option) => (
        <View key={option.name}>
          <Divider />
          <Group title={option.name}>
            {sortOptionValues(option.name, option.values).map((v) => {
              const key = optionKey(option.name, v);
              return (
                <Chip
                  key={key}
                  label={v}
                  accessibilityLabel={`${option.name} ${v}`}
                  selected={draft.option?.includes(key) ?? false}
                  onPress={() => toggle('option', key)}
                />
              );
            })}
          </Group>
        </View>
      ))}

      {priceRange && currency ? (
        <>
          <Divider />
          <View style={{ gap: spacing[3], paddingVertical: spacing[4] }}>
            <View style={[styles.row, styles.between]}>
              <Text variant="label" header>
                Price
              </Text>
              <Text variant="footnote" tone="secondary" tabular>
                {formatMoney(priceRange.min)} – {formatMoney(priceRange.max)}
              </Text>
            </View>
            <View style={[styles.row, { gap: spacing[3] }]}>
              <View style={styles.fill}>
                <TextField
                  label="Min"
                  value={minText}
                  onChangeText={setMinText}
                  keyboardType="decimal-pad"
                  inputMode="decimal"
                  placeholder={priceInputText(priceRange.min.amount, currency)}
                  error={minInvalid ? 'Enter a number' : null}
                  returnKeyType="done"
                  testID="filters-min"
                />
              </View>
              <View style={styles.fill}>
                <TextField
                  label="Max"
                  value={maxText}
                  onChangeText={setMaxText}
                  keyboardType="decimal-pad"
                  inputMode="decimal"
                  placeholder={priceInputText(priceRange.max.amount, currency)}
                  error={
                    maxInvalid ? 'Enter a number' : rangeInvalid ? 'Must be at least the min' : null
                  }
                  returnKeyType="done"
                  testID="filters-max"
                />
              </View>
            </View>
          </View>
        </>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  between: { justifyContent: 'space-between', alignItems: 'center' },
  fill: { flex: 1 },
  grow: { flex: 2 },
});
