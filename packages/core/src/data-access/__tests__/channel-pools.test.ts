import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@hypha-platform/storage-postgres', () => ({
  createDatabase: vi.fn(),
}));

import {
  createChannelPools,
  SourceUnavailableError,
  type ChannelSource,
  type PoolFillLog,
} from '../sources/channel-pools';
import { neonPooledUrl, type SourceAdapter } from '../sources/source-port';

const source = (
  channelId: string,
  over: Partial<ChannelSource> = {},
): ChannelSource => ({
  id: `source-${channelId}`,
  channelId,
  sourceType: 'postgres',
  provider: 'neon',
  secretRef: `enc:${channelId}`,
  secretKeyId: 'app1',
  version: 1,
  ...over,
});

function harness(over: { max?: number; idleCloseMs?: number } = {}) {
  const opened: { secret: string; closed: boolean; database: object }[] = [];
  const adapter: SourceAdapter = {
    open: (_source, secret) => {
      const entry = { secret, closed: false, database: { secret } };
      opened.push(entry);
      return {
        database: entry.database as never,
        close: async () => {
          entry.closed = true;
        },
      };
    },
  };
  const logs: PoolFillLog[] = [];
  const readSecret = vi.fn(async (ref: string) => `postgres://${ref}`);
  const pools = createChannelPools({
    readSecret,
    adapters: { postgres: adapter },
    log: (entry) => logs.push(entry),
    closeGraceMs: 10,
    ...over,
  });
  return { pools, opened, logs, readSecret };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('channel pools (per server instance)', () => {
  it('opens a pool once per source and key, with one log line on a fill; never a secret in it', async () => {
    const { pools, opened, logs, readSecret } = harness();
    await pools.prepare(source('a'));
    await pools.prepare(source('a'));
    expect(opened).toHaveLength(1);
    expect(readSecret).toHaveBeenCalledTimes(1);
    expect(pools.connection('a')).toBe(opened[0]!.database);
    expect(logs).toEqual([
      {
        event: 'channel_pool_fill',
        channelId: 'a',
        sourceId: 'source-a',
        sourceType: 'postgres',
        keyId: 'app1',
        open: 1,
      },
    ]);
    expect(JSON.stringify(logs)).not.toContain('postgres://');
  });

  it('a rotated key or a new source opens a new pool and retires the old one', async () => {
    vi.useFakeTimers();
    const { pools, opened } = harness();
    await pools.prepare(source('a'));
    await pools.prepare(source('a', { secretKeyId: 'app2' }));
    expect(opened).toHaveLength(2);
    expect(pools.connection('a')).toBe(opened[1]!.database);
    // Closed after the grace period, so a request holding it can finish.
    expect(opened[0]!.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(opened[0]!.closed).toBe(true);
    await pools.prepare(source('a', { id: 'source-a2', secretKeyId: 'app2' }));
    expect(opened).toHaveLength(3);
  });

  it('is bounded: over the cap the least recently used channel is closed', async () => {
    vi.useFakeTimers();
    const { pools, opened } = harness({ max: 2 });
    await pools.prepare(source('a'));
    await pools.prepare(source('b'));
    await vi.advanceTimersByTimeAsync(20); // past the grace period: no request on them now
    await pools.prepare(source('a')); // a is now the most recent
    await pools.prepare(source('c'));
    expect(pools.size()).toBe(2);
    expect(() => pools.connection('b')).toThrow(SourceUnavailableError);
    expect(pools.connection('a')).toBe(opened[0]!.database);
    await vi.advanceTimersByTimeAsync(20);
    expect(opened[1]!.closed).toBe(true);
  });

  it('closes a pool left idle', async () => {
    vi.useFakeTimers();
    const { pools, opened } = harness({ idleCloseMs: 1000 });
    await pools.prepare(source('a'));
    await vi.advanceTimersByTimeAsync(1500);
    expect(() => pools.connection('a')).toThrow(SourceUnavailableError);
    expect(opened[0]!.closed).toBe(true);
  });

  it('two requests at once open one pool', async () => {
    const { pools, opened } = harness();
    await Promise.all([pools.prepare(source('a')), pools.prepare(source('a'))]);
    expect(opened).toHaveLength(1);
  });

  it('fails closed: no prepared pool, no adapter, a secret that cannot be read', async () => {
    const { pools } = harness();
    expect(() => pools.connection('nope')).toThrow(SourceUnavailableError);
    await expect(
      pools.prepare(source('a', { sourceType: 'mysql' })),
    ).rejects.toMatchObject({ code: 'no_adapter' });
    const failing = createChannelPools({
      readSecret: async () => {
        throw new Error('wrong key');
      },
      adapters: { postgres: { open: vi.fn() as never } },
      log: () => undefined,
    });
    await expect(failing.prepare(source('a'))).rejects.toThrow();
    expect(() => failing.connection('a')).toThrow(SourceUnavailableError);
  });
});

describe('the Neon adapter detail: the pooled host', () => {
  it('moves an endpoint host to its -pooler host, keeping the rest', () => {
    expect(
      neonPooledUrl(
        'postgresql://u:p@ep-cool-name-123456.eu-central-1.aws.neon.tech/db?sslmode=require',
      ),
    ).toBe(
      'postgresql://u:p@ep-cool-name-123456-pooler.eu-central-1.aws.neon.tech/db?sslmode=require',
    );
  });

  it('leaves a pooler host, another host and a non-URL alone', () => {
    const pooled =
      'postgresql://u:p@ep-x-1-pooler.eu-central-1.aws.neon.tech/db';
    expect(neonPooledUrl(pooled)).toBe(pooled);
    expect(neonPooledUrl('postgresql://u:p@localhost:5432/db')).toBe(
      'postgresql://u:p@localhost:5432/db',
    );
    expect(neonPooledUrl('not a url')).toBe('not a url');
  });
});

describe('channel pools: a new secret under the same key', () => {
  it('a source whose secret reference changes (same key) opens a new pool', async () => {
    const { pools, opened } = harness();
    await pools.prepare(source('a', { secretRef: 'enc:one' }));
    await pools.prepare(source('a', { secretRef: 'enc:two' }));
    expect(opened.map((o) => o.secret)).toEqual([
      'postgres://enc:one',
      'postgres://enc:two',
    ]);
  });
});

describe('channel pools: a running request keeps its pool (review fixes)', () => {
  it('at the cap with every pool in use, a further channel is refused; a quiet pool makes room', async () => {
    vi.useFakeTimers();
    const { pools, opened } = harness({ max: 1 });
    await pools.prepare(source('a'));
    // A request is running on channel a: b may not take its pool, and may not exceed the cap.
    await expect(pools.prepare(source('b'))).rejects.toMatchObject({
      code: 'at_capacity',
    });
    expect(pools.size()).toBe(1);
    expect(opened).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20);
    await pools.prepare(source('b'));
    expect(pools.size()).toBe(1);
    expect(() => pools.connection('a')).toThrow(SourceUnavailableError);
  });

  it('a quiet pool whose replacement is opening gives its place to no one else', async () => {
    vi.useFakeTimers();
    const { pools, opened } = harness({ max: 1 });
    await pools.prepare(source('a'));
    await vi.advanceTimersByTimeAsync(20);
    const replacing = pools.prepare(source('a', { secretKeyId: 'app2' }));
    await expect(pools.prepare(source('b'))).rejects.toMatchObject({
      code: 'at_capacity',
    });
    await replacing;
    expect(pools.size()).toBe(1);
    expect(opened).toHaveLength(2);
  });

  it('no channel takes the place in the ticks between an open and its install', async () => {
    // Ask for another channel after each possible number of microtasks following the open.
    for (let ticks = 0; ticks < 12; ticks++) {
      let other: Promise<unknown> = Promise.resolve();
      const later = (n: number, run: () => void) =>
        queueMicrotask(() => (n ? later(n - 1, run) : run()));
      const pools = createChannelPools({
        readSecret: async (ref) => ref,
        adapters: {
          postgres: {
            open: (_s, secret) => {
              if (secret === 'replacement')
                later(ticks, () => {
                  other = pools.prepare(source('b')).catch(() => undefined);
                });
              return { database: {} as never, close: async () => undefined };
            },
          },
        },
        log: () => undefined,
        max: 1,
        closeGraceMs: 0,
      });
      await pools.prepare(source('a'));
      await pools.prepare(source('a', { secretRef: 'replacement' }));
      // Every queued tick has run before the other request is awaited.
      await new Promise((resolve) => setImmediate(resolve));
      await other;
      expect(pools.size(), `after ${ticks} ticks`).toBe(1);
      await pools.closeAll();
    }
  });

  it('an older source never comes back after the newer pool closed as idle', async () => {
    vi.useFakeTimers();
    const { pools, opened } = harness({ idleCloseMs: 1000 });
    await pools.prepare(source('a', { id: 'new', version: 2 }));
    await vi.advanceTimersByTimeAsync(1500);
    expect(() => pools.connection('a')).toThrow(SourceUnavailableError);
    await expect(
      pools.prepare(source('a', { id: 'old', version: 1 })),
    ).rejects.toMatchObject({ code: 'superseded' });
    expect(opened).toHaveLength(1);
    await pools.prepare(source('a', { id: 'new', version: 2 }));
    expect(pools.connection('a')).toBe(opened[1]!.database);
  });

  const slowPools = (slowRef: string, over: { idleCloseMs?: number } = {}) => {
    let release: () => void = () => undefined;
    const pools = createChannelPools({
      readSecret: async (ref) => {
        if (ref === slowRef)
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        return ref;
      },
      adapters: {
        postgres: {
          open: (_s, secret) => ({
            database: { secret } as never,
            close: async () => undefined,
          }),
        },
      },
      log: () => undefined,
      closeGraceMs: 10,
      ...over,
    });
    return { pools, release: () => release() };
  };

  it('an older open that finishes after the newer pool closed is refused, not reported prepared', async () => {
    vi.useFakeTimers();
    const { pools, release } = slowPools('enc:old', { idleCloseMs: 1000 });
    const settled = pools
      .prepare(source('a', { secretRef: 'enc:old', version: 1 }))
      .catch((error: unknown) => error);
    await pools.prepare(source('a', { secretRef: 'enc:new', version: 2 }));
    await vi.advanceTimersByTimeAsync(1500); // the newer pool closes as idle
    release();
    expect(await settled).toMatchObject({ code: 'superseded' });
    expect(() => pools.connection('a')).toThrow(SourceUnavailableError);
  });

  it('reusing a pool for a newer source raises the newest version too', async () => {
    const { pools, release } = slowPools('enc:b');
    await pools.prepare(source('a', { secretRef: 'enc:a', version: 1 }));
    // The channel moves to B (version 2), whose open is slow; then back to A (version 3), whose
    // open pool is reused.
    const slowB = pools
      .prepare(source('a', { secretRef: 'enc:b', version: 2 }))
      .catch((error: unknown) => error);
    await pools.prepare(source('a', { secretRef: 'enc:a', version: 3 }));
    release();
    await slowB;
    expect(pools.connection('a')).toEqual({ secret: 'enc:a' });
  });

  it('closeAll waits for a pool already closing at the end of its grace period', async () => {
    vi.useFakeTimers();
    let finish: () => void = () => undefined;
    let closed = false;
    let closes = 0;
    const pools = createChannelPools({
      readSecret: async (ref) => ref,
      adapters: {
        postgres: {
          open: (_s, secret) => ({
            database: { secret } as never,
            // The first pool's close is slow; the others close at once.
            close: () =>
              closes++ > 0
                ? Promise.resolve()
                : new Promise<void>((resolve) => {
                    finish = () => {
                      closed = true;
                      resolve();
                    };
                  }),
          }),
        },
      },
      log: () => undefined,
      closeGraceMs: 10,
    });
    await pools.prepare(source('a'));
    await pools.prepare(source('a', { secretKeyId: 'app2' })); // retires the first
    await vi.advanceTimersByTimeAsync(20); // its close has started, not finished
    let done = false;
    const all = pools.closeAll().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    finish();
    await all;
    expect(closed).toBe(true);
  });

  it('a pool still opening when closeAll runs is closed, never installed', async () => {
    let release: () => void = () => undefined;
    const closes: string[] = [];
    const pools = createChannelPools({
      readSecret: async (ref) => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return ref;
      },
      adapters: {
        postgres: {
          open: (_s, secret) => ({
            database: { secret } as never,
            close: async () => {
              closes.push(secret);
            },
          }),
        },
      },
      log: () => undefined,
    });
    const preparing = pools
      .prepare(source('a', { secretRef: 'enc:late' }))
      .catch((error: unknown) => error);
    const all = pools.closeAll();
    release();
    await all;
    expect(await preparing).toMatchObject({ code: 'not_open' });
    expect(closes).toEqual(['enc:late']);
    expect(() => pools.connection('a')).toThrow(SourceUnavailableError);
  });

  it('closeAll also closes pools still in their grace period', async () => {
    const { pools, opened } = harness();
    await pools.prepare(source('a'));
    await pools.prepare(source('a', { secretKeyId: 'app2' }));
    await pools.closeAll();
    expect(opened.map((o) => o.closed)).toEqual([true, true]);
  });

  it('channels still opening count against the cap', async () => {
    const { pools, opened } = harness({ max: 1 });
    const first = pools.prepare(source('a'));
    await expect(pools.prepare(source('b'))).rejects.toMatchObject({
      code: 'at_capacity',
    });
    await first;
    expect(opened).toHaveLength(1);
  });

  it('a request that read an older registry row does not bring the old source back', async () => {
    const { pools, opened } = harness();
    await pools.prepare(source('a', { id: 'new', version: 2 }));
    // A slower request read the replaced row, and only now asks for its pool.
    await pools.prepare(source('a', { id: 'old', version: 1 }));
    expect(opened).toHaveLength(1);
    expect(pools.connection('a')).toBe(opened[0]!.database);
  });

  it('a query counts as use: a pool queried within the idle period is not closed as idle', async () => {
    vi.useFakeTimers();
    const { pools, opened } = harness({ idleCloseMs: 1000 });
    await pools.prepare(source('a'));
    await vi.advanceTimersByTimeAsync(800);
    pools.connection('a');
    await vi.advanceTimersByTimeAsync(800);
    expect(pools.connection('a')).toBe(opened[0]!.database);
    await vi.advanceTimersByTimeAsync(1100);
    expect(() => pools.connection('a')).toThrow(SourceUnavailableError);
  });

  it('a slow open of an old secret never replaces the pool of a newer one', async () => {
    let releaseOld: () => void = () => undefined;
    const opened: string[] = [];
    const pools = createChannelPools({
      readSecret: async (ref) => {
        if (ref === 'enc:old')
          await new Promise<void>((resolve) => {
            releaseOld = resolve;
          });
        return ref;
      },
      adapters: {
        postgres: {
          open: (_s, secret) => {
            opened.push(secret);
            return {
              database: { secret } as never,
              close: async () => undefined,
            };
          },
        },
      },
      log: () => undefined,
      closeGraceMs: 10,
    });
    const old = pools.prepare(source('a', { secretRef: 'enc:old' }));
    await pools.prepare(source('a', { secretRef: 'enc:new' }));
    releaseOld();
    await old;
    expect(opened).toEqual(['enc:new', 'enc:old']);
    expect(pools.connection('a')).toEqual({ secret: 'enc:new' });
  });
});
