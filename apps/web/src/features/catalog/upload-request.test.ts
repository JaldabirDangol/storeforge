// @vitest-environment node
import { createApiClient } from '@storeforge/api-client';
import { describe, expect, it } from 'vitest';
import { createSettingsApi } from '../settings/api';
import { createCatalogApi } from './api';

/** The one request shape the screen fakes cannot check: a real multipart upload. */
describe('image upload requests', () => {
  it('sends the file as multipart field "file" with the ETag', async () => {
    const seen: Request[] = [];
    const client = createApiClient({
      baseUrl: 'https://admin.test',
      fetch: async (request) => {
        seen.push(request);
        return Response.json({}, { status: 201 });
      },
    });
    const file = new File(['abc'], 'a.png', { type: 'image/png' });
    await createCatalogApi(client).uploadImage('p1', file, '"3"');
    await createSettingsApi(client).uploadLogo(file, '"0"');

    expect(seen.map((r) => new URL(r.url).pathname)).toEqual([
      '/api/v1/admin/products/p1/images',
      '/api/v1/admin/settings/theme/logo',
    ]);
    for (const request of seen) {
      expect(request.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/);
      expect(((await request.formData()).get('file') as File).name).toBe('a.png');
    }
    expect(seen[0]!.headers.get('if-match')).toBe('"3"');
  });
});
