import { forwardRef, type ComponentRef } from 'react';
import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';
import { useTheme } from '../theme/theme';
import { fontFamily, type ColorTokens, type TypographyVariant } from '../theme/tokens';

export type TextTone =
  | 'primary'
  | 'secondary'
  | 'muted'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'onAccent'
  | 'onDanger'
  | 'inherit';

const toneColor: Record<Exclude<TextTone, 'inherit'>, keyof ColorTokens> = {
  primary: 'textPrimary',
  secondary: 'textSecondary',
  muted: 'textMuted',
  accent: 'accent',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  onAccent: 'onAccent',
  onDanger: 'onDanger',
};

export interface TextProps extends RNTextProps {
  variant?: TypographyVariant;
  tone?: TextTone;
  align?: TextStyle['textAlign'];
  /** Tabular figures, for prices, quantities and order numbers. */
  tabular?: boolean;
  /** Marks the text as a heading for screen readers. */
  header?: boolean;
}

/** Text in the type scale. Respects the system font size (Dynamic Type), capped at 1.6x. */
export const Text = forwardRef<ComponentRef<typeof RNText>, TextProps>(function Text(
  { variant = 'body', tone = 'primary', align, tabular, header, style, ...rest },
  ref,
) {
  const { colors, typography } = useTheme();
  const type = typography[variant];
  return (
    <RNText
      ref={ref}
      accessibilityRole={header ? 'header' : rest.accessibilityRole}
      maxFontSizeMultiplier={1.6}
      {...rest}
      style={[
        {
          fontFamily,
          fontSize: type.fontSize,
          lineHeight: type.lineHeight,
          fontWeight: type.fontWeight,
          letterSpacing: 'letterSpacing' in type ? type.letterSpacing : undefined,
        },
        tone !== 'inherit' && { color: colors[toneColor[tone]] },
        align && { textAlign: align },
        tabular && { fontVariant: ['tabular-nums'] },
        style,
      ]}
    />
  );
});
