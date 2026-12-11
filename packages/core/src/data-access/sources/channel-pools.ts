import type { Connection } from '../connection';
import {
  SOURCE_ADAPTERS,
  type OpenedSource,
  type SourceAdapter,
  type SourceDescriptor,
} from './source-port';

/**
 * The open connection pools of the channels' own sources, per server instance (#2781 PR 4).
 *
 * What is kept here is the source and its secret, opened as a pool: keyed by the source id, the
 * secret and the key it is under, so a new source or a rotated secret opens a new pool. Never whether a
 * channel or a grant is active: the edge reads both on every request before it asks for a pool.
 *
 * Bounded: at most `CHANNEL_POOLS_MAX` channels are open or opening. A further channel takes the
 * place of the least recently used pool that no request used within the grace period; when there
 * is none, it is refused (`at_capacity`). A pool unused for `IDLE_CLOSE_MS` is closed. A pool
 * taken out of the map is closed after `CLOSE_GRACE_MS`, so a request that already holds it can
 * finish.
 *
 * The Hypha channel never comes here: it keeps the app's own database (`db`), which honours the
 * preview branch database.
 */
export const CHANNEL_POOLS_MAX = 8;
export const IDLE_CLOSE_MS = 5 * 60_000;
export const CLOSE_GRACE_MS = 60_000;

export type ChannelSource = SourceDescriptor & {
  channelId: string;
  /** Where the connection secret is (`env:` or `enc:`). */
  secretRef: string;
  /** The key the secret is encrypted under (`enc:`), or null for `env:`. */
  secretKeyId: string | null;
  /** When the source row this was read from last changed (epoch seconds): newer wins. */
  version: number;
};

export type PoolFillLog = {
  event: 'channel_pool_fill';
  channelId: string;
  sourceId: string;
  sourceType: string;
  /** Key id for `enc:`, the scheme for `env:`; never a secret. */
  keyId: string;
  open: number;
};

type Entry = OpenedSource & {
  key: string;
  version: number;
  /** The order in which its prepare began: breaks a tie between equal versions. */
  began: number;
  idle: ReturnType<typeof setTimeout> | null;
  /** When a prepare or a query last used it (ms). */
  usedAt: number;
};

export type ChannelPoolsDeps = {
  /** Reads the source's connection secret (the app-tier secret store). */
  readSecret(secretRef: string): Promise<string>;
  adapters?: Readonly<Record<string, SourceAdapter>>;
  log?: (entry: PoolFillLog) => void;
  max?: number;
  idleCloseMs?: number;
  closeGraceMs?: number;
};

export class SourceUnavailableError extends Error {
  constructor(
    readonly code:
      | 'no_adapter'
      | 'not_open'
      | 'open_failed'
      | 'at_capacity'
      | 'superseded',
  ) {
    super(`channel source unavailable: ${code}`);
    this.name = 'SourceUnavailableError';
  }
}

/**
 * A pool serves one source with one secret: the source id, the secret's reference (a new `enc:`
 * row or another `env:` name is a new secret) and the key it is under (a re-encryption under a new
 * key). Any change opens a new pool.
 */
const keyOf = (source: ChannelSource) =>
  `${source.id}\u0000${source.secretRef}\u0000${source.secretKeyId ?? ''}`;

const unref = (timer: ReturnType<typeof setTimeout>) => {
  (timer as { unref?: () => void }).unref?.();
  return timer;
};

