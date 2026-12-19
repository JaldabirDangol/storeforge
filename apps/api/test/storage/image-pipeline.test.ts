/**
 * The image pipeline (SEC-UPLOAD-01 to 03, 05 at unit level): magic bytes decide the type,
 * re-encoding drops EXIF and appended payloads, the pixel budget refuses decompression bombs.
 */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  ImageRejectedError,
  MAX_IMAGE_PIXELS,
  processImage,
  sniffImageFormat,
} from '../../src/platform/storage/index.js';
import { SECRET_MARKER, SVG, jpegWithExif, png, webp } from '../support/images.js';

const reasonOf = async (data: Buffer) => {
  try {
    await processImage(data);
  } catch (err) {
    if (err instanceof ImageRejectedError) return err.reason;
    throw err;
  }
  return null;
};

describe('sniffImageFormat', () => {
  it('knows JPEG, PNG, WebP and AVIF from their first bytes', async () => {
    expect(sniffImageFormat(await jpegWithExif(10, 10))).toBe('jpeg');
    expect(sniffImageFormat(await png(10, 10))).toBe('png');
    expect(sniffImageFormat(await webp(10, 10))).toBe('webp');
    const avif = await sharp({ create: { width: 16, height: 16, channels: 3, background: 'red' } })
      .avif()
      .toBuffer();
    expect(sniffImageFormat(avif)).toBe('avif');
  });

  it('knows nothing else: SVG, GIF, HTML, PDF, executables, ZIP, empty', () => {
    const things: Buffer[] = [
      SVG,
      Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1'),
      Buffer.from('<!doctype html><script>alert(1)</script>'),
      Buffer.from('%PDF-1.7\n%....'),
      Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1'),
      Buffer.from('\x7fELF\x02\x01\x01\x00', 'latin1'),
      Buffer.from('PK\x03\x04', 'latin1'),
      Buffer.alloc(0),
    ];
    for (const t of things) expect(sniffImageFormat(t)).toBeNull();
  });
});

describe('processImage', () => {
  it('rejects non-images with unsupported_type, even when the bytes are an SVG named .png', async () => {
    expect(await reasonOf(SVG)).toBe('unsupported_type');
    expect(await reasonOf(Buffer.from('%PDF-1.7 not an image'))).toBe('unsupported_type');
  });

  it('rejects a file with image magic bytes and a corrupt body', async () => {
    const real = await png(200, 200);
    const broken = Buffer.concat([real.subarray(0, 60), Buffer.alloc(40, 0x41)]);
    expect(await reasonOf(broken)).toBe('corrupt');
    expect(await reasonOf(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]))).toBe('corrupt');
  });

  it('writes WebP and AVIF at several widths, never larger than the source', async () => {
    const out = await processImage(await png(1000, 500));
    expect(out.sourceFormat).toBe('png');
    expect(out.width).toBe(1000);
    expect(out.height).toBe(500);
    expect(out.files.map((f) => f.name)).toEqual([
      'w320.webp',
      'w320.avif',
      'w640.webp',
      'w640.avif',
      'w1000.webp',
      'w1000.avif',
    ]);
    for (const f of out.files) {
      const m = await sharp(f.data).metadata();
      // libvips reports AVIF files as `heif`.
      expect([m.format, m.width, m.height]).toEqual([
        f.format === 'avif' ? 'heif' : f.format,
        f.width,
        f.height,
      ]);
      expect(f.height).toBe(Math.round(f.width / 2));
      expect(f.contentType).toBe(f.format === 'webp' ? 'image/webp' : 'image/avif');
    }
  });

  it('shrinks a large image to 1600 wide and keeps a tiny one as it is', async () => {
    const big = await processImage(await png(3000, 1000));
    expect(big.width).toBe(1600);
    expect(big.files.map((f) => f.width)).toContain(1600);
    expect(Math.max(...big.files.map((f) => f.width))).toBe(1600);
    const tiny = await processImage(await png(100, 50));
    expect([...new Set(tiny.files.map((f) => f.width))]).toEqual([100]);
  });

  it('applies the EXIF orientation: a landscape file turned by 90 degrees becomes portrait', async () => {
    const out = await processImage(await jpegWithExif(400, 200, 6));
    expect([out.width, out.height]).toEqual([200, 400]);
  });

  it('strips EXIF, GPS and every other metadata block (SEC-UPLOAD-05)', async () => {
    const input = await jpegWithExif();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    expect(input.includes(Buffer.from(SECRET_MARKER))).toBe(true);
    const out = await processImage(input);
    for (const f of out.files) {
      const m = await sharp(f.data).metadata();
      expect(m.exif).toBeUndefined();
      expect(m.xmp).toBeUndefined();
      expect(m.icc).toBeUndefined();
      expect(f.data.includes(Buffer.from(SECRET_MARKER))).toBe(false);
      expect(f.data.includes(Buffer.from('GPS'))).toBe(false);
    }
  });

  it('drops a payload appended after the image: ZIP, script (SEC-UPLOAD-03)', async () => {
    const payload = Buffer.concat([
      Buffer.from('PK\x03\x04', 'latin1'),
      Buffer.from('<script>alert("POLYGLOT-PAYLOAD")</script>'),
      Buffer.alloc(64, 0x50),
    ]);
    const polyglot = Buffer.concat([await jpegWithExif(300, 300), payload]);
    expect(polyglot.includes(Buffer.from('POLYGLOT-PAYLOAD'))).toBe(true);
    const out = await processImage(polyglot);
    expect(out.files.length).toBeGreaterThan(0);
    for (const f of out.files) {
      expect(f.data.includes(Buffer.from('POLYGLOT-PAYLOAD'))).toBe(false);
      expect(f.data.includes(Buffer.from('PK\x03\x04', 'latin1'))).toBe(false);
      expect(f.data.includes(Buffer.from('<script'))).toBe(false);
      expect(['webp', 'heif']).toContain((await sharp(f.data).metadata()).format);
    }
  });

  it('refuses an image over the pixel budget before decoding it (SEC-UPLOAD-03)', async () => {
    const side = Math.ceil(Math.sqrt(MAX_IMAGE_PIXELS)) + 100;
    const bomb = await sharp({
      create: { width: side, height: side, channels: 3, background: '#000' },
      limitInputPixels: false,
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.length).toBeLessThan(10 * 1024 * 1024);
    expect(await reasonOf(bomb)).toBe('too_large_dimensions');
  }, 60_000);

  it('refuses an absurdly long, thin image', async () => {
    const thin = await sharp({
      create: { width: 20_001, height: 1, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer();
    expect(await reasonOf(thin)).toBe('too_large_dimensions');
  });
});
