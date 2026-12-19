import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { ADMIN } from './catalog.js';
import { nextIp, type Actor, type AuthTestEnv, type CallResult } from './auth.js';

/** A marker that must never be found in anything the server stores. */
export const SECRET_MARKER = 'SECRET-EXIF-MARKER-7f3a';

/** A JPEG with EXIF (a description carrying {@link SECRET_MARKER} and GPS coordinates). */
export async function jpegWithExif(width = 800, height = 600, orientation?: number) {
  return sharp({ create: { width, height, channels: 3, background: '#c0392b' } })
    .withExif({
      IFD0: { ImageDescription: SECRET_MARKER, Copyright: SECRET_MARKER },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '27/1 42/1 0/1', GPSLongitudeRef: 'E' },
    })
    .withMetadata(orientation ? { orientation } : {})
    .jpeg()
    .toBuffer();
}

export async function png(width = 400, height = 300, background = '#2980b9') {
  return sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();
}

export async function webp(width = 300, height = 300) {
  return sharp({ create: { width, height, channels: 3, background: '#27ae60' } })
    .webp()
    .toBuffer();
}

export const SVG = Buffer.from(
  '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
    '<script>alert(1)</script><rect width="10" height="10"/></svg>',
);

export interface UploadFile {
  data: Buffer;
  filename: string;
  contentType: string;
}

/** POSTs a multipart upload to a product's images as `actor` on the dashboard host. */
export function uploadImage(
  env: AuthTestEnv,
  actor: Actor | null,
  productId: string,
  file: UploadFile | null,
  fields: Record<string, string> = {},
  headers: Record<string, string> = {},
): Promise<CallResult> {
  let req = request(env.app.getHttpServer())
    .post(`${ADMIN}/products/${productId}/images`)
    .set('Host', env.config.adminHost)
    .set('Origin', env.config.adminOrigin)
    .set('X-Forwarded-For', nextIp());
  if (actor) req = req.set('Cookie', actor.cookie);
  for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
  for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
  if (file)
    req = req.attach('file', file.data, { filename: file.filename, contentType: file.contentType });
  return req.then((res) => ({
    status: res.status,
    body: (res.body ?? {}) as CallResult['body'],
    headers: res.headers as CallResult['headers'],
    setCookies: [],
  }));
}

/** GETs raw bytes from `host`. */
export async function getBytes(
  env: AuthTestEnv,
  host: string,
  path: string,
  cookie?: string,
): Promise<{ status: number; headers: Record<string, string>; body: Buffer }> {
  let req = request(env.app.getHttpServer())
    .get(path)
    .set('Host', host)
    .set('X-Forwarded-For', nextIp())
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
  if (cookie) req = req.set('Cookie', cookie);
  const res = await req;
  return {
    status: res.status,
    headers: res.headers as Record<string, string>,
    body: Buffer.isBuffer(res.body) ? res.body : Buffer.from(JSON.stringify(res.body ?? {})),
  };
}

/** Every file under `dir`, as paths relative to it. */
export function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(dir, full));
    }
  };
  walk(dir);
  return out.sort();
}
