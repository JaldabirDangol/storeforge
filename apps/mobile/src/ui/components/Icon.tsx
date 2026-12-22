import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { useTheme } from '../theme/theme';
import { iconSize, type ColorTokens } from '../theme/tokens';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export interface IconProps {
  name: IconName;
  size?: keyof typeof iconSize | number;
  /** A colour token name, or a colour string. */
  color?: keyof ColorTokens | (string & {});
  /** Icons are decorative by default; the control that holds them carries the label. */
  accessibilityLabel?: string;
}

/** Ionicons (bundled with Expo), sized by token. Use outline names for inactive states. */
export function Icon({ name, size = 'md', color = 'textPrimary', accessibilityLabel }: IconProps) {
  const { colors } = useTheme();
  const px = typeof size === 'number' ? size : iconSize[size];
  const resolved = color in colors ? colors[color as keyof ColorTokens] : color;
  return (
    <Ionicons
      name={name}
      size={px}
      color={resolved}
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? 'yes' : 'no-hide-descendants'}
    />
  );
}
