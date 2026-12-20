import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { S3Storage } from '../../src/platform/storage/s3-storage.js';

/**
 * Runs against a small stand-in for S3. Set TEST_S3_ENDPOINT, TEST_S3_BUCKET,
 * TEST_S3_ACCESS_KEY and TEST_S3_SECRET_KEY to run the same cases against a real server.
 */
const real = process.env.TEST_S3_ENDPOINT;

const objects = new Map<string, Buffer>();
let server: Server | undefined;
let storage: S3Storage;

const fail = (status: number, code: string) =>
  [status, `<?xml version="1.0"?><Error><Code>${code}</Code></Error>`] as const;

beforeAll(async () => {
  let endpoint = real;
  if (!endpoint) {
    server = createServer((req, res) => {
      const path = new URL(req.url!, 'http://s3').pathname;
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const reply = (status: number, body: Buffer | string = '') => {
          res.writeHead(status, { 'content-length': Buffer.byteLength(body) });
          res.end(body);
        };
        if (req.method === 'PUT') {
          if (req.headers['if-none-match'] === '*' && objects.has(path)) {
            return reply(...fail(412, 'PreconditionFailed'));
          }
          objects.set(path, Buffer.concat(chunks));
          return reply(200);
        }
        if (req.method === 'DELETE') {
          objects.delete(path);
          return reply(204);
        }
        if (!path.startsWith('/media/')) return reply(...fail(404, 'NoSuchBucket'));
        const found = objects.get(path);
        return found ? reply(200, found) : reply(...fail(404, 'NoSuchKey'));
      });
    });
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  storage = make(endpoint, process.env.TEST_S3_BUCKET ?? 'media');
});

afterAll(() => {
  server?.close();
});

const make = (endpoint: string, bucket: string) =>
  new S3Storage({
    endpoint,
    bucket,
    region: 'us-east-1',
    accessKey: process.env.TEST_S3_ACCESS_KEY ?? 'test',
    secretKey: process.env.TEST_S3_SECRET_KEY ?? 'test-secret',
    forcePathStyle: true,
  });

async function read(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

describe('s3 storage', () => {
  const key = `test-${Date.now()}/product-images/a/w640.webp`;

  it('stores, opens and removes a file, and never replaces one', async () => {
    await storage.put(key, Buffer.from('picture'));
    const stored = (await storage.open(key))!;
    expect(stored.size).toBe(7);
    expect((await read(stored.stream)).toString()).toBe('picture');

    await expect(storage.put(key, Buffer.from('another'))).rejects.toThrow();
    expect((await read((await storage.open(key))!.stream)).toString()).toBe('picture');

    await storage.remove([key, 'never/was.png']);
    expect(await storage.open(key)).toBeNull();
  });

  it('reports a missing bucket as a fault, not as a missing file', async () => {
    const endpoint = real ?? `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
    await expect(make(endpoint, 'no-such-bucket').open(key)).rejects.toThrow();
  });
});
