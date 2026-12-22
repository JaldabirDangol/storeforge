/**
 * One row of choices per product option. The chosen value has an accent outline and fill; a
 * value that no variant in stock has (with the choices above it) is disabled and says why.
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, selectionHaptic, useTheme } from '@/ui';
import { sortOptionValues } from '@/features/browse/listing';
import { valueState, type ProductOption, type StoreVariant } from './variants';

export interface VariantPickerProps {
  options: readonly ProductOption[];
  variants: readonly StoreVariant[];
  current: StoreVariant;
  onChoose: (at: number, value: string) => void;
}

function ValueButton({
  option,
  value,
  selected,
  state,
  onPress,
}: {
  option: string;
  value: string;
  selected: boolean;
  state: ReturnType<typeof valueState>;
  onPress: () => void;
}) {
  const { colors, radii, spacing } = useTheme();
  const disabled = state !== 'available';
  const note = state === 'soldOut' ? 'Sold out' : state === 'none' ? 'Unavailable' : null;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={note ? `${option} ${value}, ${note.toLowerCase()}` : `${option} ${value}`}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={() => {
        if (selected) return;
        selectionHaptic();
        onPress();
      }}
      testID={`variant-${option}-${value}`}
      style={({ pressed }) => [
        styles.value,
        {
          borderRadius: radii.md,
          paddingHorizontal: spacing[4],
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth * 2,
          borderColor: selected ? colors.accent : colors.borderStrong,
          borderStyle: disabled && !selected ? 'dashed' : 'solid',
          backgroundColor: selected
            ? colors.accentSubtle
            : pressed
              ? colors.surfaceSunken
              : colors.surface,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Text
        variant="labelSm"
        tone={selected ? 'accent' : disabled ? 'muted' : 'primary'}
        style={disabled ? styles.struck : undefined}
      >
        {value}
      </Text>
      {note ? (
        <Text variant="caption" tone="muted">
          {note}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function VariantPicker({ options, variants, current, onChoose }: VariantPickerProps) {
  const { spacing } = useTheme();
  if (options.length === 0 || variants.length <= 1) return null;
  return (
    <View style={{ gap: spacing[5] }}>
      {options.map((option, at) => (
        <View key={option.name} style={{ gap: spacing[2] }}>
          <Text variant="labelSm" tone="secondary">
            {option.name}:{' '}
            <Text variant="labelSm" tone="primary">
              {current.values[at] ?? ''}
            </Text>
          </Text>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={option.name}
            style={[styles.wrap, { gap: spacing[2] }]}
          >
            {sortOptionValues(option.name, option.values).map((value) => (
              <ValueButton
                key={value}
                option={option.name}
                value={value}
                selected={current.values[at] === value}
                state={valueState(variants, current, at, value)}
                onPress={() => onChoose(at, value)}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  value: {
    minHeight: 44,
    minWidth: 56,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  struck: { textDecorationLine: 'line-through' },
});
