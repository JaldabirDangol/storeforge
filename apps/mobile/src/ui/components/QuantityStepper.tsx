import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/theme';
import { IconButton } from './IconButton';
import { Text } from './Text';

export interface QuantityStepperProps {
  value: number;
  /** Called with the next quantity; the API decides whether it is allowed. */
  onChange: (next: number) => void;
  min?: number;
  /** The API's limit (999 for a cart line, or `availableQuantity`). */
  max?: number;
  disabled?: boolean;
  /** The server is answering: the value shows, the buttons wait. */
  busy?: boolean;
  /** What is being counted, for screen readers ("Blue kurta, size M"). */
  itemLabel: string;
  /** Shows a remove (trash) button instead of minus at `min`. */
  onRemove?: () => void;
}

/** − n + with 44 pt targets; screen readers adjust it with swipe up and down. */
export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = 999,
  disabled,
  busy,
  itemLabel,
  onRemove,
}: QuantityStepperProps) {
  const { colors, radii } = useTheme();
  const canDown = value > min;
  const canUp = value < max;
  const atMinWithRemove = !canDown && onRemove;

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={`Quantity of ${itemLabel}`}
      accessibilityValue={{ min, max, now: value, text: String(value) }}
      accessibilityState={{ disabled: Boolean(disabled), busy: Boolean(busy) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        if (disabled || busy) return;
        if (event.nativeEvent.actionName === 'increment' && canUp) onChange(value + 1);
        if (event.nativeEvent.actionName === 'decrement' && canDown) onChange(value - 1);
      }}
      style={[styles.row, { borderRadius: radii.md, borderColor: colors.borderStrong }]}
    >
      <IconButton
        icon={atMinWithRemove ? 'trash-outline' : 'remove'}
        accessibilityLabel={
          atMinWithRemove ? `Remove ${itemLabel}` : `Decrease quantity of ${itemLabel}`
        }
        disabled={disabled || busy || (!canDown && !onRemove)}
        onPress={() => (atMinWithRemove ? onRemove?.() : onChange(value - 1))}
        haptic
      />
      <View style={styles.value} importantForAccessibility="no-hide-descendants">
        {busy ? (
          <ActivityIndicator size="small" color={colors.textSecondary} />
        ) : (
          <Text variant="bodyStrong" tabular align="center">
            {value}
          </Text>
        )}
      </View>
      <IconButton
        icon="add"
        accessibilityLabel={`Increase quantity of ${itemLabel}`}
        disabled={disabled || busy || !canUp}
        onPress={() => onChange(value + 1)}
        haptic
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  value: { minWidth: 32, alignItems: 'center' },
});
