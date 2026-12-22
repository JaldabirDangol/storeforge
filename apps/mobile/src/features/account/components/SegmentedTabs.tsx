import { Pressable, StyleSheet, View } from 'react-native';
import { Text, selectionHaptic, useTheme } from '@/ui';

export interface SegmentedTabsProps<T extends string> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
}

/** Two or three mutually exclusive choices (Email / Phone), as a native segmented control. */
export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: SegmentedTabsProps<T>) {
  const { colors, radii, spacing } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.row,
        { backgroundColor: colors.neutralSubtle, borderRadius: radii.md, padding: 3, gap: 3 },
      ]}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={`${option.label}, ${index + 1} of ${options.length}`}
            accessibilityState={{ selected }}
            onPress={() => {
              if (selected) return;
              selectionHaptic();
              onChange(option.value);
            }}
            style={[
              styles.item,
              {
                borderRadius: radii.md - 2,
                paddingHorizontal: spacing[3],
                backgroundColor: selected ? colors.surface : 'transparent',
                borderWidth: selected ? StyleSheet.hairlineWidth * 2 : 0,
                borderColor: colors.border,
              },
            ]}
          >
            <Text variant="labelSm" tone={selected ? 'primary' : 'secondary'}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  item: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
});
