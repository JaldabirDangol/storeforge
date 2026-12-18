import { getRandomValues } from 'node:crypto';

/**
 * UUID version 7 (RFC 9562): 48-bit Unix time in milliseconds, then random bits.
 * Ids sort by creation time, which keeps B-tree inserts local. PostgreSQL 16/17 have no
 * uuidv7(), so ids are generated here (PostgreSQL 18 has it built in).
 *
 * Within one process, ids made in the same millisecond still sort in creation order:
 * the 12 bits after the version act as a counter seeded with random bits.
 */
let lastMs = -1;
let counter = 0;

export function uuidv7(): string {
  const bytes = new Uint8Array(16);
  getRandomValues(bytes);

  let ms = Date.now();
  if (ms <= lastMs) {
    ms = lastMs;
    counter += 1;
    if (counter > 0xfff) {
      // Counter exhausted inside one millisecond: borrow the next millisecond.
      ms += 1;
      counter = ((bytes[6]! & 0x07) << 8) | bytes[7]!;
    }
  } else {
    // Seed the counter low (top bit clear) so it has room to grow.
    counter = ((bytes[6]! & 0x07) << 8) | bytes[7]!;
  }
  lastMs = ms;

  // 48-bit big-endian timestamp.
  bytes[0] = Math.floor(ms / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(ms / 2 ** 32) & 0xff;
  bytes[2] = (ms >>> 24) & 0xff;
  bytes[3] = (ms >>> 16) & 0xff;
  bytes[4] = (ms >>> 8) & 0xff;
  bytes[5] = ms & 0xff;
  // Version 7 plus the 12-bit counter.
  bytes[6] = 0x70 | ((counter >>> 8) & 0x0f);
  bytes[7] = counter & 0xff;
  // RFC 9562 variant (10xx).
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = Buffer.from(bytes).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for any canonical 8-4-4-4-12 hex UUID (any version). */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}
