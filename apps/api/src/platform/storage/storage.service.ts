import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { DiskStorage } from './disk-storage.js';
import { S3Storage } from './s3-storage.js';
import { assertStorageKey } from './storage-key.js';
import type { StorageDriver, StoredFile } from './storage.types.js';

/**
 * File storage for every module (product images now, the store logo and invoices later). It
 * validates each key, then hands the work to the configured driver. Nothing here knows about
 * tenants: callers build keys that start with the tenant id so a store's files stay together.
 */
@Injectable()
export class StorageService {
  private readonly driver: StorageDriver;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.driver =
      config.storage.s3
        ? new S3Storage(config.storage.s3)
        : new DiskStorage(config.storage.mediaDir);
  }

  async put(key: string, data: Buffer): Promise<void> {
    assertStorageKey(key);
    await this.driver.put(key, data);
  }

  async open(key: string): Promise<StoredFile | null> {
    assertStorageKey(key);
    return this.driver.open(key);
  }

  async remove(keys: readonly string[]): Promise<void> {
    keys.forEach(assertStorageKey);
    await this.driver.remove(keys);
  }
}
