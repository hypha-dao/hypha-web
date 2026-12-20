/**
 * Process-local TTL cache with in-flight coalescing.
 * Used for EnergyPPAv2 snapshots and Azure telemetry so concurrent
 * space-page requests share one expensive read.
 */
export type TtlCache<T> = {
  get(key: string): T | undefined;
  set(key: string, value: T, entryTtlMs?: number): void;
  getOrLoad(
    key: string,
    load: () => Promise<T>,
    shouldStore?: (value: T) => boolean,
    entryTtlMs?: number,
  ): Promise<T>;
  size(): number;
  clear(): void;
};

export function createTtlCache<T>(
  ttlMs: number,
  options: { maxSize?: number } = {},
): TtlCache<T> {
  const values = new Map<string, { expiresAt: number; value: T }>();
  const pending = new Map<string, Promise<T>>();
  const maxSize = options.maxSize;

  const evictExpired = (key: string) => {
    const entry = values.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      values.delete(key);
      return undefined;
    }
    return entry;
  };

  const touch = (key: string, entry: { expiresAt: number; value: T }) => {
    values.delete(key);
    values.set(key, entry);
  };

  const evictIfNeeded = () => {
    if (maxSize == null) return;
    while (values.size > maxSize) {
      const oldest = values.keys().next().value;
      if (oldest === undefined) break;
      values.delete(oldest);
    }
  };

  return {
    get(key) {
      const entry = evictExpired(key);
      if (!entry) return undefined;
      touch(key, entry);
      return entry.value;
    },
    set(key, value, entryTtlMs = ttlMs) {
      values.delete(key);
      values.set(key, { expiresAt: Date.now() + entryTtlMs, value });
      evictIfNeeded();
    },
    async getOrLoad(key, load, shouldStore, entryTtlMs = ttlMs) {
      const cached = this.get(key);
      if (cached !== undefined) return cached;

      const inFlight = pending.get(key);
      if (inFlight) return inFlight;

      const read = load()
        .then((value) => {
          if (!shouldStore || shouldStore(value)) {
            this.set(key, value, entryTtlMs);
          }
          return value;
        })
        .finally(() => {
          pending.delete(key);
        });

      pending.set(key, read);
      return read;
    },
    size() {
      return values.size;
    },
    clear() {
      values.clear();
      pending.clear();
    },
  };
}
