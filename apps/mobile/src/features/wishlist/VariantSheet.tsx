/**
 * Choose a variant before adding to the bag: one row of chips per option. A value with no
 * variant in stock (given the other choices) is shown disabled. Price, compare-at price and
 * stock are the chosen variant's, as the API sent them.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { BottomSheet, Button, Chip, Price, Text, useTheme } from '@/ui';
import type { WishlistItem } from './products';

type Variant = WishlistItem['variants'][number];

export function matchVariant(item: WishlistItem, chosen: (string | null)[]): Variant | null {
  if (chosen.some((v) => v === null)) return null;
  return item.variants.find((v) => v.values.every((value, i) => value === chosen[i])) ?? null;
}

/** Whether some in-stock variant has `value` at option `index` and fits the other choices. */
function available(item: WishlistItem, chosen: (string | null)[], index: number, value: string) {
  return item.variants.some(
    (v) =>
      v.inStock &&
      v.values[index] === value &&
      v.values.every((other, i) => i === index || chosen[i] === null || chosen[i] === other),
  );
}

function initialChoice(item: WishlistItem): (string | null)[] {
  return item.options.map((o) => (o.values.length === 1 ? (o.values[0] ?? null) : null));
}

export function VariantSheet({
  item,
  visible,
  busy,
  onClose,
  onAdd,
}: {
  item: WishlistItem | null;
  visible: boolean;
  busy: boolean;
  onClose: () => void;
  onAdd: (variantId: string) => void;
}) {
  const { spacing } = useTheme();
  const [chosen, setChosen] = useState<(string | null)[]>(() => (item ? initialChoice(item) : []));

  useEffect(() => {
    if (item && visible) setChosen(initialChoice(item));
  }, [item, visible]);

  if (!item) return null;
  const hasOptions = item.options.length > 0;
  const variant = hasOptions ? matchVariant(item, chosen) : null;
  const missing = item.options.find((_, i) => chosen[i] === null);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={item.title}
      footer={
        <Button
          label={
            missing
              ? `Choose ${missing.name.toLowerCase()}`
              : variant && !variant.inStock
                ? 'Out of stock'
                : 'Add to bag'
          }
          icon="bag-add-outline"
          size="xl"
          loading={busy}
          disabled={!variant || !variant.inStock}
          onPress={() => variant && onAdd(variant.id)}
          fullWidth
          testID="variant-add"
        />
      }
    >
      <View style={{ gap: spacing[5] }}>
        <View style={{ gap: spacing[1] }} accessibilityLiveRegion="polite">
          {variant ? (
            <>
              <Price price={variant.price} compareAt={variant.compareAtPrice} size="lg" showBadge />
              <Text variant="bodySm" tone={variant.inStock ? 'secondary' : 'danger'}>
                {!variant.inStock
                  ? 'Out of stock'
                  : variant.left != null && variant.left > 0
                    ? `Only ${variant.left} left`
                    : 'In stock'}
              </Text>
            </>
          ) : (
            <Text variant="body" tone="secondary">
              Choose {item.options.map((o) => o.name.toLowerCase()).join(' and ')} to see the price.
            </Text>
          )}
        </View>
        {hasOptions
          ? item.options.map((option, index) => (
              <View key={option.name} style={{ gap: spacing[2] }}>
                <Text variant="labelSm" tone="secondary">
                  {option.name}
                  {chosen[index] ? `: ${chosen[index]}` : ''}
                </Text>
                <View
                  accessibilityRole="radiogroup"
                  accessibilityLabel={option.name}
                  style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}
                >
                  {option.values.map((value) => {
                    const selected = chosen[index] === value;
                    const ok = available(item, chosen, index, value);
                    return (
                      <Chip
                        key={value}
                        label={value}
                        selected={selected}
                        disabled={!ok && !selected}
                        accessibilityLabel={ok ? value : `${value}, out of stock`}
                        onPress={() => {
                          const next = [...chosen];
                          next[index] = selected ? null : value;
                          setChosen(next);
                        }}
                        testID={`option-${option.name}-${value}`}
                      />
                    );
                  })}
                </View>
              </View>
            ))
          : null}
      </View>
    </BottomSheet>
  );
}
