import { View } from 'react-native';
import { BottomSheet, Button, Text, useTheme } from '@/ui';

export interface ConfirmSheetProps {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  /** Shown above the buttons when the action failed. */
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

/** A yes/no question in a bottom sheet (no centred dialogs), for actions that cannot be undone. */
export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Not now',
  destructive,
  busy,
  error,
  onConfirm,
  onClose,
}: ConfirmSheetProps) {
  const { spacing } = useTheme();
  return (
    <BottomSheet
      visible={visible}
      onClose={busy ? () => undefined : onClose}
      title={title}
      scrollable={false}
      footer={
        <View style={{ gap: spacing[2] }}>
          <Button
            label={confirmLabel}
            variant={destructive ? 'destructive' : 'primary'}
            loading={busy}
            onPress={onConfirm}
            fullWidth
            testID="confirm-sheet-confirm"
          />
          <Button label={cancelLabel} variant="ghost" disabled={busy} onPress={onClose} fullWidth />
        </View>
      }
    >
      <View style={{ gap: spacing[3] }}>
        {message ? (
          <Text variant="body" tone="secondary">
            {message}
          </Text>
        ) : null}
        {error ? (
          <Text
            variant="bodySm"
            tone="danger"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}
