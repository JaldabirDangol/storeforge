import { View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Icon, Text, useTheme } from '@/ui';

/** A quiet strip that says the screen shows what was last loaded and cannot change it now. */
export function OfflineBanner({
  message = 'You are offline. Showing what was last loaded.',
}: {
  message?: string;
}) {
  const { colors, spacing, radii, motion } = useTheme();
  return (
    <Animated.View
      entering={motion.reduced ? undefined : FadeIn.duration(motion.duration.small)}
      exiting={motion.reduced ? undefined : FadeOut.duration(motion.duration.smallExit)}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{
        marginHorizontal: spacing[4],
        marginVertical: spacing[2],
        padding: spacing[3],
        borderRadius: radii.md,
        backgroundColor: colors.warningSubtle,
        flexDirection: 'row',
        gap: spacing[2],
        alignItems: 'center',
      }}
    >
      <Icon name="cloud-offline-outline" size="sm" color="warning" />
      <View style={{ flex: 1 }}>
        <Text variant="bodySm">{message}</Text>
      </View>
    </Animated.View>
  );
}
