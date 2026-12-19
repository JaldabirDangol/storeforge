import type { Page } from '@storeforge/contracts';
import { z } from 'zod';
import { containsNul } from './nul.js';
import { ProblemException } from './problem.exception.js';

/** Cursor format version, so the encoding can change without misreading old cursors. */
const CURSOR_VERSION = 1;

const CursorEnvelope = z.strictObject({
  v: z.literal(CURSOR_VERSION),
  /** The list the cursor belongs to, for example `admin.products`. */
  s: z.string(),
  /** The keyset position: the sort values of the last row on the page. */
  k: z.unknown(),
});

export function invalidCursor(): ProblemException {
  return new ProblemException({
    status: 422,
    code: 'INVALID_CURSOR',
    title: 'Invalid cursor',
    detail: 'The cursor is malformed or belongs to another list. Start again without a cursor.',
    errors: [{ path: 'cursor', code: 'invalid_cursor' }],
  });
}

export interface CursorCodec<Key> {
  /** An opaque cursor for the position after `key`. */
  encode(key: Key): string;
  /** The position in `cursor`, `undefined` for the first page, or a 422 `INVALID_CURSOR`. */
  decode(cursor: string | undefined): Key | undefined;
}

/**
 * Opaque keyset cursors for one list endpoint: base64url JSON holding a version, the list's
 * scope and the sort values of the last row returned. Decoding checks all three, so a cursor
 * that is malformed, edited into the wrong shape, or taken from another list is a 422. So is a
 * NUL byte; key schemas bound their integers to what the column holds (`z.int32()`).
 *
 * Cursors are not signed: they carry only sort values the client has already seen, and every
 * query runs under the caller's tenant (RLS), so a cursor made for another tenant can only
 * select the caller's own rows.
 *
 * ```ts
 * const cursors = cursorCodec('admin.products', z.tuple([z.iso.datetime(), z.uuid()]));
 * const after = cursors.decode(query.cursor); // [createdAt, id] | undefined
 * ```
 */
export function cursorCodec<Key extends z.ZodType>(
  scope: string,
  keySchema: Key,
): CursorCodec<z.output<Key>> {
  return {
    encode(key) {
      const json = JSON.stringify({ v: CURSOR_VERSION, s: scope, k: keySchema.parse(key) });
      return Buffer.from(json, 'utf8').toString('base64url');
    },
    decode(cursor) {
      if (cursor === undefined) return undefined;
      if (!/^[A-Za-z0-9_-]+$/.test(cursor)) throw invalidCursor();
      let envelope: unknown;
      try {
        envelope = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      } catch {
        throw invalidCursor();
      }
      const parsed = CursorEnvelope.safeParse(envelope);
      if (!parsed.success || parsed.data.s !== scope) throw invalidCursor();
      const key = keySchema.safeParse(parsed.data.k);
      if (!key.success || containsNul(key.data)) throw invalidCursor();
      return key.data;
    },
  };
}

/**
 * Builds a list response from rows fetched with `limit + 1`: the extra row only tells whether
 * there is a next page and is not returned.
 *
 * ```ts
 * const rows = await tx.select()...where(after ? keysetAfter : undefined).limit(query.limit + 1);
 * return buildPage(rows, query.limit, (r) => [r.createdAt.toISOString(), r.id], cursors);
 * ```
 */
export function buildPage<Row, Key>(
  rows: readonly Row[],
  limit: number,
  keyOf: (row: Row) => Key,
  codec: CursorCodec<Key>,
): Page<Row> {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : [...rows];
  const last = data.at(-1);
  return {
    data,
    page: {
      nextCursor: hasMore && last !== undefined ? codec.encode(keyOf(last)) : null,
      hasMore,
    },
  };
}
