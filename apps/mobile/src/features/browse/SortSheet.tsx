import { Pressable, StyleSheet, View } from 'react-native';
import { BottomSheet, Icon, Text, selectionHaptic, useTheme } from '@/ui';
import type { SortOption, SortValue } from './listing';

export interface SortSheetProps {
  visible: boolean;
  onClose: () => void;
  options: readonly SortOption[];
  /** Undefined: the first option (the API's default). */
  value: SortValue | undefined;
  onChange: (value: SortValue | undefined) => void;
}

/** The orders the API offers, one tap each; the sheet closes on a choice. */
export function SortSheet({ visible, onClose, options, value, onChange }: SortSheetProps) {
  const { colors, spacing, radii } = useTheme();
  const current = value ?? options[0]?.value;
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Sort by" testID="sort-sheet">
      <View accessibilityRole="radiogroup" style={{ gap: spacing[1] }}>
        {options.map((option, i) => {
          const selected = option.value === current;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={option.label}
              onPress={() => {
                selectionHaptic();
                // The first order is the API's default, so it is not sent.
                onChange(i === 0 ? undefined : option.value);
                onClose();
              }}
              style={({ pressed }) => [
                styles.row,
                {
                  paddingHorizontal: spacing[3],
                  borderRadius: radii.md,
                  backgroundColor: selected
                    ? colors.accentSubtle
                    : pressed
                      ? colors.surfaceSunken
                      : 'transparent',
                },
              ]}
            >
              <Text
                variant={selected ? 'bodyStrong' : 'body'}
                tone={selected ? 'accent' : 'primary'}
              >
                {option.label}
              </Text>
              {selected ? <Icon name="checkmark" color="accent" /> : null}
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
