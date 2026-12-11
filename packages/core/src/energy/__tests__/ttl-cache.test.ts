import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTtlCache } from '../server/ttl-cache';

describe('createTtlCache', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns cached values until they expire', () => {
    vi.useFakeTimers();
    const cache = createTtlCache<string>(1_000);
    cache.set('ponta', 'ready');
    expect(cache.get('ponta')).toBe('ready');
    vi.advanceTimersByTime(999);
    expect(cache.get('ponta')).toBe('ready');
    vi.advanceTimersByTime(2);
    expect(cache.get('ponta')).toBeUndefined();
  });

  it('honours a per-entry TTL and evicts the least-recent key at maxSize', () => {
    vi.useFakeTimers();
    const cache = createTtlCache<string>(1_000, { maxSize: 2 });
    cache.set('keep', 'long', 10_000);
    cache.set('drop', 'short', 1_000);
    vi.advanceTimersByTime(1_001);
    expect(cache.get('keep')).toBe('long');
    expect(cache.get('drop')).toBeUndefined();

    cache.set('a', '1');
    cache.set('b', '2');
    cache.get('a');
    cache.set('c', '3');
    expect(cache.get('a')).toBe('1');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toBe('3');
  });

  it('coalesces concurrent loads and skips storing failed sentinels', async () => {
    const cache = createTtlCache<string | null>(5_000);
    let loads = 0;
    const load = () => {
      loads += 1;
      return Promise.resolve('ok');
    };

    const [first, second] = await Promise.all([
      cache.getOrLoad('1132', load),
      cache.getOrLoad('1132', load),
    ]);

    expect(first).toBe('ok');
    expect(second).toBe('ok');
    expect(loads).toBe(1);

    await cache.getOrLoad(
      'miss',
      async () => null,
      (value) => value !== null,
    );
    expect(cache.get('miss')).toBeUndefined();
  });
});
