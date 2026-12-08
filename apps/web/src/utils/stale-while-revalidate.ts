import 'server-only';

import { after } from 'next/server';
import { getCache } from '@vercel/functions';

type Entry<T> = { value: T; storedAt: number };

const sharedCache = getCache({ namespace: 'hypha-swr' });
const localEntries = new Map<string, Entry<unknown>>();
const refreshing = new Map<string, Promise<unknown>>();

const LOADING_SUFFIX = ':loading';
const LOADING_POLL_MS = 1_000;
/** A stale local entry is already servable; don't let a slow shared read delay it. */
const STALE_SHARED_READ_TIMEOUT_MS = 250;

export class StaleWhileRevalidateBusyError extends Error {
  constructor(key: string) {
    super(`Cache entry ${key} is still loading on another instance`);
    this.name = 'StaleWhileRevalidateBusyError';
  }
}

function isEntry(value: unknown): value is Entry<unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    'value' in value &&
    typeof (value as { storedAt?: unknown }).storedAt === 'number'
  );
}

async function readShared(
  key: string,
  timeoutMs?: number,
): Promise<Entry<unknown> | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = sharedCache.get(key);
    const value =
      timeoutMs === undefined
        ? await read
        : await Promise.race([
            read,
            new Promise<undefined>((resolve) => {
              timer = setTimeout(() => resolve(undefined), timeoutMs);
            }),
          ]);
    return isEntry(value) ? value : undefined;
  } catch (error) {
    console.warn('[swr-cache] read %s failed', key, error);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

async function isLoadingElsewhere(key: string): Promise<boolean> {
  try {
    return Boolean(await sharedCache.get(key + LOADING_SUFFIX));
  } catch {
    return false;
  }
}

type ReadOptions<T> = {
  key: string;
  /** Entries older than this are served once more and refreshed after the response. */
  freshMs: number;
  /**
   * Soft ceiling on how long a stale hit may still be returned. Past this,
   * the entry is dropped and the caller blocks on a new load (or 503s) instead
   * of painting multi-day-old telemetry as current.
   */
  maxStaleMs?: number;
  /** How long the shared runtime cache keeps an entry at all. */
  ttlSeconds: number;
  load: () => Promise<T>;
  /** Partial results are returned but never stored. */
  shouldStore?: (value: T) => boolean;
  /** Drop a stored value that should not be served (e.g. poisoned payload). */
  isUsable?: (value: T) => boolean;
  /**
   * Coalesce cold misses across instances in a region: a load advertises
   * itself for `lockSeconds` (its worst-case duration), and other cold misses
   * wait up to `waitMs` for its result instead of starting the same load.
   */
  coalesce?: { waitMs: number; lockSeconds: number };
};

function refresh<T>({
  key,
  ttlSeconds,
  load,
  shouldStore,
  coalesce,
}: ReadOptions<T>): Promise<T> {
  const inFlight = refreshing.get(key);
  if (inFlight) return inFlight as Promise<T>;

  const loadingKey = key + LOADING_SUFFIX;
  const run = (async () => {
    if (coalesce) {
      await sharedCache
        .set(
          loadingKey,
          { startedAt: Date.now() },
          { ttl: coalesce.lockSeconds },
        )
        .catch(() => undefined);
    }
    const value = await load();
    if (!shouldStore || shouldStore(value)) {
      const entry: Entry<T> = { value, storedAt: Date.now() };
      localEntries.set(key, entry);
      await sharedCache
        .set(key, entry, { ttl: ttlSeconds })
        .catch((error: unknown) => {
          console.warn('[swr-cache] write %s failed', key, error);
        });
    }
    return value;
  })().finally(() => {
    refreshing.delete(key);
    if (coalesce) {
      void sharedCache.delete(loadingKey).catch(() => undefined);
    }
  });
  refreshing.set(key, run);
  return run;
}

/**
 * Waits while another instance is loading `key` and resolves with its stored
 * entry; `undefined` means nothing was loading. Throws
 * `StaleWhileRevalidateBusyError` when that load is still running after
 * `waitMs` or ended without storing, so callers retry later instead of all
 * starting the same load at once.
 *
 * Best effort: the runtime cache has no create-if-absent write, so instances
 * that check within the same moment can both miss the marker and both load.
 * That costs a duplicate query, not a wrong result.
 */
async function waitForLoadElsewhere(
  key: string,
  waitMs: number,
): Promise<Entry<unknown> | undefined> {
  if (!(await isLoadingElsewhere(key))) return undefined;
  const deadline = Date.now() + waitMs;
  do {
    const entry = await readShared(key);
    if (entry) return entry;
    if (Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, LOADING_POLL_MS));
  } while (await isLoadingElsewhere(key));
  const entry = await readShared(key);
  if (entry) return entry;
  throw new StaleWhileRevalidateBusyError(key);
}

