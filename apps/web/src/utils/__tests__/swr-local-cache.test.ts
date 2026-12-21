import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  SWR_LOCAL_CACHE_MAX_SIZE,
  createSwrLocalCache,
} from '../swr-local-cache';

describe('createSwrLocalCache', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('evicts the least-recent key at maxSize', () => {
    const cache = createSwrLocalCache(2);
    const storedAt = Date.now();
    cache.set('keep', { value: 1, storedAt, ttlMs: 10_000 });
    cache.set('drop', { value: 2, storedAt, ttlMs: 10_000 });
    cache.get('keep');
    cache.set('next', { value: 3, storedAt, ttlMs: 10_000 });

    expect(cache.size()).toBe(2);
    expect(cache.get('keep')?.value).toBe(1);
    expect(cache.get('drop')).toBeUndefined();
    expect(cache.get('next')?.value).toBe(3);
  });

  it('sweeps expired entries on write so unused keys cannot grow forever', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));
    const cache = createSwrLocalCache(8);
    cache.set('stale', { value: 'old', storedAt: Date.now(), ttlMs: 1_000 });
    vi.setSystemTime(new Date('2026-12-20T00:00:02.000Z'));
    cache.set('fresh', { value: 'new', storedAt: Date.now(), ttlMs: 10_000 });

    expect(cache.get('stale')).toBeUndefined();
    expect(cache.get('fresh')?.value).toBe('new');
    expect(cache.size()).toBe(1);
  });

  it('caps the default cache at the shared telemetry maxSize', () => {
    expect(SWR_LOCAL_CACHE_MAX_SIZE).toBe(2048);
    const cache = createSwrLocalCache();
    const storedAt = Date.now();
    for (let index = 0; index < SWR_LOCAL_CACHE_MAX_SIZE + 1; index++) {
      cache.set(`k${index}`, {
        value: index,
        storedAt,
        ttlMs: 60_000,
      });
    }
    expect(cache.size()).toBe(SWR_LOCAL_CACHE_MAX_SIZE);
    expect(cache.get('k0')).toBeUndefined();
    expect(cache.get(`k${SWR_LOCAL_CACHE_MAX_SIZE}`)?.value).toBe(
      SWR_LOCAL_CACHE_MAX_SIZE,
    );
  });
});
