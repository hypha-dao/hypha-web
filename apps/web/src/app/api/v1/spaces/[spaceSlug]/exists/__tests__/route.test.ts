import { beforeEach, describe, expect, it, vi } from 'vitest';

const bySlug = vi.fn();
const beyondHypha = vi.fn();
const verify = vi.fn();
vi.mock('@hypha-platform/core/server', () => ({
  checkSpaceSlugExists: (...a: unknown[]) => bySlug(...a),
  isSlugTakenBeyondHypha: (...a: unknown[]) => beyondHypha(...a),
  verifyPrivyAuthToken: (...a: unknown[]) => verify(...a),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: {} }));

import { GET } from '../route';

const get = async (headers: Record<string, string> = {}) => {
  const res = await GET({ headers: new Headers(headers) } as never, {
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
      sub: null,
    });
  });

  it('is taken, without a Space id, when another channel has it (#2784)', async () => {
    beyondHypha.mockResolvedValue(true);
    expect((await get()).body).toEqual({ exists: true });
  });

  it('asks as the signed-in person, to leave their own left-over hold out', async () => {
    verify.mockResolvedValue({ ok: true, userId: 'did:1' });
    await get({ Authorization: 'Bearer token' });
    expect(verify).toHaveBeenCalledWith('token');
    expect(beyondHypha).toHaveBeenCalledWith(
      'tidepool',
      expect.objectContaining({ sub: 'did:1' }),
    );
  });

  it.each([
    ['refused', () => verify.mockResolvedValue({ ok: false })],
    ['unreadable', () => verify.mockRejectedValue(new Error('down'))],
  ])('answers for anyone when the token is %s', async (_, set) => {
    set();
    expect((await get({ Authorization: 'Bearer token' })).status).toBe(200);
    expect(beyondHypha).toHaveBeenCalledWith(
      'tidepool',
      expect.objectContaining({ sub: null }),
    );
  });
});
