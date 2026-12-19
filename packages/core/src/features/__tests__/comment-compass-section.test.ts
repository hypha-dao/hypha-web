import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const sync = vi.fn();
const getSection = vi.fn();
const setRoom = vi.fn();
vi.mock('../../data-access/space-context', () => ({
  syncSpaceContextProposalStatuses: (_r: unknown, ...a: unknown[]) =>
    sync(...a),
  getSpaceContextSection: (_r: unknown, ...a: unknown[]) => getSection(...a),
  setSpaceContextSectionChatRoom: (_r: unknown, ...a: unknown[]) =>
    setRoom(...a),
}));
const bindings = vi.fn();
vi.mock('../../data-access/signal-discussions', () => ({
  findRoomBindings: (_r: unknown, ...a: unknown[]) => bindings(...a),
}));
const openPerson = vi.fn();
const openBot = vi.fn();
const join = vi.fn();
vi.mock('../../data-access/person-matrix', async () => ({
  MatrixRequestError: (await import('../../matrix/server/room-session'))
    .MatrixRequestError,
  openPersonMatrix: (_r: unknown, ...a: unknown[]) => openPerson(...a),
  openBotMatrix: () => openBot(),
  joinPersonToRoom: (...a: unknown[]) => join(...a),
}));
const ensure = vi.fn();
vi.mock('../comment-compass-section/ensure-room', () => ({
  ensureContextSectionRoom: (_r: unknown, ...a: unknown[]) => ensure(...a),
}));

import { commentCompassSection } from '../comment-compass-section';
import { mcpClientOrigin } from '../../origin';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type { SpaceContextSectionRecord } from '../../space-context/types';

const TEST_CHANNEL_ID = 'test-channel';
const ROOM = '!context:matrix.example';
const ME = '@prod_privy_did_privy_me:matrix.example';
const NOW = 1_700_000_000_000;

const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: '0x1',
    via: {
      clientId: 'https://client.example/meta.json',
      scopes: ['spaces:read', 'compass:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
    ...over,
  } as never);
const origin = mcpClientOrigin({
  clientId: 'https://client.example/meta.json',
  clientName: 'Example AI',
});
const take = vi.fn();
const run = (input: Record<string, unknown> = {}, c = caller()) =>
  commentCompassSection(
    {
      spaceSlug: 'alpha',
      sectionKey: 'mission',
      text: 'I agree',
      ...input,
    } as never,
    { actor: c, origin, channelId: TEST_CHANNEL_ID },
    { rateLimiter: { take }, environment: 'production', now: () => NOW },
  );

const section = (
  over: Partial<SpaceContextSectionRecord> = {},
): SpaceContextSectionRecord => ({
  id: 42,
  spaceId: 5,
  sectionKey: 'mission',
  title: 'Mission',
  isCustom: false,
  markdown: 'Serve.',
  ratifiedMarkdown: null,
  hasDraftChanges: true,
  pendingChange: null,
  status: 'draft',
  version: 1,
  proposalDocumentId: null,
  ratifiedDocumentId: null,
  ratifiedAt: null,
  removedAt: null,
  chatRoomId: ROOM,
  updatedByPersonId: 7,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  proposalTitle: null,
  proposalSlug: null,
  proposalWeb3Id: null,
  proposalStatus: null,
  ratifiedTitle: null,
  ratifiedSlug: null,
  ratifiedWeb3Id: null,
  contributorCount: 1,
  lastEditorName: 'Ada',
  ...over,
});

const message = (id: string, body: string, sender = ME) => ({
  type: 'm.room.message',
  event_id: id,
  sender,
  origin_server_ts: NOW - 60_000,
  content: { msgtype: 'm.text', body },
});

const session = (over: Record<string, unknown> = {}) => ({
  whoAmI: vi.fn(),
  membership: vi.fn<[string, string], Promise<string | null>>(
    async () => 'join',
  ),
  roomType: vi.fn(async () => HYPHA_ROOM_TYPES.context as string | null),
  messages: vi.fn(async () => ({
    chunk: [] as unknown[],
    end: null as string | null,
  })),
  event: vi.fn(async () => null as unknown),
  send: vi.fn<[string, string, Record<string, unknown>], Promise<string>>(
    async () => '$sent',
  ),
  invite: vi.fn(),
  joinAs: vi.fn(),
  ...over,
});

let mine: ReturnType<typeof session>;
const linked = (s = mine) => ({
  matrixUserIds: [ME],
  session: { kind: 'ok', matrixUserId: ME, session: s },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mine = session();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  sync.mockResolvedValue({
    spaceSlug: 'alpha',
    sections: [],
    removedSections: [],
  });
  getSection.mockResolvedValue({ section: section(), messages: [] });
  setRoom.mockImplementation(
    async (input: { chatRoomId: string }) => input.chatRoomId,
  );
  bindings.mockResolvedValue({
    signalIds: [],
    sectionIds: [42],
    documentIds: [],
    elsewhere: false,
  });
  openPerson.mockResolvedValue(linked());
  openBot.mockResolvedValue({
    matrixUserId: '@hypha_bot:matrix.example',
    session: session(),
  });
  join.mockResolvedValue(true);
  take.mockResolvedValue({ ok: true });
  ensure.mockResolvedValue({ kind: 'ready', roomId: ROOM, bot: null });
});

