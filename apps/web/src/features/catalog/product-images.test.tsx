import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProductImage } from './api';
import { ProductImages } from './product-images';
import { fail, fakeApi, ok, renderScreen } from './test-utils';

afterEach(cleanup);

const image = (id: string, position: number, altText: string | null = null): ProductImage => ({
  id,
  assetKey: id.repeat(32).slice(0, 32),
  altText,
  position,
  width: 640,
  height: 480,
  files: [{ width: 320, height: 240, format: 'webp', bytes: 10, url: `/api/v1/admin/media/${id}` }],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
});

const two = [image('a', 0, 'Front'), image('b', 1)];

function show(api = fakeApi(), images = two, canWrite = true) {
  const onChange = vi.fn();
  const onReload = vi.fn();
  renderScreen(
    <ProductImages
      productId="p1"
      images={images}
      etag='"3"'
      canWrite={canWrite}
      onChange={onChange}
      onReload={onReload}
    />,
    api,
  );
  return { api, onChange, onReload };
}

const picker = () => screen.findByLabelText('Choose images to upload');

describe('product images', () => {
  it('uploads files one after another with the newest ETag', async () => {
    const api = fakeApi({
      uploadImage: vi
        .fn()
        .mockResolvedValueOnce(ok(image('c', 0), '"4"'))
        .mockResolvedValueOnce(ok(image('d', 1), '"5"')),
    });
    const { onChange } = show(api, []);
    const files = [new File(['x'], 'a.png'), new File(['y'], 'b.png')];
    fireEvent.change(await picker(), { target: { files } });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(api.uploadImage).toHaveBeenNthCalledWith(2, 'p1', files[1], '"4"');
    expect(onChange.mock.calls[1]![0]).toHaveLength(2);
    expect(onChange.mock.calls[1]![1]).toBe('"5"');
  });

  it('refuses a file over 10 MB before sending it', async () => {
    const { api } = show();
    const big = new File(['x'], 'big.png');
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    fireEvent.change(await picker(), { target: { files: [big] } });
    expect(await screen.findByText(/big\.png: That file is too large/)).toBeTruthy();
    expect(api.uploadImage).not.toHaveBeenCalled();
  });

  it('reorders, edits the description and deletes', async () => {
    const api = fakeApi({
      reorderImages: vi.fn(async () => ok({ data: [two[1]!, two[0]!] }, '"4"')),
      updateImage: vi.fn(async () => ok(image('a', 0, 'Side'), '"4"')),
      deleteImage: vi.fn(async () => ok(null, '"4"')),
    });
    const { onChange } = show(api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Move up\s*image 2/ }));
    expect(api.reorderImages).toHaveBeenCalledWith('p1', ['b', 'a'], '"3"');

    const alt = screen.getByLabelText('Description of image 1');
    await user.clear(alt);
    await user.type(alt, 'Side{Enter}');
    expect(api.updateImage).toHaveBeenCalledWith('p1', 'a', 'Side', '"3"');

    await user.click(screen.getByRole('button', { name: /Delete\s*image 1/ }));
    await user.click(screen.getByRole('button', { name: 'Delete image' }));
    expect(api.deleteImage).toHaveBeenCalledWith('p1', 'a', '"3"');
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(3));
    expect(onChange.mock.calls[2]![0]).toMatchObject([{ id: 'b', position: 0 }]);
  });

  it('offers to reload when the product changed elsewhere', async () => {
    const api = fakeApi({
      reorderImages: vi.fn(async () => fail(412, 'PRECONDITION_FAILED', 'Changed')),
    });
    const { onReload } = show(api);
    await userEvent.click(await screen.findByRole('button', { name: /Move up\s*image 2/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Load the latest' }));
    expect(onReload).toHaveBeenCalled();
  });

  it('shows the pictures without controls to a read-only role', async () => {
    show(fakeApi(), two, false);
    expect(await screen.findByRole('img', { name: 'Front' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Upload|Delete|Move/ })).toBeNull();
  });
});
