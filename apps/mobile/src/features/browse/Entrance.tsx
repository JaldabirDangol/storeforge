import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInRight } from 'react-native-reanimated';
import { useTheme } from '@/ui';

export interface EntranceProps {
  children: ReactNode;
  /** Position in a list: later items start a little later (capped, so long lists stay quick). */
  index?: number;
  /** `up` for grids and sections, `left` for carousels. */
  from?: 'up' | 'left';
  style?: StyleProp<ViewStyle>;
}

const STEP = 45;
const MAX_STAGGER = 6;

/**
 * Fades content in as it first appears (220 ms ease-out, opacity and a short slide). Under
 * reduced motion it is a 100 ms fade with no movement.
 */
export function Entrance({ children, index = 0, from = 'up', style }: EntranceProps) {
  const { motion } = useTheme();
  const delay = Math.min(index, MAX_STAGGER) * STEP;
  const entering = motion.reduced
    ? FadeIn.duration(motion.duration.reduced)
    : (from === 'left' ? FadeInRight : FadeInDown).duration(motion.duration.small).delay(delay);
  return (
    <Animated.View entering={entering} style={style}>
      {children}
    </Animated.View>
  );
}
