import 'server-only';

import { after } from 'next/server';
import { getCache } from '@vercel/functions';

import { createSwrLocalCache } from './swr-local-cache';

type Entry<T> = { value: T; storedAt: number };

const sharedCache = getCache({ namespace: 'hypha-swr' });
const localEntries = createSwrLocalCache();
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
      const storedAt = Date.now();
      const entry: Entry<T> = { value, storedAt };
      localEntries.set(key, {
        value,
        storedAt,
        ttlMs: ttlSeconds * 1000,
      });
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
 * Waits while another instance is loading `key` and resolves with a usable
 * stored entry; `undefined` means nothing was loading or the load finished
 * without a usable store. Throws `StaleWhileRevalidateBusyError` when that
 * load is still running after `waitMs`, so callers retry later instead of all
 * starting the same load at once.
 *
 * Rejected/stale shared entries are skipped while the load is still marked —
 * returning them early made the caller start a second cold load.
 *
 * Best effort: the runtime cache has no create-if-absent write, so instances
 * that check within the same moment can both miss the marker and both load.
 * That costs a duplicate query, not a wrong result.
 */
async function waitForLoadElsewhere(
  key: string,
  waitMs: number,
  isAcceptable: (entry: Entry<unknown>) => boolean,
): Promise<Entry<unknown> | undefined> {
  if (!(await isLoadingElsewhere(key))) return undefined;
  const deadline = Date.now() + waitMs;
  do {
    const entry = await readShared(key);
    if (entry && isAcceptable(entry)) return entry;
    if (Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, LOADING_POLL_MS));
  } while (await isLoadingElsewhere(key));
  const entry = await readShared(key);
  if (entry && isAcceptable(entry)) return entry;
  // An observed owner finished without storing (partial / rejected). Do
  // not start a second cold fill — waiters 503 and retry. `undefined` is
  // only for the initial check when no owner existed.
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
   * Drop only the rejected local generation. Do not delete shared — the
   * runtime cache has no conditional delete, so a wipe can remove a newer
   * write from another instance. Rejected shared entries are skipped on the
   * next read via maxStale / isUsable and expire with the TTL.
   */
  const dropRejected = (rejected: Entry<unknown>) => {
    const localNow = localEntries.get(key);
    if (localNow && localNow.storedAt === rejected.storedAt) {
      localEntries.delete(key);
    }
  };

  const rememberLocal = (candidate: Entry<unknown>) => {
    localEntries.set(key, {
      value: candidate.value,
      storedAt: candidate.storedAt,
      ttlMs: ttlSeconds * 1000,
    });
  };
  const fromLocal = (
    stored: { value: unknown; storedAt: number } | undefined,
  ): Entry<unknown> | undefined =>
    stored ? { value: stored.value, storedAt: stored.storedAt } : undefined;

  let local = localEntries.get(key);
  // Local entries expire like shared ones, so an instance whose refreshes
  // keep failing stops serving data past its TTL.
  if (local && entryAgeMs(local) >= ttlSeconds * 1000) {
    localEntries.delete(key);
    local = undefined;
  }
  let entry: Entry<unknown> | undefined = fromLocal(local);
  if (entry && (!isWithinMaxStale(entry) || !valueIsUsable(entry))) {
    dropRejected(entry);
    entry = fromLocal(localEntries.get(key));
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
      rememberLocal(shared);
    } else if (
      shared &&
      (!isWithinMaxStale(shared) || !valueIsUsable(shared))
    ) {
      dropRejected(shared);
      entry = fromLocal(localEntries.get(key)) ?? entry;
    }
  }

  if (!entry && coalesce && !refreshing.has(key)) {
    entry = await waitForLoadElsewhere(
      key,
      coalesce.waitMs,
      (candidate) => isWithinMaxStale(candidate) && valueIsUsable(candidate),
    );
    if (entry) rememberLocal(entry);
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
