/**
 * What of a search may be counted: the words in lower case, or null for anything that could name
 * a person (an email address, a phone or other long number) or is not worth counting.
 */
export function recordableTerm(query: string): string | null {
  const term = query.toLowerCase().replace(/\s+/g, ' ').trim();
  if (term.length < 2 || term.length > 60) return null;
  if (term.includes('@')) return null;
  // Six digits or more, however they are spaced: a phone, order or card number.
  if ((term.match(/\p{Nd}/gu)?.length ?? 0) >= 6) return null;
  return term;
}
