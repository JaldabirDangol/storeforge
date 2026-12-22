import type { ReactNode } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '../theme/theme';
import { usePressScale } from './usePressScale';

export interface PressableCardProps {
  children: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Spoken name of the whole card ("Blue kurta, Rs 2,400"). */
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** `surface` with a border (default), `plain` with no fill or border. */
  appearance?: 'surface' | 'plain';
  padded?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

/** A tappable unit (an order, an address, a product): one target with one spoken label. */
export function PressableCard({
  children,
  onPress,
  onLongPress,
  accessibilityLabel,
  accessibilityHint,
  appearance = 'surface',
  padded = true,
  disabled,
  style,
  contentStyle,
  testID,
}: PressableCardProps) {
  const { colors, radii, spacing } = useTheme();
  const press = usePressScale(0.98);
  return (
    <Animated.View style={[press.style, style]}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: Boolean(disabled) }}
        disabled={disabled}
        onPress={onPress}
        onLongPress={onLongPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={({ pressed }) => [
          {
            borderRadius: radii.lg,
            overflow: 'hidden',
            padding: padded ? spacing[4] : 0,
          },
          appearance === 'surface' && {
            backgroundColor: pressed ? colors.surfaceSunken : colors.surface,
            borderWidth: StyleSheet.hairlineWidth * 2,
            borderColor: colors.border,
          },
          appearance === 'plain' && pressed && { opacity: 0.85 },
          contentStyle,
        ]}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}
