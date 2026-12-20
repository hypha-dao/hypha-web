import { beforeEach, describe, expect, it, vi } from 'vitest';

const { authorize, storeRoom, saveDraft, linkedElsewhere } = vi.hoisted(() => ({
  authorize: vi.fn(),
  linkedElsewhere: vi.fn(),
  storeRoom: vi.fn(),
  saveDraft: vi.fn(),
}));

vi.mock('@hypha-platform/core/server', () => ({
  discardSpaceContextSectionSuggestion: vi.fn(),
  getSpaceContextSection: vi.fn(),
  checkRoomLink: linkedElsewhere,
  roomLinkRefusal: (check: string) =>
    check === 'linked'
      ? 'This chat room is already used elsewhere.'
      : check === 'unfit'
      ? 'This chat room cannot be used here.'
      : null,
  isSpaceContextSectionKey: () => true,
  saveSpaceContextSectionDraft: saveDraft,
  schemaPatchSpaceContextSection: {
    safeParse: (value: unknown) => ({ success: true, data: value }),
  },
  setSpaceContextSectionChatRoom: storeRoom,
  setSpaceContextSectionRemovalSuggested: vi.fn(),
  syncSpaceContextProposalStatuses: vi.fn(),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: {} }));
vi.mock('../../../app/api/v1/spaces/[spaceSlug]/context/_lib', () => ({
  authorizeContextRead: vi.fn(),
  authorizeContextWrite: authorize,
  contextWriteErrorResponse: vi.fn(),
}));

import { NextRequest } from 'next/server';
import { PATCH } from '../../../app/api/v1/spaces/[spaceSlug]/context/[sectionKey]/route';
import { WL_SPACE_HEADER } from '../constants';

const patch = (host: boolean, body: Record<string, unknown>) =>
  PATCH(
    new NextRequest('https://x.example/api/v1/spaces/s1/context/vision', {
      method: 'PATCH',
      headers: host ? { [WL_SPACE_HEADER]: 's1' } : {},
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ spaceSlug: 's1', sectionKey: 'vision' }) },
  );

describe('PATCH context/:key and the discussion room on a host', () => {
  beforeEach(() => {
    linkedElsewhere.mockReset().mockResolvedValue('ok');
    authorize.mockReset().mockResolvedValue({
      ok: true,
      person: { id: 1 },
    });
    storeRoom.mockReset().mockResolvedValue('!room:server');
    saveDraft.mockReset().mockResolvedValue({
      ok: true,
      section: { sectionKey: 'vision' },
    });
  });

  it('a host request never stores a room', async () => {
    const res = await patch(true, { chatRoomId: '!other:server' });
    expect(res.status).toBe(400);
    expect(storeRoom).not.toHaveBeenCalled();
  });

  it('a room another record already uses is not stored', async () => {
    linkedElsewhere.mockResolvedValueOnce('linked');
    const res = await patch(false, { chatRoomId: '!other:server' });
    expect(res.status).toBe(409);
    expect(storeRoom).not.toHaveBeenCalled();
  });

  it('a room that was not made for a section is not stored', async () => {
    linkedElsewhere.mockResolvedValueOnce('unfit');
    const res = await patch(false, { chatRoomId: '!other:server' });
    expect(res.status).toBe(400);
    expect(storeRoom).not.toHaveBeenCalled();
  });

  it('a host request can still save a draft', async () => {
    const res = await patch(true, { markdown: 'Text' });
    expect(res.status).toBe(200);
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('the main app stores the room as before', async () => {
    await patch(false, { chatRoomId: '!room:server' });
    expect(storeRoom).toHaveBeenCalledTimes(1);
  });
});
