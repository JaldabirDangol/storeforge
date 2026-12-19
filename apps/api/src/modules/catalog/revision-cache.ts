/**
 * A bounded in-memory cache whose entries are valid for one revision. The least recently used
 * entry goes first. Callers must not change what they get back.
 */
export class RevisionCache {
  private readonly entries = new Map<string, { revision: number; value: unknown }>();

  constructor(private readonly max: number) {}

  async get<T>(key: string, revision: number, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    const value = hit?.revision === revision ? (hit.value as T) : await load();
    this.entries.delete(key);
    this.entries.set(key, { revision, value });
    if (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value!);
    return value;
  }
}
