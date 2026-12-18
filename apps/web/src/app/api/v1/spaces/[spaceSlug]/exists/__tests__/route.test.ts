import { beforeEach, describe, expect, it, vi } from 'vitest';

const bySlug = vi.fn();
const beyondHypha = vi.fn();
vi.mock('@hypha-platform/core/server', () => ({
  checkSpaceSlugExists: (...a: unknown[]) => bySlug(...a),
  isSlugTakenBeyondHypha: (...a: unknown[]) => beyondHypha(...a),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: {} }));

import { GET } from '../route';

const get = async () => {
  const res = await GET({} as never, {
    params: Promise.resolve({ spaceSlug: 'tidepool' }),
  });
  return { status: res.status, body: await res.json() };
};

describe('GET /api/v1/spaces/[spaceSlug]/exists', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bySlug.mockResolvedValue({ exists: false, spaceId: undefined });
    beyondHypha.mockResolvedValue(false);
  });

  it('answers with the Hypha Space that has the slug, as before', async () => {
    bySlug.mockResolvedValue({ exists: true, spaceId: 41 });
    expect((await get()).body).toEqual({ exists: true, spaceId: 41 });
    expect(beyondHypha).not.toHaveBeenCalled();
  });

  it('is free when no Space and no other channel has it', async () => {
    expect((await get()).body).toEqual({ exists: false });
    expect(beyondHypha).toHaveBeenCalledWith('tidepool', {
      now: expect.any(Date),
    });
  });

  it('is taken, without a Space id, when another channel has it (#2784)', async () => {
    beyondHypha.mockResolvedValue(true);
    expect((await get()).body).toEqual({ exists: true });
  });
});
