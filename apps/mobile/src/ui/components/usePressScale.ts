import { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/theme';

/**
 * A subtle press-down scale for a Pressable wrapped in an Animated.View. No movement under
 * reduced motion (the pressed colour still shows the state).
 */
export function usePressScale(scale?: number) {
  const { motion } = useTheme();
  const target = motion.reduced ? 1 : (scale ?? motion.pressScale);
  const value = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: value.value }] }));
  return {
    style,
    onPressIn: () => {
      value.value = withTiming(target, {
        duration: motion.duration.micro,
        easing: motion.easing.out,
      });
    },
    onPressOut: () => {
      value.value = withTiming(1, {
        duration: motion.duration.microExit,
        easing: motion.easing.out,
      });
    },
  };
}
