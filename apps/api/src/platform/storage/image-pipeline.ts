import sharp from 'sharp';

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'avif';

/** Pixel budget of one upload, checked before decoding (a decompression bomb is refused). */
export const MAX_IMAGE_PIXELS = 40_000_000;
/** Longest side accepted; the database allows the same. */
export const MAX_IMAGE_SIDE = 20_000;
/** Widths generated, in pixels. A width above the source is skipped (no upscaling). */
export const IMAGE_WIDTHS = [320, 640, 1024, 1600] as const;

export type ImageRejection = 'unsupported_type' | 'too_large_dimensions' | 'corrupt';

/** The upload cannot be accepted as an image. `reason` is safe to show; the message is not. */
export class ImageRejectedError extends Error {
  override readonly name = 'ImageRejectedError';
  constructor(readonly reason: ImageRejection) {
    super(`Image rejected: ${reason}`);
  }
}

/**
 * The format from the file's first bytes (its "magic numbers"), or null. Never trusts the file
 * name or the declared content type. SVG, GIF, HTML, PDF and executables all come back null.
 */
export function sniffImageFormat(data: Uint8Array): ImageFormat | null {
  const b = data;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (
    b.length >= 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  ) {
    return 'png';
  }
  const ascii = (from: number, to: number) => Buffer.from(b.subarray(from, to)).toString('latin1');
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (b.length >= 12 && ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'avif' || brand === 'avis') return 'avif';
  }
  return null;
}

export interface ProcessedImageFile {
  /** `w640.webp`: the only file names the server ever stores or serves. */
  name: string;
  width: number;
  height: number;
  format: 'webp' | 'avif';
  contentType: string;
  data: Buffer;
}

export interface ProcessedImage {
  sourceFormat: ImageFormat;
  /** Size of the largest generated file. */
  width: number;
  height: number;
  files: ProcessedImageFile[];
}

const CONTENT_TYPES = { webp: 'image/webp', avif: 'image/avif' } as const;

// Decoding and encoding are CPU heavy: at most two uploads are processed at once per process.
const MAX_CONCURRENT = 2;
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await fn();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

/**
 * Turns an uploaded file into the files the server keeps. Checks the magic bytes, decodes the
 * picture within a pixel budget, applies its EXIF orientation, and writes new WebP and AVIF files
 * at several widths. Nothing of the original is kept: metadata (EXIF, GPS, ICC, XMP) and any
 * bytes appended after the image (a ZIP or a script in a polyglot) do not survive re-encoding.
 */
export interface ProcessOptions {
  /** Widths to write, in ascending order; the last one caps the decoded size. */
  widths?: readonly number[];
  formats?: readonly ('webp' | 'avif')[];
}

export async function processImage(
  upload: Buffer,
  options: ProcessOptions = {},
): Promise<ProcessedImage> {
  const sourceFormat = sniffImageFormat(upload);
  if (!sourceFormat) throw new ImageRejectedError('unsupported_type');
  return slot(async () => {
    try {
      return await encode(upload, sourceFormat, options);
    } catch (err) {
      if (err instanceof ImageRejectedError) throw err;
      const message = err instanceof Error ? err.message : '';
      throw new ImageRejectedError(
        /pixel limit/i.test(message) ? 'too_large_dimensions' : 'corrupt',
      );
    }
  });
}

async function encode(
  upload: Buffer,
  sourceFormat: ImageFormat,
  { widths: wanted = IMAGE_WIDTHS, formats = ['webp', 'avif'] }: ProcessOptions,
): Promise<ProcessedImage> {
  const input = { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'error' as const };
  const meta = await sharp(upload, input).metadata();
  if (!meta.width || !meta.height) throw new ImageRejectedError('corrupt');
  if (meta.width > MAX_IMAGE_SIDE || meta.height > MAX_IMAGE_SIDE) {
    throw new ImageRejectedError('too_large_dimensions');
  }
  // Decode once, upright and in sRGB, no wider than the largest size, to raw pixels.
  const { data: pixels, info } = await sharp(upload, input)
    .rotate()
    .resize({ width: wanted[wanted.length - 1]!, withoutEnlargement: true })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const widths = [...wanted.filter((w) => w < info.width), info.width];
  const raw = { width: info.width, height: info.height, channels: info.channels };
  const files: ProcessedImageFile[] = [];
  for (const width of widths) {
    for (const format of formats) {
      const pipeline = sharp(pixels, { raw }).resize({ width, withoutEnlargement: true });
      const { data, info: out } = await (
        format === 'webp'
          ? pipeline.webp({ quality: 80 })
          : pipeline.avif({ quality: 55, effort: 3 })
      ).toBuffer({ resolveWithObject: true });
      files.push({
        name: `w${out.width}.${format}`,
        width: out.width,
        height: out.height,
        format,
        contentType: CONTENT_TYPES[format],
        data,
      });
    }
  }
  return { sourceFormat, width: info.width, height: info.height, files };
}
