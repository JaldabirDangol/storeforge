import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { useTheme } from '../theme/theme';
import type { ColorTokens } from '../theme/tokens';

export interface SpinnerProps {
  color?: keyof ColorTokens;
  size?: 'small' | 'large';
  /** Shows only when work takes longer than this (ms), so fast answers do not flash. */
  delay?: number;
  accessibilityLabel?: string;
}

export function Spinner({
  color = 'textSecondary',
  size = 'small',
  delay,
  accessibilityLabel,
}: SpinnerProps) {
  const { colors, motion } = useTheme();
  const wait = delay ?? motion.duration.spinnerDelay;
  const [shown, setShown] = useState(wait === 0);
  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setShown(true), wait);
    return () => clearTimeout(timer);
  }, [wait]);
  if (!shown) return null;
  return (
    <ActivityIndicator
      size={size}
      color={colors[color]}
      accessibilityLabel={accessibilityLabel ?? 'Loading'}
    />
  );
}
