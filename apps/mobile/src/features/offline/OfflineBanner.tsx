/**
 * The one offline notice of the app, mounted once in app/_layout.tsx above the screens. It slides
 * in under the screen header when the phone loses its connection ("You're offline. Showing your
 * saved bag and wishlist."), shrinks to a small "Offline" pill after a few seconds so it covers
 * as little as possible, and says "Back online" briefly when the connection returns. It takes no
 * touches (content under it stays usable) and is announced to screen readers.
 *
 * Movement is a short slide with a fade (transform and opacity only); with reduced motion, a fade.
 * Screens shown as native modals (sign-in, pay, lock) sit above it.
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsOffline } from '@/state/network';
import { HEADER_HEIGHT, Icon, Text, useTheme } from '@/ui';

export const OFFLINE_MESSAGE = "You're offline. Showing your saved bag and wishlist.";
export const BACK_ONLINE_MESSAGE = 'Back online';
/** The full message stays this long before it shrinks to "Offline". */
const COMPACT_AFTER_MS = 5_000;
const BACK_ONLINE_MS = 2_500;

type Phase = 'hidden' | 'offline' | 'compact' | 'online';

export function OfflineBanner() {
  const offline = useIsOffline();
  const insets = useSafeAreaInsets();
  const { colors, spacing, radii, motion, elevation } = useTheme();
  const [phase, setPhase] = useState<Phase>('hidden');
  const wasOffline = useRef(false);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (offline) {
      wasOffline.current = true;
      setPhase('offline');
      AccessibilityInfo.announceForAccessibility(OFFLINE_MESSAGE);
      const timer = setTimeout(() => setPhase('compact'), COMPACT_AFTER_MS);
      return () => clearTimeout(timer);
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    setPhase('online');
    AccessibilityInfo.announceForAccessibility(BACK_ONLINE_MESSAGE);
    const timer = setTimeout(() => setPhase('hidden'), BACK_ONLINE_MS);
    return () => clearTimeout(timer);
  }, [offline]);

  const visible = phase !== 'hidden';
  useEffect(() => {
    progress.value = withTiming(visible ? 1 : 0, {
      duration: motion.reduced
        ? motion.duration.reduced
        : visible
          ? motion.duration.small
          : motion.duration.smallExit,
      easing: visible ? motion.easing.out : motion.easing.in,
    });
  }, [visible, progress, motion]);

  const reduced = motion.reduced;
  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: reduced ? 0 : interpolate(progress.value, [0, 1], [-12, 0]) }],
  }));

  // Keeps the last words on screen while it fades out.
  const last = useRef<Exclude<Phase, 'hidden'>>('offline');
  if (phase !== 'hidden') last.current = phase;
  const shown = last.current;
  const used = useRef(false);
  if (phase !== 'hidden') used.current = true;

  const online = shown === 'online';
  const label =
    shown === 'offline' ? OFFLINE_MESSAGE : shown === 'compact' ? 'Offline' : BACK_ONLINE_MESSAGE;

  // Nothing at all until the first time the phone goes offline.
  if (!used.current) return null;

  return (
    <View
      pointerEvents="none"
      style={[styles.layer, { top: insets.top + HEADER_HEIGHT + spacing[2] }]}
    >
      <Animated.View
        testID="offline-banner"
        accessible={visible}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        accessibilityLabel={visible ? label : undefined}
        importantForAccessibility={visible ? 'yes' : 'no-hide-descendants'}
        accessibilityElementsHidden={!visible}
        style={[
          styles.pill,
          elevation.raised,
          {
            backgroundColor: online ? colors.successSubtle : colors.textPrimary,
            borderRadius: radii.full,
            paddingHorizontal: spacing[4],
            paddingVertical: spacing[2],
            gap: spacing[2],
            maxWidth: 360,
            marginHorizontal: spacing[4],
          },
          animated,
        ]}
      >
        <Icon
          name={online ? 'cloud-done-outline' : 'cloud-offline-outline'}
          size="sm"
          color={online ? colors.success : colors.bg}
        />
        <Text
          variant="labelSm"
          tone="inherit"
          style={{ color: online ? colors.success : colors.bg, flexShrink: 1 }}
          numberOfLines={2}
        >
          {label}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center' },
});
