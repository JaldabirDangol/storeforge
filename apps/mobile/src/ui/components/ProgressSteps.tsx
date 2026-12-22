import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/theme';
import { Icon } from './Icon';
import { Text } from './Text';

export interface ProgressStepsProps {
  steps: string[];
  /** Index of the step in progress. */
  current: number;
}

/** Checkout progress: "Delivery · Payment · Review", done steps ticked. */
export function ProgressSteps({ steps, current }: ProgressStepsProps) {
  const { colors, spacing } = useTheme();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${current + 1} of ${steps.length}: ${steps[current] ?? ''}`}
      accessibilityValue={{ min: 1, max: steps.length, now: current + 1 }}
      style={[styles.row, { paddingHorizontal: spacing[4], gap: spacing[2] }]}
    >
      {steps.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <View key={label} style={[styles.step, { gap: spacing[1] + 2 }]}>
            <View
              style={[
                styles.bar,
                { backgroundColor: done || active ? colors.accent : colors.border },
              ]}
            />
            <View style={styles.labelRow}>
              {done ? <Icon name="checkmark" size="sm" color="accent" /> : null}
              <Text
                variant="caption"
                tone={active ? 'primary' : done ? 'accent' : 'muted'}
                numberOfLines={1}
              >
                {label}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  step: { flex: 1 },
  bar: { height: 3, borderRadius: 2 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});
