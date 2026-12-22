import { imageSources, mediaUrl } from './media';

const STORE = 'https://shop.example.com';

describe('mediaUrl', () => {
  it('makes store-host paths absolute', () => {
    expect(mediaUrl('/api/v1/store/media/abc/w640.webp', STORE)).toBe(
      'https://shop.example.com/api/v1/store/media/abc/w640.webp',
    );
    expect(mediaUrl('/api/v1/store/logo/k/w320.webp', `${STORE}/`)).toBe(
      'https://shop.example.com/api/v1/store/logo/k/w320.webp',
    );
  });

  it('keeps https URLs and refuses anything else', () => {
    expect(mediaUrl('https://cdn.example.com/a.webp', STORE)).toBe(
      'https://cdn.example.com/a.webp',
    );
    expect(mediaUrl('//evil.example.com/a.webp', STORE)).toBeNull();
    expect(mediaUrl('javascript:alert(1)', STORE)).toBeNull();
    expect(mediaUrl(null, STORE)).toBeNull();
    expect(mediaUrl('/a.webp', '')).toBeNull();
  });
});

describe('imageSources', () => {
  it('lists WebP widths, smallest first', () => {
    expect(
      imageSources(
        [
          { width: 1024, format: 'webp', url: '/m/w1024.webp' },
          { width: 320, format: 'avif', url: '/m/w320.avif' },
          { width: 320, format: 'webp', url: '/m/w320.webp' },
        ],
        STORE,
      ),
    ).toEqual([
      { uri: `${STORE}/m/w320.webp`, width: 320 },
      { uri: `${STORE}/m/w1024.webp`, width: 1024 },
    ]);
  });
});
