import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Icon, Text, useTheme } from '@/ui';

/** "You are offline" above content shown read only from the last good answer. */
export function OfflineBanner({ message }: { message: string }) {
  const { colors, spacing, radii, motion } = useTheme();
  return (
    <Animated.View
      entering={FadeIn.duration(motion.reduced ? motion.duration.reduced : motion.duration.small)}
      exiting={FadeOut.duration(motion.duration.smallExit)}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.row,
        {
          backgroundColor: colors.warningSubtle,
          borderRadius: radii.md,
          padding: spacing[3],
          gap: spacing[3],
          marginHorizontal: spacing[4],
        },
      ]}
    >
      <Icon name="cloud-offline-outline" size="md" color="warning" />
      <View style={styles.text}>
        <Text variant="labelSm">You are offline</Text>
        <Text variant="footnote" tone="secondary">
          {message}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  text: { flex: 1, gap: 2 },
});
