import { beforeEach, describe, expect, it, vi } from 'vitest';

const { SPACE_ID } = vi.hoisted(() => ({ SPACE_ID: 9_182_736 }));

vi.mock('server-only', () => ({}));
vi.mock('../../../coherence/server', () => ({
  findCoherenceBySlug: vi.fn(),
}));
vi.mock('../../../coherence/server/ensure-signal-room', () => ({
  ensureSignalRoom: vi.fn(),
}));
vi.mock('../../../matrix/server/matrix-http-client', () => ({
  getMatrixHomeserverUrl: vi.fn(() => 'https://matrix.example'),
  matrixSendTextMessage: vi.fn(async () => '$event'),
  resolveUserMatrixIdentityForSend: vi.fn(async () => ({
    accessToken: 'person-token',
    matrixUserId: '@sender:hs',
  })),
}));
vi.mock('../../../matrix/server/room-membership', () => ({
  createBotOwnedRoom: vi.fn(),
  joinMatrixUserToRoom: vi.fn(async () => ({ joined: true })),
}));
vi.mock('../../../space/server/authorize-space-panel-interaction', () => ({
  authorizeSpacePanelInteraction: vi.fn(async () => ({ authorized: true })),
}));
vi.mock('../../../matrix/server/room-access', () => ({
  decideRoomJoin: vi.fn(async ({ roomIdOrAlias }) => ({
    allowed: true,
    roomId: roomIdOrAlias,
  })),
}));
vi.mock('../../../matrix/server/person-matrix-user-id', () => ({
  resolvePersonMatrixUserId: vi.fn(async () => null),
}));
vi.mock('../../../space/server', () => ({
  checkSpaceAccessForSpace: vi.fn(async () => ({ hasAccess: true })),
  findSpaceShellBySlug: vi.fn(async () => ({
    id: SPACE_ID,
    slug: 'roofers',
    chatRoomId: '!space:hs',
  })),
  updateSpaceBySlug: vi.fn(),
}));

import { findCoherenceBySlug } from '../../../coherence/server';
import { ensureSignalRoom } from '../../../coherence/server/ensure-signal-room';
import {
  createBotOwnedRoom,
  joinMatrixUserToRoom,
} from '../../../matrix/server/room-membership';
import { decideRoomJoin } from '../../../matrix/server/room-access';
import { matrixSendTextMessage } from '../../../matrix/server/matrix-http-client';
import { resolvePersonMatrixUserId } from '../../../matrix/server/person-matrix-user-id';
import { authorizeSpacePanelInteraction } from '../../../space/server/authorize-space-panel-interaction';
import { findSpaceShellBySlug, updateSpaceBySlug } from '../../../space/server';
import { sendHumanChatMessageForSpace } from '../send-human-chat-message';
import type { DatabaseInstance } from '../../../server';

const findSignal = vi.mocked(findCoherenceBySlug);
const ensure = vi.mocked(ensureSignalRoom);
const send = vi.mocked(matrixSendTextMessage);
const join = vi.mocked(joinMatrixUserToRoom);
const decide = vi.mocked(decideRoomJoin);
const findAccount = vi.mocked(resolvePersonMatrixUserId);
const CREATOR_ID = 5_772_156;
const db = {} as DatabaseInstance;

const signalRow = (roomId: string | null) =>
  ({
    id: 1,
    slug: 'fix-the-roof',
    title: 'Fix the roof',
    spaceId: SPACE_ID,
    creatorId: CREATOR_ID,
    roomId,
  } as unknown as Awaited<ReturnType<typeof findCoherenceBySlug>>);

const toSignal = () =>
  sendHumanChatMessageForSpace(
    {
      spaceSlug: 'roofers',
      message: 'hello',
      target: 'signal_chat',
      signalSlug: 'fix-the-roof',
      authToken: 't',
      requestUrlForSessionMatrix: 'https://app.hypha.earth/api/chat',
    },
    { db },
  );

