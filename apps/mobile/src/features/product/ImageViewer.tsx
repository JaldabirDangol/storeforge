/**
 * The full-screen picture viewer: swipe between pictures, pinch or double tap to zoom, close
 * with the button or Android back. A dark backdrop in both schemes, like a photo viewer.
 */
import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StoreImage } from '@/api';
import { IconButton, Text } from '@/ui';
import { ZoomableImage } from './ZoomableImage';

export interface ImageViewerProps {
  visible: boolean;
  images: readonly StoreImage[];
  initialIndex: number;
  title: string;
  onClose: (index: number) => void;
}

export function ImageViewer({ visible, images, initialIndex, title, onClose }: ImageViewerProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(initialIndex);
  const [zoomed, setZoomed] = useState(false);
  const list = useRef<FlatList<StoreImage>>(null);

  useEffect(() => {
    if (visible) {
      setIndex(initialIndex);
      setZoomed(false);
    }
  }, [visible, initialIndex]);

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / width);
    if (next !== index) {
      setIndex(next);
      setZoomed(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={() => onClose(index)}
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait']}
      testID="image-viewer"
    >
      <GestureHandlerRootView style={[styles.fill, styles.dark]}>
        <FlatList
          ref={list}
          data={images}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          initialScrollIndex={Math.min(initialIndex, Math.max(0, images.length - 1))}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          keyExtractor={(img, i) => img.files[0]?.url ?? String(i)}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onMomentumEnd}
          renderItem={({ item, index: i }) => (
            <ZoomableImage
              image={item}
              width={width}
              height={height}
              label={item.alt ?? `${title}, picture ${i + 1} of ${images.length}`}
              zoomed={zoomed && i === index}
              onZoomChange={setZoomed}
            />
          )}
        />
        <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
          <IconButton
            icon="close"
            variant="overlay"
            accessibilityLabel="Close pictures"
            onPress={() => onClose(index)}
          />
          {images.length > 1 ? (
            <View style={styles.counter}>
              <Text variant="labelSm" tone="inherit" style={styles.white} tabular>
                {index + 1} / {images.length}
              </Text>
            </View>
          ) : null}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dark: { backgroundColor: '#000000' },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  counter: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  white: { color: '#ffffff' },
});
