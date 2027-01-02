import { describe, expect, it, vi } from 'vitest';

import { readSpaceAccessForPage } from '../space-access-seed';
import { within } from '../within';

vi.mock('@hypha-platform/core/server', () => ({
  web3Client: { readContract: vi.fn() },
}));
vi.mock('@hypha-platform/core/client', () => ({
  getSpaceVisibility: vi.fn(),
}));

describe('within', () => {
  it('gives the value of a promise that answers in time', async () => {
    await expect(within(Promise.resolve('value'), 1000)).resolves.toBe('value');
  });

  it('gives nothing for a promise that fails or is slow', async () => {
    await expect(
      within(Promise.reject(new Error('down')), 1000),
    ).resolves.toBeUndefined();
    await expect(
      within(new Promise(() => undefined), 0),
    ).resolves.toBeUndefined();
  });
});

describe('readSpaceAccessForPage', () => {
  it('reads the access level from either shape of the answer', async () => {
    const read = vi.fn(async () => [3n, 0n]);
    await expect(readSpaceAccessForPage(987_654, read, 1000)).resolves.toBe(0);
    expect(read).toHaveBeenCalledWith(987_654);

    await expect(
      readSpaceAccessForPage(
        1,
        async () => ({ discoverability: 0n, access: 2n }),
        1000,
      ),
    ).resolves.toBe(2);
  });

  it('gives nothing when the chain fails, is slow, or answers something else', async () => {
    await expect(
      readSpaceAccessForPage(
        1,
        async () => {
          throw new Error('rpc down');
        },
        1000,
      ),
    ).resolves.toBeUndefined();
    await expect(
      readSpaceAccessForPage(1, () => new Promise(() => undefined), 0),
    ).resolves.toBeUndefined();
    await expect(
      readSpaceAccessForPage(1, async () => [0n], 1000),
    ).resolves.toBeUndefined();
    await expect(
      readSpaceAccessForPage(1, async () => [0n, 9n], 1000),
    ).resolves.toBeUndefined();
    await expect(
      readSpaceAccessForPage(1, async () => null, 1000),
    ).resolves.toBeUndefined();
  });
});
