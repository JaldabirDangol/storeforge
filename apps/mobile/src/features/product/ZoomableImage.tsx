/**
 * One picture of the full-screen viewer: pinch to zoom (1x to 4x), drag while zoomed, double tap
 * to zoom in or back out. Transform only, on the UI thread (gesture-handler + reanimated).
 */
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { imageSources, type StoreImage } from '@/api';
import { useTheme } from '@/ui';

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;

export interface ZoomableImageProps {
  image: StoreImage;
  width: number;
  height: number;
  label: string;
  /** Tells the viewer to stop paging while the picture is enlarged. */
  onZoomChange: (zoomed: boolean) => void;
  zoomed: boolean;
}

export function ZoomableImage({
  image,
  width,
  height,
  label,
  onZoomChange,
  zoomed,
}: ZoomableImageProps) {
  const { motion } = useTheme();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  const ms = motion.reduced ? 0 : motion.duration.small;

  const clampX = (value: number, s: number) => {
    'worklet';
    const max = ((s - 1) * width) / 2;
    return Math.min(max, Math.max(-max, value));
  };
  const clampY = (value: number, s: number) => {
    'worklet';
    const max = ((s - 1) * height) / 2;
    return Math.min(max, Math.max(-max, value));
  };
  const reset = () => {
    'worklet';
    scale.value = withTiming(1, { duration: ms });
    x.value = withTiming(0, { duration: ms });
    y.value = withTiming(0, { duration: ms });
    savedScale.value = 1;
    savedX.value = 0;
    savedY.value = 0;
    scheduleOnRN(onZoomChange, false);
  };

  const pinch = usePinchGesture({
    onUpdate: (event) => {
      'worklet';
      const next = Math.min(MAX_SCALE, Math.max(1, savedScale.value * event.scale));
      scale.value = next;
      x.value = clampX(x.value, next);
      y.value = clampY(y.value, next);
    },
    onDeactivate: () => {
      'worklet';
      if (scale.value <= 1.02) {
        reset();
        return;
      }
      savedScale.value = scale.value;
      savedX.value = x.value;
      savedY.value = y.value;
      scheduleOnRN(onZoomChange, true);
    },
  });

  const pan = usePanGesture({
    enabled: zoomed,
    onUpdate: (event) => {
      'worklet';
      x.value = clampX(savedX.value + event.translationX, scale.value);
      y.value = clampY(savedY.value + event.translationY, scale.value);
    },
    onDeactivate: () => {
      'worklet';
      savedX.value = x.value;
      savedY.value = y.value;
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onDeactivate: (event) => {
      'worklet';
      if (event.canceled) return;
      if (savedScale.value > 1) {
        reset();
        return;
      }
      scale.value = withTiming(DOUBLE_TAP_SCALE, { duration: ms });
      savedScale.value = DOUBLE_TAP_SCALE;
      // Zoom towards the tapped point.
      const tx = clampX((width / 2 - event.x) * (DOUBLE_TAP_SCALE - 1), DOUBLE_TAP_SCALE);
      const ty = clampY((height / 2 - event.y) * (DOUBLE_TAP_SCALE - 1), DOUBLE_TAP_SCALE);
      x.value = withTiming(tx, { duration: ms });
      y.value = withTiming(ty, { duration: ms });
      savedX.value = tx;
      savedY.value = ty;
      scheduleOnRN(onZoomChange, true);
    },
  });

  const gesture = useSimultaneousGestures(pinch, pan, doubleTap);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={{ width, height }}
        accessible
        accessibilityLabel={label}
        accessibilityHint="Pinch or double tap to zoom"
      >
        <Animated.View style={[StyleSheet.absoluteFill, style]}>
          <Image
            source={imageSources(image.files)}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            cachePolicy="memory-disk"
            transition={motion.reduced ? 0 : motion.duration.micro}
          />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
