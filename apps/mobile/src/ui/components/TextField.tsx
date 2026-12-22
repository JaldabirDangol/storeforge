import { forwardRef, useState, type ComponentRef, type ReactNode } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '../theme/theme';
import { fontFamily } from '../theme/tokens';
import { Text } from './Text';

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'placeholderTextColor'> {
  label: string;
  /** Shown below in the danger colour, announced, and marks the field invalid. */
  error?: string | null;
  helper?: string;
  /** Something at the end of the field: a unit, a clear button, a show/hide toggle. */
  trailing?: ReactNode;
  /** Something before the text, e.g. "+977" for a phone field. */
  leading?: ReactNode;
}

/**
 * A labelled input. 16 pt text (no zoom on iOS), 48 pt tall, label above, helper or error below.
 * Pass the right `keyboardType`, `autoComplete` and `textContentType` for autofill.
 */
export const TextField = forwardRef<ComponentRef<typeof TextInput>, TextFieldProps>(
  function TextField(
    { label, error, helper, trailing, leading, editable = true, onFocus, onBlur, ...input },
    ref,
  ) {
    const { colors, radii, spacing, typography } = useTheme();
    const [focused, setFocused] = useState(false);
    const invalid = Boolean(error);
    const borderColor = invalid ? colors.danger : focused ? colors.accent : colors.borderStrong;
    const describedBy = error ?? helper;

    return (
      <View style={{ gap: spacing[1] + 2 }}>
        <Text
          variant="labelSm"
          tone="secondary"
          nativeID={input.nativeID ? `${input.nativeID}-label` : undefined}
        >
          {label}
        </Text>
        <View
          style={[
            styles.box,
            {
              borderRadius: radii.md,
              borderColor,
              borderWidth: focused || invalid ? 2 : StyleSheet.hairlineWidth * 2,
              backgroundColor: editable ? colors.surface : colors.surfaceSunken,
              paddingHorizontal: focused || invalid ? spacing[3] - 1 : spacing[3],
              gap: spacing[2],
            },
          ]}
        >
          {leading}
          <TextInput
            ref={ref}
            accessibilityLabel={label}
            accessibilityHint={describedBy}
            accessibilityState={{ disabled: !editable }}
            aria-invalid={invalid}
            editable={editable}
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.accent}
            maxFontSizeMultiplier={1.6}
            onFocus={(e) => {
              setFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
            {...input}
            style={[
              styles.input,
              {
                fontFamily,
                fontSize: typography.body.fontSize,
                color: colors.textPrimary,
              },
            ]}
          />
          {trailing}
        </View>
        {error ? (
          <Text
            variant="footnote"
            tone="danger"
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
          >
            {error}
          </Text>
        ) : helper ? (
          <Text variant="footnote" tone="muted">
            {helper}
          </Text>
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  box: { minHeight: 48, flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, minHeight: 44, paddingVertical: 10 },
});
