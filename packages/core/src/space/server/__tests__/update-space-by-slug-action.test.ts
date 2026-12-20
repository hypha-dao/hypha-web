import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireSignedInPerson: vi.fn(),
  updateSpaceBySlug: vi.fn(),
  authorizeSpacePanelInteraction: vi.fn(),
  checkRoomLink: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));
vi.mock('../../../people/server/require-signed-in-person', () => ({
  requireSignedInPerson: mocks.requireSignedInPerson,
}));
vi.mock('../mutations', () => ({
  createSpace: vi.fn(),
  updateSpaceBySlug: mocks.updateSpaceBySlug,
}));
vi.mock('../authorize-space-panel-interaction', () => ({
  authorizeSpacePanelInteraction: mocks.authorizeSpacePanelInteraction,
}));

vi.mock('../../../matrix/server/room-access', () => ({
  checkRoomLink: mocks.checkRoomLink,
  roomLinkRefusal: (check: string) =>
    check === 'linked'
      ? 'This chat room is already used elsewhere.'
      : check === 'unfit'
      ? 'This chat room cannot be used here.'
      : null,
}));

import { updateSpaceBySlugAction } from '../actions';

const db = { name: 'db' };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireSignedInPerson.mockResolvedValue({ id: 7 });
  mocks.updateSpaceBySlug.mockResolvedValue({ id: 1, slug: 'garden' });
  mocks.checkRoomLink.mockResolvedValue('ok');
});

describe('updateSpaceBySlugAction', () => {
  it('refuses a caller who is not a panel member and writes nothing', async () => {
    mocks.authorizeSpacePanelInteraction.mockResolvedValue({
      authorized: false,
      message:
        'You must be a space member or delegate to interact in this space.',
    });

    await expect(
      updateSpaceBySlugAction(
        { slug: 'garden', chatRoomId: '!room:example.org' },
        { authToken: 'token' },
      ),
    ).rejects.toThrow('You must be a space member or delegate');
    expect(mocks.authorizeSpacePanelInteraction).toHaveBeenCalledWith({
      spaceSlug: 'garden',
      authToken: 'token',
    });
    expect(mocks.updateSpaceBySlug).not.toHaveBeenCalled();
  });

  it('writes for a panel member', async () => {
    mocks.authorizeSpacePanelInteraction.mockResolvedValue({
      authorized: true,
      person: { id: 7 },
    });

    await updateSpaceBySlugAction(
      { slug: 'garden', chatRoomId: '!room:example.org' },
      { authToken: 'token' },
    );

    expect(mocks.updateSpaceBySlug).toHaveBeenCalledWith(
      { slug: 'garden', chatRoomId: '!room:example.org' },
      { db },
    );
  });

  it('refuses a room another record already uses', async () => {
    mocks.authorizeSpacePanelInteraction.mockResolvedValue({
      authorized: true,
      person: { id: 7 },
    });
    mocks.checkRoomLink.mockResolvedValueOnce('linked');

    await expect(
      updateSpaceBySlugAction(
        { slug: 'garden', chatRoomId: '!room:example.org' },
        { authToken: 'token' },
      ),
    ).rejects.toThrow('This chat room is already used elsewhere.');
    expect(mocks.checkRoomLink).toHaveBeenCalledWith(
      {
        roomId: '!room:example.org',
        owner: { kind: 'space', slug: 'garden' },
        personId: expect.any(Number),
      },
      { db },
    );
    expect(mocks.updateSpaceBySlug).not.toHaveBeenCalled();
  });

  it('refuses a room that was not made for a Space', async () => {
    mocks.authorizeSpacePanelInteraction.mockResolvedValue({
      authorized: true,
      person: { id: 7 },
    });
    mocks.checkRoomLink.mockResolvedValueOnce('unfit');

    await expect(
      updateSpaceBySlugAction(
        { slug: 'garden', chatRoomId: '!room:example.org' },
        { authToken: 'token' },
      ),
    ).rejects.toThrow('This chat room cannot be used here.');
    expect(mocks.updateSpaceBySlug).not.toHaveBeenCalled();
  });

  it('drops the on-chain id and address from the input before writing', async () => {
    mocks.authorizeSpacePanelInteraction.mockResolvedValue({
      authorized: true,
      person: { id: 7 },
    });

    await updateSpaceBySlugAction(
      {
        slug: 'garden',
        chatRoomId: '!room:example.org',
        web3SpaceId: 99,
        address: '0x0000000000000000000000000000000000000001',
      } as never,
      { authToken: 'token' },
    );

    expect(mocks.updateSpaceBySlug).toHaveBeenCalledWith(
      { slug: 'garden', chatRoomId: '!room:example.org' },
      { db },
    );
  });

  it('passes only the slug and the chat room id on to the write', async () => {
    mocks.authorizeSpacePanelInteraction.mockResolvedValue({
      authorized: true,
      person: { id: 7 },
    });

    await updateSpaceBySlugAction(
      {
        slug: 'garden',
        chatRoomId: '!room:example.org',
        parentId: 4,
        flags: ['archived'],
        title: 'Orchard',
      } as never,
      { authToken: 'token' },
    );

    expect(mocks.updateSpaceBySlug).toHaveBeenCalledWith(
      { slug: 'garden', chatRoomId: '!room:example.org' },
      { db },
    );
  });

  it('refuses invalid input before checking membership or writing', async () => {
    await expect(
      updateSpaceBySlugAction(
        { slug: '', chatRoomId: '!room:example.org' } as never,
        {
          authToken: 'token',
        },
      ),
    ).rejects.toThrow();
    expect(mocks.authorizeSpacePanelInteraction).not.toHaveBeenCalled();
    expect(mocks.updateSpaceBySlug).not.toHaveBeenCalled();
  });
});
