/**
 * The app's own question before the system's notification prompt: what order updates are, with
 * "Allow notifications" and "Not now". Only "Allow" shows the system prompt, so the one chance
 * iOS gives is not spent on a shopper who was not ready.
 *
 * Renders nothing when it does not apply: signed out, already on, not available on this device
 * (simulator, build without an EAS project id), or (unless `ignoreDismissal`) after "Not now".
 * When the phone blocks notifications it says so and links to the phone's settings.
 *
 * @example
 * // On the order confirmation:
 * <PushOptIn />
 * // In a sheet, closing it afterwards:
 * <PushOptIn ignoreDismissal onDone={() => setOpen(false)} />
 */
import { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Button, Icon, Text, useTheme } from '@/ui';
import { usePushSettings } from './usePushSettings';

export type PushOptInResult = 'enabled' | 'dismissed' | 'denied';

export interface PushOptInProps {
  /** Called after Allow (enabled or denied by the phone) or Not now. */
  onDone?: (result: PushOptInResult) => void;
  /** Show it even after the shopper said "Not now" (Settings, a sheet they opened). */
  ignoreDismissal?: boolean;
  /** `card` (default) has its own surface; `plain` sits inside a sheet or section. */
  variant?: 'card' | 'plain';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PushOptIn({
  onDone,
  ignoreDismissal = false,
  variant = 'card',
  style,
  testID = 'push-opt-in',
}: PushOptInProps) {
  const { colors, spacing, radii, motion } = useTheme();
  const push = usePushSettings();
  const [busy, setBusy] = useState(false);
  const [deniedNow, setDeniedNow] = useState(false);

  if (!push.isSignedIn || !push.available || push.loading || push.enabled) return null;
  if (!ignoreDismissal && push.promptDismissed && !deniedNow) return null;

  const blocked = push.permission === 'denied' || deniedNow;

  const allow = async () => {
    setBusy(true);
    try {
      const result = await push.enable();
      if (result === 'enabled') onDone?.('enabled');
      else {
        setDeniedNow(true);
        onDone?.('denied');
      }
    } finally {
      setBusy(false);
    }
  };

  const notNow = async () => {
    await push.dismissPrompt();
    onDone?.('dismissed');
  };

  const surface: ViewStyle =
    variant === 'card'
      ? {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderWidth: StyleSheet.hairlineWidth,
          borderRadius: radii.lg,
          padding: spacing[4],
        }
      : {};

  return (
    <Animated.View
      testID={testID}
      entering={FadeIn.duration(motion.reduced ? motion.duration.reduced : motion.duration.small)}
      style={[surface, { gap: spacing[3] }, style]}
    >
      <View style={[styles.row, { gap: spacing[3] }]}>
        <View
          style={[styles.badge, { backgroundColor: colors.accentSubtle, borderRadius: radii.full }]}
        >
          <Icon
            name={blocked ? 'notifications-off-outline' : 'notifications-outline'}
            color="accent"
          />
        </View>
        <View style={styles.text}>
          <Text variant="bodyStrong" header>
            {blocked ? 'Notifications are off' : 'Get order updates'}
          </Text>
          <Text variant="bodySm" tone="secondary">
            {blocked
              ? 'Your phone blocks notifications from this app. Turn them on in Settings to hear when your orders move.'
              : "We'll let you know when an order is confirmed, shipped, delivered or cancelled. Nothing else, and you can turn it off any time."}
          </Text>
        </View>
      </View>
      {blocked ? (
        <Button
          label="Open phone settings"
          variant="secondary"
          size="md"
          icon="open-outline"
          onPress={push.openSettings}
          accessibilityHint="Opens this app's page in your phone's settings"
        />
      ) : (
        <View style={[styles.actions, { gap: spacing[2] }]}>
          <Button
            label="Allow notifications"
            size="md"
            loading={busy}
            onPress={() => void allow()}
            style={styles.action}
            testID="push-opt-in-allow"
          />
          {ignoreDismissal ? null : (
            <Button
              label="Not now"
              variant="ghost"
              size="md"
              disabled={busy}
              onPress={() => void notNow()}
              testID="push-opt-in-dismiss"
            />
          )}
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  badge: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  action: { flexGrow: 1 },
});
