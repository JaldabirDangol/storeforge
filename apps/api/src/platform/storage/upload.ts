import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  applyDecorators,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_IMAGE_UPLOAD_BYTES } from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { pipeline } from 'node:stream/promises';
import { ProblemException } from '../http/problem.exception.js';
import {
  ImageRejectedError,
  processImage,
  type ProcessOptions,
  type ProcessedImage,
} from './image-pipeline.js';
import type { StoredFile } from './storage.types.js';

/** What every image upload and every served image of the api share. */

/** Multipart framing adds a little to the file itself. */
const MAX_REQUEST_BYTES = MAX_IMAGE_UPLOAD_BYTES + 64 * 1024;

const payloadTooLarge = () =>
  new ProblemException({
    status: 413,
    code: 'PAYLOAD_TOO_LARGE',
    title: 'Payload Too Large',
    detail: `An image can be at most ${MAX_IMAGE_UPLOAD_BYTES / (1024 * 1024)} MB.`,
  });

/**
 * Refuses an oversized upload from its `Content-Length` before any of it is read (the 413 the
 * proxy gives at the edge, repeated here for requests that reach the api directly). A chunked
 * request without a length is stopped by the limit in the multipart parser instead.
 */
@Injectable()
export class UploadSizeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const length = Number(req.headers['content-length']);
    if (Number.isFinite(length) && length > MAX_REQUEST_BYTES) throw payloadTooLarge();
    return true;
  }
}

/** One image as the multipart field `file`, held in memory, within the size limit. */
export const ImageUpload = () =>
  applyDecorators(
    UseGuards(UploadSizeGuard),
    UseInterceptors(
      FileInterceptor('file', {
        storage: memoryStorage(),
        limits: {
          fileSize: MAX_IMAGE_UPLOAD_BYTES,
          files: 1,
          fields: 4,
          fieldSize: 2048,
          parts: 6,
        },
      }),
    ),
  );

const REJECTIONS = {
  unsupported_type: {
    code: 'UNSUPPORTED_IMAGE_TYPE',
    title: 'Only JPEG, PNG, WebP and AVIF images are accepted',
  },
  too_large_dimensions: { code: 'IMAGE_TOO_LARGE', title: 'The image has too many pixels' },
  corrupt: { code: 'INVALID_IMAGE', title: 'The file is not a readable image' },
} as const;

/** {@link processImage}, with a refused file as a 422 problem. */
export async function decodeImageUpload(
  buffer: Buffer,
  options?: ProcessOptions,
): Promise<ProcessedImage> {
  try {
    return await processImage(buffer, options);
  } catch (err) {
    if (err instanceof ImageRejectedError) {
      const { code, title } = REJECTIONS[err.reason];
      throw new ProblemException({
        status: 422,
        code,
        title,
        errors: [{ path: 'file', code: err.reason }],
      });
    }
    throw err;
  }
}

/** Sends a stored image with the headers that keep it an image and nothing else. */
export async function sendImage(
  res: Response,
  stored: StoredFile,
  contentType: string,
  cacheControl: string,
): Promise<void> {
  res.status(200);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', String(stored.size));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', cacheControl);
  try {
    await pipeline(stored.stream, res);
  } catch {
    // Headers are out already: all that is left is to drop the connection.
    res.destroy();
  }
}

/** The OpenAPI body of a route behind {@link ImageUpload} that takes only the file. */
export const PHOTO_UPLOAD_BODY = {
  schema: {
    type: 'object' as const,
    required: ['file'],
    properties: { file: { type: 'string' as const, format: 'binary' } },
  },
};
