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
