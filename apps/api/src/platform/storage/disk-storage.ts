import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rename, rm, rmdir, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { StorageDriver, StoredFile } from './storage.types.js';

/**
 * Files on the server's disk (the `media` volume). Writes go to a temporary name in the same
 * directory and are renamed into place, so a reader never sees half a file. Keys arrive already
 * validated; the resolved path is still checked to be inside the root.
 */
export class DiskStorage implements StorageDriver {
  private readonly root: string;

  constructor(mediaDir: string) {
    this.root = resolve(mediaDir);
  }

  private pathOf(key: string): string {
    const path = resolve(join(this.root, key));
    if (!path.startsWith(this.root + sep)) throw new Error('Storage key escapes the media root');
    return path;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true, mode: 0o750 });
    const temp = `${path}.${randomBytes(6).toString('hex')}.part`;
    const handle = await open(temp, 'wx', 0o640);
    try {
      await handle.writeFile(data);
    } finally {
      await handle.close();
    }
    try {
      // link + unlink would refuse to replace; rename replaces, so check first.
      if (await exists(path)) throw new Error('Storage key already exists');
      await rename(temp, path);
    } catch (err) {
      await rm(temp, { force: true });
      throw err;
    }
  }

  async open(key: string): Promise<StoredFile | null> {
    const path = this.pathOf(key);
    try {
      const info = await stat(path);
      if (!info.isFile()) return null;
      return { stream: createReadStream(path), size: info.size };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async remove(keys: readonly string[]): Promise<void> {
    const dirs = new Set<string>();
    for (const key of keys) {
      const path = this.pathOf(key);
      await rm(path, { force: true });
      dirs.add(dirname(path));
    }
    // Drop directories that became empty; rmdir refuses (and we ignore it) when they are not.
    for (const dir of dirs) {
      if (dir !== this.root) await rmdir(dir).catch(() => {});
    }
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
