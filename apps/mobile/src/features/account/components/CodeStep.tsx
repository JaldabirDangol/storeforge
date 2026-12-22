import { View } from 'react-native';
import { Button, CodeInput, Text, useTheme } from '@/ui';
import { clock } from '../useCountdown';

export interface CodeStepProps {
  /** Shown above the boxes: "If sita@example.com can sign in, we've sent a code…". */
  intro: string;
  code: string;
  onChange: (code: string) => void;
  /** Runs when all six digits are in (typed, pasted or autofilled). */
  onSubmit: (code: string) => void;
  submitLabel: string;
  destructive?: boolean;
  busy?: boolean;
  error?: string | null;
  /** Shown after a resend: "We sent a new code. Only the newest code works." */
  notice?: string | null;
  /** Seconds until a new code may be asked for; 0 when it may. */
  resendIn: number;
  onResend: () => void;
  resendBusy?: boolean;
  /** "Use another email" and the like. */
  back?: { label: string; onPress: () => void };
  /** Spoken name of the code field. */
  codeLabel: string;
}

/** The second step of every code flow: six boxes with autofill, submit, resend with a wait. */
export function CodeStep({
  intro,
  code,
  onChange,
  onSubmit,
  submitLabel,
  destructive,
  busy,
  error,
  notice,
  resendIn,
  onResend,
  resendBusy,
  back,
  codeLabel,
}: CodeStepProps) {
  const { spacing } = useTheme();
  const complete = code.length === 6;
  return (
    <View style={{ gap: spacing[4] }}>
      <Text variant="body" tone="secondary">
        {intro}
      </Text>
      <CodeInput
        value={code}
        onChange={onChange}
        onComplete={(full) => {
          if (!busy) onSubmit(full);
        }}
        error={error}
        autoFocus
        editable={!busy}
        accessibilityLabel={codeLabel}
      />
      {notice ? (
        <Text variant="bodySm" tone="success" accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}
      <Button
        label={submitLabel}
        variant={destructive ? 'destructive' : 'primary'}
        loading={busy}
        disabled={!complete}
        onPress={() => onSubmit(code)}
        fullWidth
        testID="code-submit"
      />
      <View style={{ gap: spacing[1] }}>
        <Button
          label={resendIn > 0 ? `Send a new code in ${clock(resendIn)}` : 'Send a new code'}
          accessibilityLabel={
            resendIn > 0 ? `Send a new code, available in ${resendIn} seconds` : 'Send a new code'
          }
          variant="ghost"
          size="md"
          disabled={resendIn > 0 || busy}
          loading={resendBusy}
          onPress={onResend}
          fullWidth
        />
        {back ? (
          <Button
            label={back.label}
            variant="ghost"
            size="md"
            disabled={busy}
            onPress={back.onPress}
            fullWidth
          />
        ) : null}
      </View>
    </View>
  );
}
