import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createSpaceAction: vi.fn(),
  updateSpaceBySlugAction: vi.fn(),
}));

vi.mock('@hypha-platform/core/space/server/actions', () => mocks);

import { createSpaceRowOnce } from '../useSpaceMutations.web2.rsc';
import { SpaceCreateError } from '../create-space-row';

const arg = { title: 'Garden', description: 'A garden' } as never;
const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createSpaceRowOnce', () => {
  it('returns the space the action created', async () => {
    mocks.createSpaceAction.mockResolvedValue({ ok: true, space: { id: 3 } });
    await expect(createSpaceRowOnce('token', arg)).resolves.toEqual({ id: 3 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws an outcome from the action with its code, without calling the route', async () => {
    mocks.createSpaceAction.mockResolvedValue({
      ok: false,
      code: 'SPACE_IDENTITY_UNAVAILABLE',
      message: 'later',
    });
    const error = await createSpaceRowOnce('token', arg).catch((e) => e);
    expect(error).toBeInstanceOf(SpaceCreateError);
    expect(error.code).toBe('SPACE_IDENTITY_UNAVAILABLE');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the create route when the action is gone and keeps its code', async () => {
    mocks.createSpaceAction.mockRejectedValue(
      new Error('Server Action "abc" was not found on the server.'),
    );
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ error: 'later', code: 'SPACE_IDENTITY_UNAVAILABLE' }),
        { status: 503 },
      ),
    );
    const error = await createSpaceRowOnce('token', arg).catch((e) => e);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/spaces/create',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(error.code).toBe('SPACE_IDENTITY_UNAVAILABLE');
  });

  it('returns the space from the create route', async () => {
    mocks.createSpaceAction.mockRejectedValue(
      new Error('Server Action "abc" was not found on the server.'),
    );
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 4 }), { status: 200 }),
    );
    await expect(createSpaceRowOnce('token', arg)).resolves.toEqual({ id: 4 });
  });

  it('rethrows any other action failure', async () => {
    const failure = new Error('network');
    mocks.createSpaceAction.mockRejectedValue(failure);
    await expect(createSpaceRowOnce('token', arg)).rejects.toBe(failure);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
