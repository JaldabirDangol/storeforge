import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import type { S3Settings } from '../config/index.js';
import type { StorageDriver, StoredFile } from './storage.types.js';

/**
 * Files in an S3-compatible bucket (AWS S3, Cloudflare R2, RustFS and others). The bucket stays
 * private: images are served through the api, as with the disk driver.
 */
export class S3Storage implements StorageDriver {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(settings: S3Settings) {
    this.bucket = settings.bucket;
    this.client = new S3Client({
      region: settings.region,
      ...(settings.endpoint ? { endpoint: settings.endpoint } : {}),
      forcePathStyle: settings.forcePathStyle,
      credentials: {
        accessKeyId: settings.accessKey,
        secretAccessKey: settings.secretKey,
      },
      // The SDK's extra checksums are refused by several S3-compatible services.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async put(key: string, data: Buffer): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        // Replaces nothing: the service refuses an existing key.
        IfNoneMatch: '*',
      }),
    );
  }

  async open(key: string): Promise<StoredFile | null> {
    try {
      const found = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return { stream: found.Body as Readable, size: found.ContentLength! };
    } catch (err) {
      // A missing bucket or a wrong key is a fault to report, not a missing file.
      if (err instanceof NoSuchKey) return null;
      throw err;
    }
  }

  async remove(keys: readonly string[]): Promise<void> {
    // One by one: the bulk call differs between S3-compatible services.
    for (const key of keys) {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    }
  }
}
