import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '../theme/theme';
import type { ColorTokens } from '../theme/tokens';
import { tapHaptic } from './haptics';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { usePressScale } from './usePressScale';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  /** `md` 44 pt, `lg` 48 pt (primary actions), `xl` 52 pt (sticky add to bag). */
  size?: 'md' | 'lg' | 'xl';
  /** Keeps the label and adds a spinner; presses are ignored. */
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  iconPosition?: 'start' | 'end';
  fullWidth?: boolean;
  /** Defaults to true for primary and destructive. */
  haptic?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

interface Palette {
  fill: keyof ColorTokens | null;
  pressed: keyof ColorTokens | null;
  text: keyof ColorTokens;
  border: keyof ColorTokens | null;
}

const palettes: Record<ButtonVariant, Palette> = {
  primary: { fill: 'accent', pressed: 'accentHover', text: 'onAccent', border: null },
  secondary: {
    fill: 'surface',
    pressed: 'surfaceSunken',
    text: 'textPrimary',
    border: 'borderStrong',
  },
  ghost: { fill: null, pressed: 'neutralSubtle', text: 'accent', border: null },
  destructive: { fill: 'danger', pressed: 'dangerHover', text: 'onDanger', border: null },
};

const heights = { md: 44, lg: 48, xl: 52 } as const;

/**
 * One primary button per screen. Destructive actions sit behind a confirm or an undo toast.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  loading = false,
  disabled = false,
  icon,
  iconPosition = 'start',
  fullWidth = false,
  haptic,
  accessibilityLabel,
  accessibilityHint,
  style,
  testID,
}: ButtonProps) {
  const { colors, radii, spacing } = useTheme();
  const press = usePressScale();
  const palette = palettes[variant];
  const inactive = disabled || loading;
  const withHaptic = haptic ?? (variant === 'primary' || variant === 'destructive');
  const textColor = palette.text;

  const iconEl = icon ? <Icon name={icon} size="md" color={textColor} /> : null;

  return (
    <Animated.View style={[fullWidth && styles.full, press.style, style]}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: inactive, busy: loading }}
        disabled={inactive}
        onPress={() => {
          if (withHaptic) tapHaptic();
          onPress?.();
        }}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={({ pressed }) => [
          styles.base,
          {
            minHeight: heights[size],
            borderRadius: radii.md,
            paddingHorizontal: spacing[5],
            gap: spacing[2],
            backgroundColor:
              pressed && palette.pressed
                ? colors[palette.pressed]
                : palette.fill
                  ? colors[palette.fill]
                  : 'transparent',
            borderWidth: palette.border ? StyleSheet.hairlineWidth * 2 : 0,
            borderColor: palette.border ? colors[palette.border] : 'transparent',
            opacity: disabled && !loading ? 0.45 : 1,
          },
        ]}
      >
        {iconPosition === 'start' ? iconEl : null}
        <Text variant="label" tone="inherit" style={{ color: colors[textColor] }} numberOfLines={1}>
          {label}
        </Text>
        {iconPosition === 'end' ? iconEl : null}
        {loading ? (
          <View style={styles.spinner}>
            <ActivityIndicator size="small" color={colors[textColor]} />
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  full: { alignSelf: 'stretch' },
  base: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  spinner: { marginStart: 4 },
});
