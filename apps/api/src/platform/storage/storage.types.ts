import type { Readable } from 'node:stream';

/** A stored file opened for reading. The caller must consume or destroy `stream`. */
export interface StoredFile {
  stream: Readable;
  size: number;
}

/**
 * What a storage driver does. Keys are validated by {@link StorageService} before they reach a
 * driver, so a driver may trust them. A future S3-compatible driver implements the same three
 * operations.
 */
export interface StorageDriver {
  /** Writes `data` under `key`, replacing nothing: an existing key is an error. */
  put(key: string, data: Buffer): Promise<void>;
  /** Opens `key`, or returns null when there is no such file. */
  open(key: string): Promise<StoredFile | null>;
  /** Removes the keys; a missing key is not an error. */
  remove(keys: readonly string[]): Promise<void>;
}
