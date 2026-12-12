/**
 * Remembers the last value a getter computed and hands it back while the inputs it was computed
 * from are unchanged (compared with `Object.is`, one by one). Template getters run on every check
 * of their view; one that builds a new array each time makes the `@for` reading it diff a fresh
 * array and redo the work behind it on every pass, even though nothing it depends on moved.
 */
export class MnKeyedMemo<T> {
  /** The inputs the cached value was computed from, or null before the first computation. */
  private keys: readonly unknown[] | null = null;
  /** The cached value; only meaningful once `keys` is set. */
  private value: T | undefined;

  /**
   * Returns the cached value when every key equals the one it was computed from, otherwise
   * computes, caches and returns a new one.
   * @param keys - Everything the value depends on, in a fixed order.
   * @param compute - Produces the value from scratch.
   * @returns The cached or freshly computed value.
   */
  get(keys: readonly unknown[], compute: () => T): T {
    const previous = this.keys;
    if (
      previous !== null &&
      previous.length === keys.length &&
      previous.every((key, index) => Object.is(key, keys[index]))
    ) {
      return this.value as T;
    }
    this.value = compute();
    this.keys = keys;
    return this.value;
  }

  /** Forgets the cached value, so the next `get` computes afresh. */
  clear(): void {
    this.keys = null;
    this.value = undefined;
  }
}
