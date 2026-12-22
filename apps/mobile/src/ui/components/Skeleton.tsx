import { useEffect, type ReactNode } from 'react';
import { View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/theme';

export interface SkeletonProps {
  width?: DimensionValue;
  height?: DimensionValue;
  /** Radius token or a number. */
  radius?: 'sm' | 'md' | 'lg' | 'full' | number;
  /** Shape the placeholder like what comes: e.g. `{ aspectRatio: 4 / 5 }` for a product image. */
  style?: StyleProp<ViewStyle>;
}

/**
 * A placeholder shaped like the content that is loading. It pulses gently; under reduced motion
 * it stays still. Wrap a group in `SkeletonGroup` so screen readers hear "Loading" once.
 */
export function Skeleton({ width = '100%', height = 16, radius = 'md', style }: SkeletonProps) {
  const { colors, radii, motion } = useTheme();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (motion.reduced) {
      cancelAnimation(pulse);
      pulse.value = 0;
      return;
    }
    pulse.value = withRepeat(
      withTiming(1, { duration: 900, easing: motion.easing.inOut }),
      -1,
      true,
    );
    return () => cancelAnimation(pulse);
  }, [motion.reduced, motion.easing.inOut, pulse]);

  const animated = useAnimatedStyle(() => ({ opacity: 1 - pulse.value * 0.45 }));
  const r = typeof radius === 'number' ? radius : radii[radius];

  return (
    <Animated.View
      importantForAccessibility="no-hide-descendants"
      style={[
        { width, height, borderRadius: r, backgroundColor: colors.skeleton },
        animated,
        style,
      ]}
    />
  );
}

/** Groups skeletons as one "Loading" element for screen readers. */
export function SkeletonGroup({
  children,
  label = 'Loading',
  style,
}: {
  children: ReactNode;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View accessible accessibilityLabel={label} accessibilityState={{ busy: true }} style={style}>
      {children}
    </View>
  );
}