export function createChannelPools(deps: ChannelPoolsDeps) {
  const adapters = deps.adapters ?? SOURCE_ADAPTERS;
  const max = deps.max ?? CHANNEL_POOLS_MAX;
  const idleCloseMs = deps.idleCloseMs ?? IDLE_CLOSE_MS;
  const closeGraceMs = deps.closeGraceMs ?? CLOSE_GRACE_MS;
  const log =
    deps.log ?? ((entry: PoolFillLog) => console.info(JSON.stringify(entry)));
  // Insertion order is recency: a used entry is moved to the end.
  const pools = new Map<string, Entry>();
  const opening = new Map<string, Promise<Entry>>();
  let sequence = 0;

  // Pools taken out of the map: waiting out their grace period (`timer`), then closing (`closing`)
  // until the close settles, so `closeAll` can wait for it.
  const retiring = new Map<
    Entry,
    {
      timer: ReturnType<typeof setTimeout> | null;
      closing: Promise<void> | null;
    }
  >();
  // Raised by `closeAll`: a pool whose open began before it is closed, never installed.
  let generation = 0;
  // The newest source version installed per channel, kept after its pool closes: an older source
  // never comes back.
  const newest = new Map<string, number>();

  const retire = (entry: Entry) => {
    if (entry.idle) clearTimeout(entry.idle);
    const state: {
      timer: ReturnType<typeof setTimeout> | null;
      closing: Promise<void> | null;
    } = { timer: null, closing: null };
    state.timer = unref(
      setTimeout(() => {
        state.timer = null;
        state.closing = entry
          .close()
          .catch(() => undefined)
          .finally(() => retiring.delete(entry));
      }, closeGraceMs),
    );
    retiring.set(entry, state);
  };

  const remove = (channelId: string) => {
    const entry = pools.get(channelId);
    if (!entry) return;
    pools.delete(channelId);
    retire(entry);
  };

  /** Used within the grace period: a request may still be running on it. */
  const inUse = (entry: Entry) => Date.now() - entry.usedAt < closeGraceMs;

  const openingChannels = () =>
    [...opening.keys()].map((k) => k.slice(0, k.indexOf('\u0000')));
  const isOpening = (channelId: string) =>
    openingChannels().includes(channelId);

  /**
   * Refuses a channel that has no pool when the cap is reached and every pool is in use. Opens in
   * progress count, so a burst of new channels cannot pass the cap.
   */
  const makeRoom = (channelId: string) => {
    const taken = new Set([...pools.keys(), ...openingChannels()]);
    if (taken.has(channelId) || taken.size < max) return;
    for (const [other, entry] of pools) {
      // A channel whose replacement is opening keeps its place: closing its pool frees nothing.
      if (!inUse(entry) && !isOpening(other)) return remove(other);
    }
    throw new SourceUnavailableError('at_capacity');
  };

  /** Closes the channel's pool once no prepare or query used it for `idleCloseMs`. */
  const armIdle = (channelId: string, entry: Entry, delay: number) => {
    if (entry.idle) clearTimeout(entry.idle);
    entry.idle = unref(
      setTimeout(() => {
        if (pools.get(channelId) !== entry) return;
        const quietFor = Date.now() - entry.usedAt;
        if (quietFor < idleCloseMs)
          armIdle(channelId, entry, idleCloseMs - quietFor);
        else remove(channelId);
      }, delay),
    );
  };

  const touch = (channelId: string, entry: Entry) => {
    pools.delete(channelId);
    pools.set(channelId, entry);
    entry.usedAt = Date.now();
    armIdle(channelId, entry, idleCloseMs);
  };

  async function open(source: ChannelSource, began: number): Promise<Entry> {
    const adapter = adapters[source.sourceType];
    if (!adapter) throw new SourceUnavailableError('no_adapter');
    const secret = await deps.readSecret(source.secretRef);
    let opened: OpenedSource;
    try {
      opened = adapter.open(source, secret);
    } catch {
      throw new SourceUnavailableError('open_failed');
    }
    return {
      ...opened,
      key: keyOf(source),
      version: source.version,
      began,
      idle: null,
      usedAt: Date.now(),
    };
  }

  /** Puts a newly opened pool in the channel's place, unless a newer one is there. */
  const install = (source: ChannelSource, entry: Entry) => {
    const installed = pools.get(source.channelId);
    if (
      entry.version < (newest.get(source.channelId) ?? -Infinity) ||
      (installed &&
        installed.version === entry.version &&
        installed.began > entry.began)
    ) {
      // A newer source was installed while this one opened: drop this one. With no pool left in
      // the channel's place, the request has no source: it is refused, not reported prepared.
      retire(entry);
      if (!pools.has(source.channelId))
        throw new SourceUnavailableError('superseded');
      return;
    }
    // An older source or key held the channel's place: replace it.
    remove(source.channelId);
    touch(source.channelId, entry);
    newest.set(source.channelId, entry.version);
    log({
      event: 'channel_pool_fill',
      channelId: source.channelId,
      sourceId: source.id,
      sourceType: source.sourceType,
      keyId: source.secretKeyId ?? 'env',
      open: pools.size,
    });
  };

  return {
    /**
     * Makes sure the channel's source is open, so `connection` can answer synchronously. Opens a
     * pool when there is none for this source and key; one structured log line when it does.
     */
    async prepare(source: ChannelSource): Promise<void> {
      const key = keyOf(source);
      const existing = pools.get(source.channelId);
      // The same source and secret, or a request that read the registry before the open pool's
      // did: the open pool stays.
      if (
        existing &&
        (existing.key === key || source.version < existing.version)
      ) {
        existing.version = Math.max(existing.version, source.version);
        newest.set(
          source.channelId,
          Math.max(newest.get(source.channelId) ?? -Infinity, existing.version),
        );
        touch(source.channelId, existing);
        return;
      }
      // A source older than one already installed, with no pool open now: nothing to open.
      if (source.version < (newest.get(source.channelId) ?? -Infinity))
        throw new SourceUnavailableError('superseded');
      const flightKey = `${source.channelId}\u0000${key}`;
      let flight = opening.get(flightKey);
      if (!flight) {
        makeRoom(source.channelId);
        // Installed inside the flight: the channel's place stays counted until the pool is in
        // the map, so no other channel can take it in between.
        const startedIn = generation;
        flight = open(source, ++sequence)
          .then(async (entry) => {
            // `closeAll` ran while this one opened: close it, never install it.
            if (startedIn !== generation) {
              await entry.close().catch(() => undefined);
              throw new SourceUnavailableError('not_open');
            }
            install(source, entry);
            return entry;
          })
          .finally(() => opening.delete(flightKey));
        opening.set(flightKey, flight);
      }
      await flight;
    },

    /** The open pool of a prepared channel; throws when the edge did not prepare it. */
    connection(channelId: string): Connection {
      const entry = pools.get(channelId);
      if (!entry) throw new SourceUnavailableError('not_open');
      // A query counts as use: the pool is neither idle nor evicted while a request runs on it.
      entry.usedAt = Date.now();
      return entry.database;
    },

    /** Open channels, for tests and the log line. */
    size: () => pools.size,

    /** Closes every pool now (tests, shutdown). */
    async closeAll(): Promise<void> {
      generation += 1;
      const pending = [...opening.values()];
      const open = [...pools.values()];
      pools.clear();
      const closing: Promise<unknown>[] = [];
      for (const [entry, state] of retiring) {
        if (state.timer) {
          clearTimeout(state.timer);
          closing.push(entry.close().catch(() => undefined));
        } else if (state.closing) closing.push(state.closing);
      }
      retiring.clear();
      await Promise.all([
        ...open.map((entry) => {
          if (entry.idle) clearTimeout(entry.idle);
          return entry.close().catch(() => undefined);
        }),
        ...closing,
        // Opens still running: each closes its own pool when it finishes (see `prepare`).
        ...pending.map((flight) => flight.catch(() => undefined)),
      ]);
    },
  };
}

export type ChannelPools = ReturnType<typeof createChannelPools>;
