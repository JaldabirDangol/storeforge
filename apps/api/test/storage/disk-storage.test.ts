import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { InvalidStorageKeyError, assertStorageKey } from '../../src/platform/storage/index.js';
import { DiskStorage } from '../../src/platform/storage/disk-storage.js';
import { filesUnder } from '../support/images.js';

async function read(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

describe('storage keys', () => {
  it('accept the keys the server makes', () => {
    for (const key of [
      '0198c5a0-7b2e-7c1d-8e3f-123456789abc/product-images/0123456789abcdef0123456789abcdef/w640.webp',
      'a/b.png',
    ]) {
      expect(() => assertStorageKey(key)).not.toThrow();
    }
  });

  it('refuse traversal, absolute paths, odd characters, names the server never makes', () => {
    for (const key of [
      '../../etc/passwd.jpg',
      'a/../b.png',
      '/etc/passwd.png',
      'a//b.png',
      'a/b/.png',
      'a/.hidden/b.png',
      'a\\b.png',
      'a/b.png\0.jpg',
      'a/B.png',
      'a/b c.png',
      'a/b',
      'a/b.png/',
      'a/b.p',
      'a/b.toolongext',
      'a/%2e%2e/b.png',
      '',
      `${'a'.repeat(300)}.png`,
    ]) {
      expect(() => assertStorageKey(key), JSON.stringify(key)).toThrow(InvalidStorageKeyError);
    }
  });
});

describe('DiskStorage', () => {
  const root = () => mkdtempSync(join(tmpdir(), 'sf-disk-'));

  it('writes, reads and removes files, and tidies empty directories', async () => {
    const dir = root();
    const disk = new DiskStorage(dir);
    await disk.put('t/x/a.webp', Buffer.from('hello'));
    expect(filesUnder(dir)).toEqual(['t/x/a.webp']);
    const stored = await disk.open('t/x/a.webp');
    expect(stored?.size).toBe(5);
    expect((await read(stored!.stream)).toString()).toBe('hello');
    await disk.remove(['t/x/a.webp', 't/x/missing.webp']);
    expect(await disk.open('t/x/a.webp')).toBeNull();
    expect(filesUnder(dir)).toEqual([]);
  });

  it('never overwrites an existing key and leaves no partial file behind', async () => {
    const dir = root();
    const disk = new DiskStorage(dir);
    await disk.put('t/a.webp', Buffer.from('one'));
    await expect(disk.put('t/a.webp', Buffer.from('two'))).rejects.toThrow(/already exists/);
    expect(filesUnder(dir)).toEqual(['t/a.webp']);
    expect(readFileSync(join(dir, 't/a.webp')).toString()).toBe('one');
  });

  it('refuses a key that resolves outside the root even if validation were bypassed', async () => {
    const parent = root();
    const dir = join(parent, 'media');
    mkdirSync(dir);
    writeFileSync(join(parent, 'secret.txt'), 'secret');
    const disk = new DiskStorage(dir);
    await expect(disk.open('../secret.txt')).rejects.toThrow(/escapes/);
    await expect(disk.put('../evil.png', Buffer.from('x'))).rejects.toThrow(/escapes/);
    await expect(disk.remove(['../secret.txt'])).rejects.toThrow(/escapes/);
    expect(readFileSync(join(parent, 'secret.txt')).toString()).toBe('secret');
  });
});
