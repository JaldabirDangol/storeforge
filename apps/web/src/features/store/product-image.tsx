import type { StoreImage } from '@storeforge/contracts';

const srcSet = (image: StoreImage, format: 'avif' | 'webp') =>
  image.files
    .filter((f) => f.format === format)
    .map((f) => `${f.url} ${f.width}w`)
    .join(', ');

export interface ProductImageProps {
  image: StoreImage | null;
  /** Used when the merchant wrote no alt text. */
  alt: string;
  /** How wide the image is laid out, so the browser picks the smallest file that fits. */
  sizes: string;
  /** The first visible image of a page: fetched early, never lazy. */
  priority?: boolean;
  /** Shape and placement of the picture; square unless given. */
  className?: string;
  /** The picture can be shown, or never will be: its file has loaded or failed. */
  onSettled?: () => void;
}

/** A square product picture: AVIF with a WebP fallback, several widths, lazy unless `priority`. */
export function ProductImage({
  image,
  alt,
  sizes,
  priority = false,
  className = 'aspect-square w-full',
  onSettled,
}: ProductImageProps) {
  const webp = image?.files.filter((f) => f.format === 'webp') ?? [];
  const fallback = webp.at(Math.min(1, webp.length - 1)) ?? image?.files[0];
  if (!image || !fallback) {
    return <span aria-hidden="true" className={`block bg-surface-sunken ${className}`} />;
  }
  const avif = srcSet(image, 'avif');
  return (
    <picture>
      {avif ? <source type="image/avif" srcSet={avif} sizes={sizes} /> : null}
      <img
        src={fallback.url}
        srcSet={srcSet(image, 'webp') || undefined}
        sizes={sizes}
        width={image.width}
        height={image.height}
        alt={image.alt ?? alt}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
        onLoad={onSettled}
        onError={onSettled}
        className={`bg-surface-sunken object-cover ${className}`}
      />
    </picture>
  );
}
