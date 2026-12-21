import { describe, expect, it } from 'vitest';
import { parseVideoUrl, ProductUpdate, StoreSettingsUpdate } from '../src/index.js';

describe('video links', () => {
  const youtube = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ';
  it.each([
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com/watch?t=3&v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ?si=x',
    'https://m.youtube.com/shorts/dQw4w9WgXcQ',
  ])('reads %s', (url) => {
    expect(parseVideoUrl(url)).toEqual({ provider: 'youtube', embedUrl: youtube });
  });

  it('reads Vimeo links', () => {
    expect(parseVideoUrl('https://vimeo.com/76979871')?.embedUrl).toBe(
      'https://player.vimeo.com/video/76979871',
    );
  });

  it.each([
    'http://youtu.be/dQw4w9WgXcQ',
    'javascript:alert(1)',
    'https://evil.example/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://youtu.be@evil.example/dQw4w9WgXcQ',
    'https://youtube.com/watch?v=short',
    'https://youtu.be/dQw4w9WgXcQ"onload="x',
  ])('refuses %s', (url) => {
    expect(parseVideoUrl(url)).toBeNull();
    expect(ProductUpdate.safeParse({ videoUrl: url }).success).toBe(false);
  });
});

describe('analytics ids', () => {
  it('accepts the providers’ shapes and nothing that could change an address', () => {
    expect(StoreSettingsUpdate.safeParse({ gaMeasurementId: 'G-ABC123DEF4' }).success).toBe(true);
    expect(StoreSettingsUpdate.safeParse({ metaPixelId: '1234567890' }).success).toBe(true);
    expect(StoreSettingsUpdate.safeParse({ gaMeasurementId: 'G-1&x=2' }).success).toBe(false);
    expect(StoreSettingsUpdate.safeParse({ metaPixelId: "1');alert(1)//" }).success).toBe(false);
  });
});
