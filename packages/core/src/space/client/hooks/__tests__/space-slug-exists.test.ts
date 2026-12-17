import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpaceSlugTakenError, assertSpaceSlugFree } from '../space-slug-exists';

describe('the slug check before the wallet signs (#2784)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('asks for this slug, uncached, and goes on when it is free', async () => {
    const check = vi.fn(async () => ({ exists: false }));
    await expect(assertSpaceSlugFree("ann's-space", check)).resolves.toBe(
      undefined,
    );
    expect(check).toHaveBeenCalledWith(
      "/api/v1/spaces/ann's-space/exists",
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('stops when the slug is taken, also by another channel (no Space id)', async () => {
    await expect(
      assertSpaceSlugFree('taken', async () => ({ exists: true })),
    ).rejects.toBeInstanceOf(SpaceSlugTakenError);
  });

  it('goes on when the check itself fails: the write decides', async () => {
    await expect(
      assertSpaceSlugFree('any', async () => {
        throw new Error('offline');
      }),
    ).resolves.toBe(undefined);
  });
});