/**
 * Stale-while-revalidate over the Vercel Runtime Cache (in-memory off Vercel).
 * Only a cold miss waits for `load`; stale hits refresh in `after()`, so the
 * response is never held open by the refresh.
 */
function entryAgeMs(entry: Entry<unknown>): number {
  return Date.now() - entry.storedAt;
}

export async function readStaleWhileRevalidate<T>(
  options: ReadOptions<T>,
): Promise<T> {
  const { key, freshMs, maxStaleMs, ttlSeconds, coalesce, isUsable } = options;
  const isFresh = (entry: Entry<unknown>) => entryAgeMs(entry) < freshMs;
  const isWithinMaxStale = (entry: Entry<unknown>) =>
    maxStaleMs === undefined || entryAgeMs(entry) < maxStaleMs;
  const valueIsUsable = (entry: Entry<unknown>) =>
    !isUsable || isUsable(entry.value as T);

  /**
   * Drop only the rejected generation. A concurrent refresh may have stored a
   * newer local/shared value while we awaited `readShared`; never wipe that.
   * Shared has no conditional delete, so re-read and delete only when the
   * shared entry is still the same rejected generation.
   */
  const dropRejected = (
    rejected: Entry<unknown>,
    reason: 'max-stale' | 'unusable',
  ) => {
    const localNow = localEntries.get(key);
    if (localNow && localNow.storedAt === rejected.storedAt) {
      localEntries.delete(key);
    }
    void (async () => {
      const localAfter = localEntries.get(key);
      if (localAfter && localAfter.storedAt > rejected.storedAt) return;
      const sharedNow = await readShared(key);
      if (!sharedNow || sharedNow.storedAt !== rejected.storedAt) return;
      const localLatest = localEntries.get(key);
      if (localLatest && localLatest.storedAt > rejected.storedAt) return;
      await sharedCache.delete(key).catch((error: unknown) => {
        console.warn('[swr-cache] delete %s (%s) failed', key, reason, error);
      });
    })();
  };

  let entry = localEntries.get(key);
  // Local entries expire like shared ones, so an instance whose refreshes
  // keep failing stops serving data past its TTL.
  if (entry && entryAgeMs(entry) >= ttlSeconds * 1000) {
    localEntries.delete(key);
    entry = undefined;
  }
  if (entry && (!isWithinMaxStale(entry) || !valueIsUsable(entry))) {
    const rejected = entry;
    dropRejected(
      rejected,
      !isWithinMaxStale(rejected) ? 'max-stale' : 'unusable',
    );
    entry = localEntries.get(key);
  }
  if (!entry || !isFresh(entry)) {
    const shared = await readShared(
      key,
      entry ? STALE_SHARED_READ_TIMEOUT_MS : undefined,
    );
    if (
      shared &&
      isWithinMaxStale(shared) &&
      valueIsUsable(shared) &&
      (!entry || shared.storedAt > entry.storedAt)
    ) {
      entry = shared;
      localEntries.set(key, shared);
    } else if (
      shared &&
      (!isWithinMaxStale(shared) || !valueIsUsable(shared))
    ) {
      dropRejected(
        shared,
        !isWithinMaxStale(shared) ? 'max-stale' : 'unusable',
      );
      entry = localEntries.get(key) ?? entry;
    }
  }

  if (!entry && coalesce && !refreshing.has(key)) {
    entry = await waitForLoadElsewhere(key, coalesce.waitMs);
    if (entry) {
      if (!isWithinMaxStale(entry) || !valueIsUsable(entry)) {
        dropRejected(
          entry,
          !isWithinMaxStale(entry) ? 'max-stale' : 'unusable',
        );
        entry = localEntries.get(key);
      } else {
        localEntries.set(key, entry);
      }
    }
  }

  if (!entry) {
    return structuredClone(await refresh(options));
  }

  if (!isFresh(entry)) {
    after(() =>
      refresh(options).catch((error: unknown) => {
        console.warn('[swr-cache] refresh %s failed', key, error);
      }),
    );
  }
  return structuredClone(entry.value as T);
}
