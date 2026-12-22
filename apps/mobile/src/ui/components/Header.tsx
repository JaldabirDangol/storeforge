/**
 * Screen headers (our own; the navigators' headers are turned off).
 *
 * - `compact`: back button, centred title, actions. For detail screens.
 * - `large`: a compact bar whose title fades in as the screen's `<LargeTitle>` scrolls away.
 *   Use with `useCollapsingHeader()` on an Animated scroll view.
 * - `transparent`: floats over imagery (product gallery) with overlay buttons; it turns solid
 *   once `scrollY` passes `solidAfter`.
 *
 * @example
 * const { scrollY, onScroll } = useCollapsingHeader();
 * <Screen header={<Header variant="large" title="Orders" scrollY={scrollY} />}>
 *   <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16}>
 *     <LargeTitle title="Orders" />
 *     ...
 */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/theme';
import { HEADER_HEIGHT } from '../theme/tokens';
import { IconButton } from './IconButton';
import { Text } from './Text';

/** Height of the large title block; the compact title is fully in once it has scrolled away. */
export const LARGE_TITLE_HEIGHT = 52;

export interface HeaderProps {
  title?: string;
  variant?: 'compact' | 'large' | 'transparent';
  /** `true` goes back with the router; a function does what it says. */
  back?: boolean | (() => void);
  backLabel?: string;
  /** Actions on the right (IconButtons). */
  right?: ReactNode;
  /** Replaces the back button on the left (e.g. a close button on a modal). */
  left?: ReactNode;
  /** Scroll offset, for `large` and `transparent`. */
  scrollY?: SharedValue<number>;
  /** For `transparent`: offset at which it becomes solid (default 200, about the image). */
  solidAfter?: number;
}

/** Scroll tracking for the large and transparent headers. */
export function useCollapsingHeader() {
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  return { scrollY, onScroll };
}

export function Header({
  title,
  variant = 'compact',
  back,
  backLabel = 'Back',
  right,
  left,
  scrollY,
  solidAfter = 200,
}: HeaderProps) {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const transparent = variant === 'transparent';

  const titleStyle = useAnimatedStyle(() => {
    if (variant === 'compact' || !scrollY) return { opacity: variant === 'compact' ? 1 : 0 };
    const start = transparent ? solidAfter - 40 : LARGE_TITLE_HEIGHT * 0.5;
    const end = transparent ? solidAfter : LARGE_TITLE_HEIGHT;
    return { opacity: interpolate(scrollY.value, [start, end], [0, 1], 'clamp') };
  });
  const barStyle = useAnimatedStyle(() => {
    if (!transparent) {
      const border = scrollY ? interpolate(scrollY.value, [0, 8], [0, 1], 'clamp') : 1;
      return { borderBottomColor: border > 0.5 ? colors.border : 'transparent' };
    }
    const solid = scrollY
      ? interpolate(scrollY.value, [solidAfter - 40, solidAfter], [0, 1], 'clamp')
      : 0;
    return {
      backgroundColor: solid > 0.5 ? colors.bg : 'transparent',
      borderBottomColor: solid > 0.5 ? colors.border : 'transparent',
    };
  });

  const onBack = typeof back === 'function' ? back : back ? () => router.back() : null;
  const leading =
    left ??
    (onBack ? (
      <IconButton
        icon="chevron-back"
        accessibilityLabel={backLabel}
        onPress={onBack}
        variant={transparent ? 'overlay' : 'plain'}
      />
    ) : null);

  return (
    <Animated.View
      style={[
        transparent ? styles.floating : null,
        {
          paddingTop: insets.top,
          backgroundColor: transparent ? 'transparent' : colors.bg,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
        },
        barStyle,
      ]}
    >
      <View style={[styles.bar, { height: HEADER_HEIGHT, paddingHorizontal: spacing[2] }]}>
        <View style={[styles.side, styles.start]}>{leading}</View>
        <Animated.View style={[styles.title, titleStyle]} pointerEvents="none">
          {title ? (
            <Text
              variant="bodyStrong"
              numberOfLines={1}
              header={variant === 'compact'}
              align="center"
            >
              {title}
            </Text>
          ) : null}
        </Animated.View>
        <View style={[styles.side, styles.end, { gap: spacing[1] }]}>{right}</View>
      </View>
    </Animated.View>
  );
}

/** The big title at the top of a `large` header screen's scroll content. */
export function LargeTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  const { spacing } = useTheme();
  return (
    <View
      style={{
        minHeight: LARGE_TITLE_HEIGHT,
        paddingHorizontal: spacing[4],
        paddingBottom: spacing[2],
        justifyContent: 'flex-end',
      }}
    >
      <Text variant="titleLg" header numberOfLines={2}>
        {title}
      </Text>
      {subtitle ? (
        <Text variant="bodySm" tone="secondary">
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  floating: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  bar: { flexDirection: 'row', alignItems: 'center' },
  side: { minWidth: 88, flexDirection: 'row', alignItems: 'center' },
  start: { justifyContent: 'flex-start' },
  end: { justifyContent: 'flex-end' },
  title: { flex: 1, alignItems: 'center' },
});
