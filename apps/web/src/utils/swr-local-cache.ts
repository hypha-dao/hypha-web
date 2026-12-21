/**
 * Process-local SWR entries. Shared runtime cache is bounded by TTL; this
 * Map is not, so cap it and drop expired rows on write.
 */
export const SWR_LOCAL_CACHE_MAX_SIZE = 2048;

export type SwrLocalEntry<T = unknown> = {
  value: T;
  storedAt: number;
  ttlMs: number;
};

export function createSwrLocalCache(maxSize = SWR_LOCAL_CACHE_MAX_SIZE) {
  const entries = new Map<string, SwrLocalEntry>();

  const evictExpired = (now: number) => {
    for (const [key, entry] of entries) {
      if (now - entry.storedAt >= entry.ttlMs) {
        entries.delete(key);
      }
    }
  };

  const evictOverflow = () => {
    while (entries.size > maxSize) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  };

  return {
    get(key: string, now = Date.now()): SwrLocalEntry | undefined {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (now - entry.storedAt >= entry.ttlMs) {
        entries.delete(key);
        return undefined;
      }
      entries.delete(key);
      entries.set(key, entry);
      return entry;
    },
    set(key: string, entry: SwrLocalEntry, now = Date.now()) {
      evictExpired(now);
      entries.delete(key);
      entries.set(key, entry);
      evictOverflow();
    },
    delete(key: string) {
      entries.delete(key);
    },
    size() {
      return entries.size;
    },
    clear() {
      entries.clear();
    },
  };
}
