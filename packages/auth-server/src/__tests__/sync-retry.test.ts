import { describe, expect, it, vi } from 'vitest';
import { retryUntilSuccess } from '../auth';

/** #2781 PR 3b: the start-up sync of channel resource scopes heals after a failure. */
describe('retryUntilSuccess', () => {
  it('keeps a success; after a failure the next caller tries again', async () => {
    const results = [
      () => Promise.reject(new Error('down')),
      () => Promise.resolve(2),
    ];
    const attempt = vi.fn(() => results.shift()!());
    const onFailure = vi.fn();
    const sync = retryUntilSuccess(attempt, onFailure);
    expect(await sync.first).toBe(-1);
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(await sync.ensure()).toBe(2);
    expect(await sync.ensure()).toBe(2);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('concurrent callers after a failure share one new attempt', async () => {
    let calls = 0;
    const sync = retryUntilSuccess(
      () =>
        ++calls === 1 ? Promise.reject(new Error('down')) : Promise.resolve(0),
      () => undefined,
    );
    await sync.first;
    const [a, b] = await Promise.all([sync.ensure(), sync.ensure()]);
    expect([a, b]).toEqual([0, 0]);
    expect(calls).toBe(2);
  });
});
