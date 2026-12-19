/**
 * PostgreSQL text and jsonb cannot hold U+0000: a query that carries one fails with an error
 * that would surface as a 500. Request input with a NUL byte is refused before it gets there.
 */
export function containsNul(value: unknown): boolean {
  // A stack, not recursion: a deeply nested body must not overflow.
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const item = pending.pop();
    if (typeof item === 'string') {
      if (item.includes('\u0000')) return true;
    } else if (typeof item === 'object' && item !== null && !ArrayBuffer.isView(item)) {
      for (const [key, child] of Object.entries(item)) pending.push(key, child);
    }
  }
  return false;
}
