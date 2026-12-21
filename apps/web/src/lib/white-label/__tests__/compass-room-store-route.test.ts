import { beforeEach, describe, expect, it, vi } from 'vitest';

const { authorize, storeRoom, checkRoom } = vi.hoisted(() => ({
  authorize: vi.fn(),
  storeRoom: vi.fn(),
  checkRoom: vi.fn(),
}));

vi.mock('@hypha-platform/core/server', () => ({
  checkRoomLink: checkRoom,
  connectionFor: () => ({ name: 'db' }),
  getSpaceContextSection: vi.fn(async () => ({
    section: { sectionKey: 'vision' },
  })),
  isSpaceContextSectionKey: () => true,
  roomLinkRefusal: (check: string) =>
    check === 'linked'
      ? 'This chat room is already used elsewhere.'
      : check === 'unfit'
      ? 'This chat room cannot be used here.'
      : null,
  schemaPatchSpaceContextSection: {
    pick: () => ({
      required: () => ({
        safeParse: (value: unknown) => ({ success: true, data: value }),
      }),
    }),
  },
  setSpaceContextSectionChatRoom: storeRoom,
}));
vi.mock('../../../app/api/v1/spaces/[spaceSlug]/context/_lib', () => ({
  authorizeContextWrite: authorize,
}));

import { NextRequest } from 'next/server';
import { POST } from '../../../app/api/v1/spaces/[spaceSlug]/context/[sectionKey]/room/route';

const post = (body: Record<string, unknown>) =>
  POST(
    new NextRequest('https://x.example/api/v1/spaces/s1/context/vision/room', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ spaceSlug: 's1', sectionKey: 'vision' }) },
  );

describe('POST context/:key/room', () => {
  beforeEach(() => {
    authorize.mockReset().mockResolvedValue({ ok: true, person: { id: 1 } });
    checkRoom.mockReset().mockResolvedValue('ok');
    storeRoom.mockReset().mockResolvedValue(true);
  });

  it('stores a room made for the section', async () => {
    const res = await post({ chatRoomId: '!room:server' });
    expect(res.status).toBe(200);
    expect(checkRoom).toHaveBeenCalledWith(
      {
        roomId: '!room:server',
        owner: { kind: 'context', spaceSlug: 's1', sectionKey: 'vision' },
        personId: 1,
      },
      { db: { name: 'db' } },
    );
    expect(storeRoom).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['linked', 409],
    ['unfit', 400],
  ])('does not store a room that is %s', async (check, status) => {
    checkRoom.mockResolvedValueOnce(check);
    const res = await post({ chatRoomId: '!room:server' });
    expect(res.status).toBe(status);
    expect(storeRoom).not.toHaveBeenCalled();
  });
});
