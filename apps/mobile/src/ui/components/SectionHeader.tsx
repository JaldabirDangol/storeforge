import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/theme';
import { Icon } from './Icon';
import { Text } from './Text';

export interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  /** "See all" link on the right. */
  action?: { label: string; onPress: () => void; accessibilityLabel?: string };
}

export function SectionHeader({ title, subtitle, action }: SectionHeaderProps) {
  const { spacing } = useTheme();
  return (
    <View style={[styles.row, { paddingHorizontal: spacing[4], gap: spacing[3] }]}>
      <View style={styles.text}>
        <Text variant="titleSm" header>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="bodySm" tone="secondary">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {action ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={action.accessibilityLabel ?? `${action.label}: ${title}`}
          onPress={action.onPress}
          hitSlop={8}
          style={({ pressed }) => [styles.action, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text variant="labelSm" tone="accent">
            {action.label}
          </Text>
          <Icon name="chevron-forward" size="sm" color="accent" />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  text: { flex: 1, gap: 2 },
  action: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 2 },
});
