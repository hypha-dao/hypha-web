import { beforeEach, describe, expect, it, vi } from 'vitest';

const findSub = vi.fn();
const hold = vi.fn();
const release = vi.fn();
vi.mock('@hypha-platform/core/server', () => ({
  findFormHoldSub: (...a: unknown[]) => findSub(...a),
  holdSlugForForm: (...a: unknown[]) => hold(...a),
  releaseSlugForForm: (...a: unknown[]) => release(...a),
  isFormTryId: (id: string | null) => id === 'good',
}));

import { DELETE, POST } from '../route';

const call = (handler: typeof POST | typeof DELETE, query: string) =>
  handler(
    new Request(`http://localhost/api/v1/spaces/tidepool/hold${query}`, {
      headers: { Authorization: 'Bearer token' },
    }) as never,
    { params: Promise.resolve({ spaceSlug: 'tidepool' }) },
  );

describe('/api/v1/spaces/[spaceSlug]/hold', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findSub.mockResolvedValue('did:1');
    hold.mockResolvedValue('held');
  });

  it('holds and releases as the signed-in person, for this try', async () => {
    const res = await call(POST, '?try=good');
    expect(await res.json()).toEqual({ result: 'held' });
    expect((await call(DELETE, '?try=good')).status).toBe(204);
    const by = { sub: 'did:1', id: 'good' };
    expect(hold).toHaveBeenCalledWith('tidepool', by);
    expect(release).toHaveBeenCalledWith('tidepool', by);
  });

  it.each([
    ['POST', POST],
    ['DELETE', DELETE],
  ])('%s refuses someone signed out, or no valid try', async (_, handler) => {
    expect((await call(handler, '')).status).toBe(400);
    expect((await call(handler, '?try=x')).status).toBe(400);
    findSub.mockResolvedValue(null);
    expect((await call(handler, '?try=good')).status).toBe(401);
    expect(hold).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });
});
