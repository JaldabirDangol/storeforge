/**
 * Our own bottom sheet: a Modal with a scrim, a sheet that slides up (300 ms ease-out; exit
 * faster), closes on a backdrop tap, the close button, Android back, or a swipe down on its
 * handle and title. Keyboard aware and safe-area aware. Under reduced motion it fades.
 *
 * @example
 * <BottomSheet visible={open} onClose={() => setOpen(false)} title="Sort by">
 *   ...
 * </BottomSheet>
 */
import { useEffect, useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/theme';
import { IconButton } from './IconButton';
import { Text } from './Text';

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  /** A sticky area under the content (the sheet's main button). */
  footer?: ReactNode;
  /** Wraps children in a ScrollView (default true). */
  scrollable?: boolean;
  /** Largest height as a share of the window (default 0.9). */
  maxHeightRatio?: number;
  closeLabel?: string;
  testID?: string;
}

const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 900;

export function BottomSheet({
  visible,
  onClose,
  title,
  children,
  footer,
  scrollable = true,
  maxHeightRatio = 0.9,
  closeLabel = 'Close',
  testID,
}: BottomSheetProps) {
  const { colors, radii, spacing, motion, elevation } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const offset = useSharedValue(windowHeight);
  const fade = useSharedValue(0);
  const reduced = motion.reduced;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      offset.value = reduced ? 0 : windowHeight;
      fade.value = 0;
      const enter = {
        duration: reduced ? motion.duration.reduced : motion.duration.sheet,
        easing: motion.easing.out,
      };
      offset.value = withTiming(0, enter);
      fade.value = withTiming(1, enter);
    } else if (mounted) {
      const exit = {
        duration: reduced ? motion.duration.reduced : motion.duration.sheetExit,
        easing: motion.easing.in,
      };
      fade.value = withTiming(0, exit);
      offset.value = withTiming(reduced ? 0 : windowHeight, exit, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(setMounted, false);
      });
    }
    // Runs on visibility changes only; the shared values are stable.
  }, [visible]);

  const pan = usePanGesture({
    activeOffsetY: 8,
    failOffsetX: [-24, 24],
    onUpdate: (event) => {
      'worklet';
      offset.value = Math.max(0, event.translationY);
    },
    onDeactivate: (event) => {
      'worklet';
      if (event.translationY > DISMISS_DISTANCE || event.velocityY > DISMISS_VELOCITY) {
        scheduleOnRN(onClose);
      } else {
        offset.value = withSpring(0, { damping: 28, stiffness: 320 });
      }
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.value }],
    opacity: reduced ? fade.value : 1,
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  if (!mounted) return null;

  const body = scrollable ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingHorizontal: spacing[4], paddingBottom: spacing[4] }}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={{ paddingHorizontal: spacing[4], paddingBottom: spacing[4] }}>{children}</View>
  );

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      testID={testID}
    >
      <GestureHandlerRootView style={styles.fill}>
        <KeyboardAvoidingView
          style={styles.fill}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Animated.View
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }, scrimStyle]}
          >
            <Pressable
              style={styles.fill}
              accessibilityRole="button"
              accessibilityLabel={closeLabel}
              onPress={onClose}
            />
          </Animated.View>
          <View style={styles.bottom} pointerEvents="box-none">
            <Animated.View
              accessibilityViewIsModal
              style={[
                styles.sheet,
                elevation.overlay,
                {
                  maxHeight: windowHeight * maxHeightRatio,
                  backgroundColor: colors.surfaceRaised,
                  borderTopLeftRadius: radii.lg,
                  borderTopRightRadius: radii.lg,
                  borderColor: colors.border,
                  paddingBottom: insets.bottom,
                },
                sheetStyle,
              ]}
            >
              <GestureDetector gesture={pan}>
                <View style={{ paddingHorizontal: spacing[4], paddingTop: spacing[2] }}>
                  <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
                  <View style={[styles.titleRow, { gap: spacing[2] }]}>
                    <View style={styles.fill}>
                      {title ? (
                        <Text variant="titleSm" header numberOfLines={2}>
                          {title}
                        </Text>
                      ) : null}
                    </View>
                    <IconButton
                      icon="close"
                      accessibilityLabel={closeLabel}
                      onPress={onClose}
                      variant="tonal"
                      size="sm"
                    />
                  </View>
                </View>
              </GestureDetector>
              {body}
              {footer ? (
                <View
                  style={[
                    styles.footer,
                    { padding: spacing[4], borderTopColor: colors.border, gap: spacing[2] },
                  ]}
                >
                  {footer}
                </View>
              ) : null}
            </Animated.View>
          </View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%', borderWidth: StyleSheet.hairlineWidth, borderBottomWidth: 0 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginBottom: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth },
});
