import { Image, type ImageContentFit } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { imageSources } from '../../api/media';
import type { StoreImage } from '../../api/types';
import { useTheme } from '../theme/theme';
import { Icon } from './Icon';

export interface ProductImageProps {
  image: StoreImage | null | undefined;
  /** Width / height. Product cards use 4 / 5 everywhere so grids line up. */
  aspectRatio?: number;
  contentFit?: ImageContentFit;
  /** Load first (above the fold). */
  priority?: boolean;
  /** Keeps recycled list cells from flashing the previous picture. */
  recyclingKey?: string;
  style?: StyleProp<ViewStyle>;
  /** Decorative by default: the card around it carries the label. */
  accessibilityLabel?: string;
}

/**
 * A product picture from the API's `StoreImage` (WebP widths on the store host). expo-image picks
 * the width that fits and caches it on disk. A missing picture shows a quiet placeholder.
 */
export function ProductImage({
  image,
  aspectRatio = 4 / 5,
  contentFit = 'cover',
  priority,
  recyclingKey,
  style,
  accessibilityLabel,
}: ProductImageProps) {
  const { colors, motion } = useTheme();
  const sources = imageSources(image?.files);
  return (
    <View style={[{ aspectRatio, backgroundColor: colors.surfaceSunken }, styles.box, style]}>
      {sources.length > 0 ? (
        <Image
          source={sources}
          style={StyleSheet.absoluteFill}
          contentFit={contentFit}
          transition={motion.reduced ? 0 : motion.duration.small}
          priority={priority ? 'high' : 'normal'}
          cachePolicy="memory-disk"
          recyclingKey={recyclingKey}
          accessible={Boolean(accessibilityLabel)}
          accessibilityLabel={accessibilityLabel ?? image?.alt ?? undefined}
        />
      ) : (
        <View style={styles.empty}>
          <Icon name="image-outline" size="xl" color="borderStrong" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', overflow: 'hidden' },
  empty: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
