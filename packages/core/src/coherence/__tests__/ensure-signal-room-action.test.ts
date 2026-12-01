import { beforeEach, describe, expect, it, vi } from 'vitest';

const { SELF_ID } = vi.hoisted(() => ({ SELF_ID: 4_815_162 }));

vi.mock('server-only', () => ({}));
vi.mock('../../common/server/get-db', () => ({ getDb: vi.fn(() => ({})) }));
vi.mock('../../people/server/queries', () => ({
  findSelf: vi.fn(async () => ({ id: SELF_ID })),
  findPersonsBySlug: vi.fn(async () => []),
}));
vi.mock('../server/assert-coherence-space-panel-auth', () => ({
  assertCoherenceSpacePanelAuth: vi.fn(async () => undefined),
}));
vi.mock('../server/ensure-signal-room', () => ({
  ensureSignalRoom: vi.fn(),
}));
vi.mock('../../matrix/server/person-matrix-user-id', () => ({
  resolvePersonMatrixUserId: vi.fn(async () => '@creator:hs'),
}));

import { ensureSignalRoomAction } from '../server/actions';
import { assertCoherenceSpacePanelAuth } from '../server/assert-coherence-space-panel-auth';
import { ensureSignalRoom } from '../server/ensure-signal-room';
import { resolvePersonMatrixUserId } from '../../matrix/server/person-matrix-user-id';

const ensure = vi.mocked(ensureSignalRoom);
const auth = vi.mocked(assertCoherenceSpacePanelAuth);

describe('ensureSignalRoomAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('checks access before anything else and needs a token', async () => {
    await expect(
      ensureSignalRoomAction({ slug: 'fix-the-roof' }, {}),
    ).rejects.toThrow(/authToken/);
    auth.mockRejectedValueOnce(new Error('must be a space member'));
    await expect(
      ensureSignalRoomAction({ slug: 'fix-the-roof' }, { authToken: 't' }),
    ).rejects.toThrow(/space member/);
    expect(ensure).not.toHaveBeenCalled();
  });

  it('returns the room the server step gives, stored or new', async () => {
    ensure.mockResolvedValueOnce({
      ok: true,
      roomId: '!stored:hs',
      created: false,
    });
    expect(
      await ensureSignalRoomAction(
        { slug: 'fix-the-roof' },
        { authToken: 't' },
      ),
    ).toEqual({ roomId: '!stored:hs', created: false });
    expect(auth).toHaveBeenCalledWith({
      slug: 'fix-the-roof',
      authToken: 't',
      requesterPersonId: SELF_ID,
    });
  });

  it('gives full rights to the signal creator whoever opens it, never to the opener', async () => {
    ensure.mockResolvedValue({ ok: true, roomId: '!new:hs', created: true });
    await ensureSignalRoomAction({ slug: 'fix-the-roof' }, { authToken: 't' });
    const { resolveAdmin } = ensure.mock.calls[0]![0];
    const creatorId = SELF_ID + 1;
    expect(await resolveAdmin!({ creatorId })).toBe('@creator:hs');
    expect(vi.mocked(resolvePersonMatrixUserId).mock.calls[0]![0]).toEqual({
      personId: creatorId,
    });
    expect(await resolveAdmin!({ creatorId: null })).toBeNull();
    expect(resolvePersonMatrixUserId).toHaveBeenCalledTimes(1);
  });

  it('throws when the room is not available, without naming why', async () => {
    ensure.mockResolvedValueOnce({ ok: false, reason: 'create_failed' });
    await expect(
      ensureSignalRoomAction({ slug: 'fix-the-roof' }, { authToken: 't' }),
    ).rejects.toThrow('The signal discussion room is not available');
  });
});
