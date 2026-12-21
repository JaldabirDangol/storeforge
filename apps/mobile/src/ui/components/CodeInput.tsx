import { forwardRef, useImperativeHandle, useRef, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useTheme } from '../theme/theme';
import { Text } from './Text';

export interface CodeInputProps {
  value: string;
  onChange: (code: string) => void;
  /** Called once all digits are in (also after SMS autofill or a paste). */
  onComplete?: (code: string) => void;
  length?: number;
  error?: string | null;
  autoFocus?: boolean;
  editable?: boolean;
  /** Spoken label, e.g. "6-digit code sent to 98XXXXXXXX". */
  accessibilityLabel?: string;
}

export interface CodeInputHandle {
  focus: () => void;
  clear: () => void;
}

/**
 * The sign-in code field: one real (invisible) text input under a row of boxes, so iOS offers the
 * code from Messages (`textContentType="oneTimeCode"`), Android fills it from the SMS
 * (`autoComplete="sms-otp"`), and paste works.
 */
export const CodeInput = forwardRef<CodeInputHandle, CodeInputProps>(function CodeInput(
  {
    value,
    onChange,
    onComplete,
    length = 6,
    error,
    autoFocus,
    editable = true,
    accessibilityLabel,
  },
  ref,
) {
  const { colors, radii, spacing } = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    clear: () => onChange(''),
  }));

  const digits = value.replace(/\D/g, '').slice(0, length);
  const active = Math.min(digits.length, length - 1);

  return (
    <View style={{ gap: spacing[2] }}>
      <Pressable
        accessible={false}
        onPress={() => input.current?.focus()}
        style={[styles.row, { gap: spacing[2] }]}
      >
        {Array.from({ length }, (_, i) => {
          const filled = i < digits.length;
          const current = editable && i === active && digits.length < length;
          return (
            <View
              key={i}
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.box,
                {
                  borderRadius: radii.md,
                  backgroundColor: colors.surface,
                  borderColor: error
                    ? colors.danger
                    : current
                      ? colors.accent
                      : colors.borderStrong,
                  borderWidth: error || current ? 2 : StyleSheet.hairlineWidth * 2,
                },
              ]}
            >
              <Text variant="title" tabular>
                {filled ? digits[i] : ''}
              </Text>
            </View>
          );
        })}
      </Pressable>
      <TextInput
        ref={input}
        value={digits}
        onChangeText={(text) => {
          const next = text.replace(/\D/g, '').slice(0, length);
          onChange(next);
          if (next.length === length) onComplete?.(next);
        }}
        editable={editable}
        autoFocus={autoFocus}
        keyboardType="number-pad"
        inputMode="numeric"
        textContentType="oneTimeCode"
        autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
        maxLength={length}
        caretHidden
        accessibilityLabel={accessibilityLabel ?? `${length}-digit code`}
        accessibilityHint={error ?? undefined}
        style={styles.hidden}
      />
      {error ? (
        <Text
          variant="footnote"
          tone="danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center' },
  box: { width: 48, height: 56, alignItems: 'center', justifyContent: 'center' },
  // Kept on screen (1 px, transparent) so the OS still offers autofill for it.
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0.01, top: 0, left: 0 },
});
