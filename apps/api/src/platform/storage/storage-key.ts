/**
 * Storage keys are made by the server from ids and random keys, never from user input: lower-case
 * letters, digits, `-` and `_` in each `/`-separated segment, and a short extension on the last
 * one. No dots elsewhere, no empty segment, no `..`, no leading slash, no backslash, no NUL.
 */
const SEGMENT = '[a-z0-9][a-z0-9_-]{0,63}';
const KEY_RE = new RegExp(`^${SEGMENT}(?:/${SEGMENT})*\\.[a-z0-9]{2,5}$`);
export const MAX_KEY_LENGTH = 256;

export class InvalidStorageKeyError extends Error {
  override readonly name = 'InvalidStorageKeyError';
}

export function assertStorageKey(key: string): void {
  if (key.length > MAX_KEY_LENGTH || !KEY_RE.test(key)) {
    throw new InvalidStorageKeyError('Invalid storage key');
  }
}
