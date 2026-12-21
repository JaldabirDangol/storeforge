import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  /** Shown at the end before the chevron (a badge, a value like "English"). */
  trailing?: ReactNode;
  onPress?: () => void;
  /** Defaults to true when the row has onPress. */
  chevron?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  testID?: string;
}

/** A row in an account menu or settings list: 56 pt, icon, title, subtitle, chevron. */
export function ListRow({
  title,
  subtitle,
  icon,
  trailing,
  onPress,
  chevron,
  destructive,
  disabled,
  accessibilityHint,
  testID,
}: ListRowProps) {
  const { colors, spacing } = useTheme();
  const showChevron = chevron ?? Boolean(onPress);
  const content = (
    <>
      {icon ? (
        <Icon name={icon} size="md" color={destructive ? 'danger' : 'textSecondary'} />
      ) : null}
      <View style={styles.text}>
        <Text variant="body" tone={destructive ? 'danger' : 'primary'} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="bodySm" tone="secondary" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {showChevron ? <Icon name="chevron-forward" size="sm" color="textMuted" /> : null}
    </>
  );
  const style = [styles.row, { paddingHorizontal: spacing[4], gap: spacing[3] }];
  if (!onPress)
    return (
      <View
        style={style}
        accessible
        accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      >
        {content}
      </View>
    );
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        ...style,
        {
          backgroundColor: pressed ? colors.surfaceSunken : 'transparent',
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  text: { flex: 1, gap: 2 },
});