describe('assistant send to a signal discussion (#2837)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends in the room the server step returns, also when another request linked it first', async () => {
    findSignal.mockResolvedValueOnce(signalRow(null));
    ensure.mockResolvedValueOnce({
      ok: true,
      roomId: '!winner:hs',
      created: false,
    });
    const result = await toSignal();
    expect(result).toMatchObject({ ok: true, room_id: '!winner:hs' });
    expect(join).toHaveBeenCalledWith({
      roomId: '!winner:hs',
      matrixUserId: '@sender:hs',
    });
    expect(send.mock.calls[0]![0]).toBe('!winner:hs');
    expect(createBotOwnedRoom).not.toHaveBeenCalled();
  });

  it('makes no space room for someone who is not a member', async () => {
    vi.mocked(findSpaceShellBySlug).mockResolvedValueOnce({
      id: SPACE_ID,
      slug: 'roofers',
      chatRoomId: null,
    } as unknown as Awaited<ReturnType<typeof findSpaceShellBySlug>>);
    vi.mocked(authorizeSpacePanelInteraction).mockResolvedValueOnce({
      authorized: false,
      message: 'no',
    });
    const result = await sendHumanChatMessageForSpace(
      {
        spaceSlug: 'roofers',
        message: 'hello',
        target: 'space_chat',
        authToken: 't',
      },
      { db },
    );
    expect(result).toMatchObject({ ok: false });
    expect(createBotOwnedRoom).not.toHaveBeenCalled();
    expect(updateSpaceBySlug).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('needs the signal named', async () => {
    const result = await sendHumanChatMessageForSpace(
      {
        spaceSlug: 'roofers',
        message: 'hello',
        target: 'signal_chat',
        authToken: 't',
      },
      { db },
    );
    expect(result).toEqual({
      ok: false,
      error: 'signal_slug is required when target is signal_chat.',
    });
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['members_only', 'Only members and delegates of this space can post'],
    ['refused', 'This chat cannot be opened.'],
  ] as const)('sends nothing when joining is %s', async (reason, error) => {
    decide.mockResolvedValueOnce({ allowed: false, reason });
    const result = await sendHumanChatMessageForSpace(
      {
        spaceSlug: 'roofers',
        message: 'hello',
        target: 'space_chat',
        authToken: 't',
      },
      { db },
    );
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining(error),
    });
    expect(join).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('uses the stored room of a signal', async () => {
    findSignal.mockResolvedValueOnce(signalRow('!stored:hs'));
    ensure.mockResolvedValueOnce({
      ok: true,
      roomId: '!stored:hs',
      created: false,
    });
    await toSignal();
    expect(send.mock.calls[0]![0]).toBe('!stored:hs');
  });

  it('names the signal creator for full rights, not the sender, and only on demand', async () => {
    findSignal.mockResolvedValueOnce(signalRow(null));
    ensure.mockResolvedValueOnce({
      ok: true,
      roomId: '!new:hs',
      created: true,
    });
    await toSignal();
    expect(findAccount).not.toHaveBeenCalled();
    findAccount.mockResolvedValueOnce('@creator:hs');
    const { resolveAdmin } = ensure.mock.calls[0]![0];
    expect(await resolveAdmin!({ creatorId: CREATOR_ID })).toBe('@creator:hs');
    expect(findAccount.mock.calls).toEqual([
      [{ personId: CREATOR_ID }, { db }],
    ]);
    expect(await resolveAdmin!({ creatorId: null })).toBeNull();
    expect(findAccount).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the room step fails', async () => {
    findSignal.mockResolvedValueOnce(signalRow(null));
    ensure.mockResolvedValueOnce({ ok: false, reason: 'create_failed' });
    expect(await toSignal()).toEqual({
      ok: false,
      error: 'Failed to create signal chat room.',
    });
    for (const [reason, error] of [
      ['link_failed', 'Failed to link the signal chat room.'],
      ['admin_lookup_failed', 'Failed to open the signal chat room.'],
    ] as const) {
      findSignal.mockResolvedValueOnce(signalRow(null));
      ensure.mockResolvedValueOnce({ ok: false, reason });
      expect(await toSignal()).toEqual({ ok: false, error });
    }
    findSignal.mockResolvedValueOnce(signalRow(null));
    ensure.mockRejectedValueOnce(new Error('database down'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await toSignal()).toEqual({
      ok: false,
      error: 'Failed to open the signal chat room.',
    });
    expect(join).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
