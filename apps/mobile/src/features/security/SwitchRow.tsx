import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { Icon, Text, useTheme, type IconName } from '@/ui';

export interface SwitchRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  /** Waiting for the phone or the server; presses are ignored. */
  busy?: boolean;
  testID?: string;
}

/**
 * A settings row with a switch, 56 pt high like ListRow. The whole row is the control (one
 * target, announced as a switch with its state).
 */
export function SwitchRow({
  title,
  subtitle,
  icon,
  value,
  onValueChange,
  disabled = false,
  busy = false,
  testID,
}: SwitchRowProps) {
  const { colors, spacing } = useTheme();
  const inactive = disabled || busy;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      accessibilityState={{ checked: value, disabled: inactive, busy }}
      disabled={inactive}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [
        styles.row,
        {
          paddingHorizontal: spacing[4],
          gap: spacing[3],
          backgroundColor: pressed ? colors.surfaceSunken : 'transparent',
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      {icon ? <Icon name={icon} size="md" color="textSecondary" /> : null}
      <View style={styles.text}>
        <Text variant="body">{title}</Text>
        {subtitle ? (
          <Text variant="bodySm" tone="secondary">
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={inactive}
        trackColor={{ true: colors.accent, false: colors.borderStrong }}
        thumbColor={colors.surface}
        ios_backgroundColor={colors.borderStrong}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  text: { flex: 1, gap: 2 },
});
