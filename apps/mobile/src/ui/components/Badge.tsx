import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/theme';
import type { ColorTokens } from '../theme/tokens';
import { Text } from './Text';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const tones: Record<BadgeTone, { bg: keyof ColorTokens; fg: keyof ColorTokens }> = {
  neutral: { bg: 'neutralSubtle', fg: 'textSecondary' },
  accent: { bg: 'accentSubtle', fg: 'accent' },
  success: { bg: 'successSubtle', fg: 'success' },
  warning: { bg: 'warningSubtle', fg: 'warning' },
  danger: { bg: 'dangerSubtle', fg: 'danger' },
  info: { bg: 'infoSubtle', fg: 'info' },
};

export interface BadgeProps {
  /** Always a word: status is never shown by colour alone. */
  label: string;
  tone?: BadgeTone;
  /** `pill` for statuses (Paid, Shipped), `tag` for labels on pictures (Sale). */
  shape?: 'pill' | 'tag';
  style?: StyleProp<ViewStyle>;
}

export function Badge({ label, tone = 'neutral', shape = 'pill', style }: BadgeProps) {
  const { colors, radii, spacing } = useTheme();
  const t = tones[tone];
  return (
    <View
      style={[
        {
          alignSelf: 'flex-start',
          backgroundColor: colors[t.bg],
          borderRadius: shape === 'pill' ? radii.full : radii.sm,
          paddingHorizontal: spacing[2],
          paddingVertical: 2,
        },
        style,
      ]}
    >
      <Text variant="caption" style={{ color: colors[t.fg] }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}
