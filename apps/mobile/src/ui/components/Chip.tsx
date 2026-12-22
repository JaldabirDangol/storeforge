import { Pressable, StyleSheet } from 'react-native';
import { useTheme } from '../theme/theme';
import { selectionHaptic } from './haptics';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  /** A count from the API (facet counts), shown after the label. */
  count?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

/** A filter chip or an option value ("M", "Blue"). Selected: accent outline and tint. */
export function Chip({
  label,
  selected = false,
  onPress,
  icon,
  count,
  disabled,
  accessibilityLabel,
  testID,
}: ChipProps) {
  const { colors, radii, spacing } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (count != null ? `${label}, ${count}` : label)}
      accessibilityState={{ selected, disabled: Boolean(disabled) }}
      disabled={disabled}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={() => {
        selectionHaptic();
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.base,
        {
          borderRadius: radii.full,
          paddingHorizontal: spacing[4],
          gap: spacing[1] + 2,
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth * 2,
          borderColor: selected ? colors.accent : colors.borderStrong,
          backgroundColor: selected
            ? colors.accentSubtle
            : pressed
              ? colors.surfaceSunken
              : colors.surface,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      {selected ? (
        <Icon name="checkmark" size="sm" color="accent" />
      ) : icon ? (
        <Icon name={icon} size="sm" />
      ) : null}
      <Text variant="labelSm" tone={selected ? 'accent' : 'primary'}>
        {label}
      </Text>
      {count != null ? (
        <Text variant="footnote" tone="muted" tabular>
          {count}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 40, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
});