describe('commentCompassSection', () => {
  it('sends one plain message as the person with the Compass origin mark', async () => {
    const r = await run();
    expect(decide.mock.calls[0]![2]).toEqual({ scope: 'compass:write' });
    expect(mine.send).toHaveBeenCalledTimes(1);
    const [room, txn, content] = mine.send.mock.calls[0]!;
    expect(room).toBe(ROOM);
    expect(txn).toMatch(/^hypha\.mcp\.compass\.[0-9a-f]{40}$/);
    expect(content).toEqual({
      msgtype: 'm.text',
      body: 'I agree',
      'org.hypha.origin': { kind: 'mcp_client' },
    });
    expect(take).toHaveBeenCalledWith('compass.comment:test-channel:7');
    expect(ensure).not.toHaveBeenCalled();
    expect(setRoom).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'alpha',
        sectionKey: 'mission',
        chatRoomId: ROOM,
      }),
    );
    expect(r).toEqual({
      ok: true,
      data: {
        spaceId: 5,
        sectionId: 42,
        spaceSlug: 'alpha',
        sectionKey: 'mission',
        messageId: '$sent',
        duplicate: false,
        joined: false,
        started: false,
      },
    });
  });

  it('starts a discussion when the section has none', async () => {
    getSection.mockResolvedValue({
      section: section({ chatRoomId: null }),
      messages: [],
    });
    const botSession = session();
    ensure.mockResolvedValue({
      kind: 'ready',
      roomId: ROOM,
      bot: botSession,
    });
    const r = await run();
    expect(ensure).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'alpha',
        sectionKey: 'mission',
        title: 'Mission',
        admin: ME,
      }),
    );
    expect(r).toMatchObject({
      ok: true,
      data: { started: true, messageId: '$sent' },
    });
    expect(setRoom).not.toHaveBeenCalled();
  });

  it('adopts a leftover exclusive proposal room instead of creating another', async () => {
    getSection.mockResolvedValue({
      section: section({
        chatRoomId: ROOM,
        proposalDocumentId: 44,
        status: 'proposed',
      }),
      messages: [],
    });
    bindings.mockResolvedValue({
      signalIds: [],
      sectionIds: [],
      documentIds: [44],
      elsewhere: false,
    });
    mine.roomType.mockResolvedValue(HYPHA_ROOM_TYPES.proposal);
    const r = await run();
    expect(ensure).not.toHaveBeenCalled();
    expect(setRoom).toHaveBeenCalled();
    expect(r).toMatchObject({
      ok: true,
      data: { messageId: '$sent', started: false },
    });
  });

  it('the same text within 10 minutes is not sent twice', async () => {
    mine.messages.mockResolvedValue({
      chunk: [message('$1', 'I agree')],
      end: null,
    });
    const r = await run();
    expect(mine.send).not.toHaveBeenCalled();
    expect(r).toMatchObject({
      ok: true,
      data: { duplicate: true, messageId: '$1' },
    });
  });

  it('a room bound to another section is refused', async () => {
    bindings.mockResolvedValue({
      signalIds: [],
      sectionIds: [99],
      documentIds: [],
      elsewhere: false,
    });
    expect(await run()).toMatchObject({ field: 'room' });
    expect(mine.send).not.toHaveBeenCalled();
  });

  it('a room bound to two sections is refused before any Matrix read, join or send', async () => {
    bindings.mockResolvedValue({
      signalIds: [],
      sectionIds: [42, 99],
      documentIds: [],
      elsewhere: false,
    });
    expect(await run()).toMatchObject({
      field: 'room',
      reason: 'room_not_bound',
    });
    expect(openPerson).not.toHaveBeenCalled();
    expect(openBot).not.toHaveBeenCalled();
    expect(join).not.toHaveBeenCalled();
    expect(mine.send).not.toHaveBeenCalled();
    expect(mine.membership).not.toHaveBeenCalled();
    expect(mine.messages).not.toHaveBeenCalled();
  });

  it('a room of another kind is refused even for someone in it', async () => {
    mine.roomType.mockResolvedValue(HYPHA_ROOM_TYPES.signal);
    expect(await run()).toMatchObject({ field: 'room' });
    expect(mine.send).not.toHaveBeenCalled();
  });

  it('a refusal of the write rule spends no rate budget', async () => {
    decide.mockResolvedValue({ ok: false, code: 'forbidden', message: 'x' });
    expect(await run()).toMatchObject({ ok: false, code: 'forbidden' });
    expect(take).not.toHaveBeenCalled();
    expect(mine.send).not.toHaveBeenCalled();
  });

  it('an unknown section key is invalid input', async () => {
    expect(await run({ sectionKey: 'not-a-section' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'sectionKey',
    });
    expect(getSection).not.toHaveBeenCalled();
  });
});
