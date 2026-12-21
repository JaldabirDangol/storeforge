import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '../theme/theme';
import { selectionHaptic } from './haptics';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { usePressScale } from './usePressScale';

export interface IconButtonProps {
  icon: IconName;
  /** Required: an icon-only control needs a spoken name ("Save Blue kurta to wishlist"). */
  accessibilityLabel: string;
  onPress?: () => void;
  /**
   * `plain` (no fill), `tonal` (subtle fill), `filled` (accent), `overlay` (on top of a picture:
   * surface fill with a border, readable over any image).
   */
  variant?: 'plain' | 'tonal' | 'filled' | 'overlay';
  /** `sm` draws 36 pt but still takes a 44 pt touch area; `md` is 44 pt. */
  size?: 'sm' | 'md';
  /** For toggles (wishlist heart): announced as selected. */
  selected?: boolean;
  /** A count shown on the icon (cart, wishlist); hidden at 0. */
  badge?: number;
  disabled?: boolean;
  /** Colour of the icon; defaults by variant. */
  color?: 'textPrimary' | 'textSecondary' | 'accent' | 'danger' | 'onAccent';
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  variant = 'plain',
  size = 'md',
  selected,
  badge,
  disabled,
  color,
  haptic = false,
  style,
  testID,
}: IconButtonProps) {
  const { colors, radii } = useTheme();
  const press = usePressScale(0.92);
  const box = size === 'sm' ? 36 : 44;
  const slop = size === 'sm' ? 4 : 0;
  const fill =
    variant === 'filled'
      ? colors.accent
      : variant === 'tonal'
        ? colors.neutralSubtle
        : variant === 'overlay'
          ? colors.surface
          : 'transparent';
  const iconColor = color ?? (variant === 'filled' ? 'onAccent' : 'textPrimary');

  return (
    <Animated.View style={[press.style, style]}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled: Boolean(disabled), selected }}
        hitSlop={slop}
        disabled={disabled}
        onPress={() => {
          if (haptic) selectionHaptic();
          onPress?.();
        }}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={({ pressed }) => [
          styles.base,
          {
            width: box,
            height: box,
            borderRadius: variant === 'plain' ? radii.full : radii.md,
            backgroundColor: pressed && variant !== 'filled' ? colors.neutralSubtle : fill,
            borderWidth: variant === 'overlay' ? StyleSheet.hairlineWidth * 2 : 0,
            borderColor: colors.border,
            opacity: disabled ? 0.45 : 1,
          },
        ]}
      >
        <Icon name={icon} size={size === 'sm' ? 'sm' : 'md'} color={iconColor} />
        {badge ? (
          <View
            style={[styles.badge, { backgroundColor: colors.accent, borderColor: colors.surface }]}
            importantForAccessibility="no-hide-descendants"
          >
            <Text variant="caption" tone="onAccent" tabular>
              {badge > 99 ? '99+' : badge}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: 2,
    right: 0,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
