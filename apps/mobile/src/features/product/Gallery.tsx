/**
 * The product's pictures, full width at 4:5: swipe between them, dots that follow the finger,
 * a tap opens the full-screen viewer. A "Video" button opens the product video in the browser
 * when the API gives one (nothing is loaded from the video host until then).
 */
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import type { StoreImage, StoreProduct } from '@/api';
import { Badge, Icon, ProductImage, Text, useTheme } from '@/ui';
import { ImageViewer } from './ImageViewer';

const AnimatedFlatList = Animated.createAnimatedComponent(FlatList<StoreImage>);

function Dot({ i, x, width }: { i: number; x: SharedValue<number>; width: number }) {
  const { colors } = useTheme();
  const style = useAnimatedStyle(() => {
    const at = x.value / width;
    const near = Math.max(0, 1 - Math.abs(at - i));
    return {
      opacity: interpolate(near, [0, 1], [0.4, 1]),
      transform: [{ scale: interpolate(near, [0, 1], [0.75, 1.15]) }],
    };
  });
  return <Animated.View style={[styles.dot, { backgroundColor: colors.textPrimary }, style]} />;
}

const PLAYERS = { youtube: 'YouTube', vimeo: 'Vimeo' } as const;

export interface GalleryProps {
  product: StoreProduct;
  onSale: boolean;
}

export function Gallery({ product, onSale }: GalleryProps) {
  const { colors, spacing, radii } = useTheme();
  const { width } = useWindowDimensions();
  const x = useSharedValue(0);
  const [index, setIndex] = useState(0);
  const [viewer, setViewer] = useState<number | null>(null);
  const list = useRef<FlatList<StoreImage>>(null);
  const images = product.images;
  const height = (width * 5) / 4;

  const onScroll = useAnimatedScrollHandler((e) => {
    x.value = e.contentOffset.x;
  });
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    setIndex(Math.round(e.nativeEvent.contentOffset.x / width));

  return (
    <View style={{ width, height, backgroundColor: colors.surfaceSunken }} testID="gallery">
      {images.length === 0 ? (
        <ProductImage image={null} aspectRatio={4 / 5} />
      ) : (
        <AnimatedFlatList
          ref={list}
          data={images}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(img, i) => img.files[0]?.url ?? String(i)}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={onEnd}
          initialNumToRender={1}
          windowSize={3}
          accessibilityLabel={`${images.length} ${images.length === 1 ? 'picture' : 'pictures'}`}
          renderItem={({ item, index: i }) => (
            <Pressable
              accessibilityRole="imagebutton"
              accessibilityLabel={`${item.alt ?? product.title}, picture ${i + 1} of ${images.length}`}
              accessibilityHint="Opens the picture full screen"
              onPress={() => setViewer(i)}
              style={{ width, height }}
            >
              <ProductImage
                image={item}
                aspectRatio={4 / 5}
                priority={i === 0}
                recyclingKey={`${product.slug}-${i}`}
              />
            </Pressable>
          )}
        />
      )}

      {onSale ? (
        <Badge
          label="Sale"
          tone="danger"
          shape="tag"
          style={[styles.badge, { top: spacing[4] + 52 }]}
        />
      ) : null}

      <View
        style={[styles.bottom, { padding: spacing[3], gap: spacing[2] }]}
        pointerEvents="box-none"
      >
        {product.video ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Play video, opens ${PLAYERS[product.video.provider]}`}
            onPress={() => {
              const url = product.video?.embedUrl;
              if (url) void WebBrowser.openBrowserAsync(url).catch(() => undefined);
            }}
            style={({ pressed }) => [
              styles.videoButton,
              {
                left: spacing[3],
                bottom: spacing[3],
                backgroundColor: colors.surface,
                borderRadius: radii.full,
                paddingHorizontal: spacing[3],
                gap: spacing[1],
                opacity: pressed ? 0.8 : 1,
              },
            ]}
            hitSlop={4}
            testID="play-video"
          >
            <Icon name="play" size="sm" />
            <Text variant="labelSm">Video</Text>
          </Pressable>
        ) : null}
        {images.length > 1 ? (
          <View
            style={[styles.dots, { backgroundColor: colors.surface, borderRadius: radii.full }]}
            accessible
            accessibilityLabel={`Picture ${index + 1} of ${images.length}`}
          >
            {images.map((_, i) => (
              <Dot key={i} i={i} x={x} width={width} />
            ))}
          </View>
        ) : null}
      </View>

      {images.length > 0 ? (
        <ImageViewer
          visible={viewer !== null}
          images={images}
          initialIndex={viewer ?? 0}
          title={product.title}
          onClose={(at) => {
            setViewer(null);
            if (at !== index) {
              list.current?.scrollToOffset({ offset: at * width, animated: false });
              setIndex(at);
            }
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', left: 16 },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 60,
  },
  dots: { flexDirection: 'row', gap: 6, paddingHorizontal: 10, paddingVertical: 7 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  videoButton: { position: 'absolute', minHeight: 36, flexDirection: 'row', alignItems: 'center' },
});
