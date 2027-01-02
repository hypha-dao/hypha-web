import { beforeEach, describe, expect, it, vi } from 'vitest';

const HS = 'matrix.hypha.earth';
const BOT = `@hypha_bot_prod:${HS}`;
const mxid = (name: string) => `@${name}:${HS}`;

const world = vi.hoisted(() => ({
  rooms: new Map<
    string,
    {
      creator: string;
      type?: string;
      members: Map<string, string>;
      archived?: boolean;
    }
  >(),
  aliases: new Map<string, string>(),
  records: new Map<
    string,
    Array<{
      kind: string;
      id: number;
      spaceId: number | null;
      status?: string;
    }>
  >(),
  /** The record a browser stores a room on, by `kind:slug` (a context section: `context:key`). */
  owners: new Map<
    string,
    {
      id: number;
      spaceId: number | null;
      chatRoomId: string | null;
      label?: string;
    }
  >(),
  /** Author and invited people of the quest draft a test links. */
  draft: { authorPersonId: 1, invited: [] as number[] },
  /** Who created the proposal; null when a space made it. */
  proposalCreatorId: 3 as number | null,
  joinRequest: false,
  /** Documents the Compass section a test links is linked to. */
  sectionDocuments: [] as number[],
  /** Stored memberships as `spaceId:personId`. */
  stored: new Set<string>(),
  onChain: {
    members: new Map<number, string[]>(),
    delegates: new Map<number, string[]>(),
    delegators: new Map<string, string[]>(),
  },
  created: [] as Array<{ type?: string; admin?: string }>,
}));

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: {} }));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: vi.fn(async (token: string) =>
    token.startsWith('token-')
      ? { ok: true, userId: token.slice('token-'.length) }
      : { ok: false, reason: 'invalid' },
  ),
}));

type TestPerson = { id: number; address: string };
const PEOPLE: Record<string, TestPerson> = {
  member: { id: 1, address: '0xAAA1' },
  outsider: { id: 2, address: '0xAAA2' },
  peer: { id: 3, address: '0xAAA3' },
  chain: { id: 4, address: '0xAAA4' },
  delegate: { id: 5, address: '0xAAA5' },
};
const nameOfId = (id: number) =>
  Object.keys(PEOPLE).find((name) => PEOPLE[name]!.id === id)!;

vi.mock('../../../people/server/queries', () => ({
  findPersonBySub: vi.fn(async ({ sub }: { sub: string }) => PEOPLE[sub]),
}));
vi.mock('../person-matrix-user-id', () => ({
  resolvePersonMatrixUserId: vi.fn(async ({ personId }) =>
    mxid(nameOfId(personId)),
  ),
}));

const ROOT = {
  id: 10,
  slug: 'root',
  parentId: null,
  web3SpaceId: 100,
  chatRoomId: null,
};
const SUB = {
  id: 11,
  slug: 'sub',
  parentId: 10,
  web3SpaceId: 110,
  chatRoomId: null,
};
const OTHER = {
  id: 12,
  slug: 'sibling',
  parentId: 10,
  web3SpaceId: 120,
  chatRoomId: null,
};
const SPACES = [ROOT, SUB, OTHER];

vi.mock('../../../space/server/queries', () => ({
  findSpaceById: vi.fn(async ({ id }) => SPACES.find((s) => s.id === id)),
  findSpaceShellBySlug: vi.fn(
    async ({ slug }) => SPACES.find((s) => s.slug === slug) ?? null,
  ),
  findAllOrganizationSpacesForNodeById: vi.fn(async () => SPACES),
}));
vi.mock('../../../space/server/authorize-space-panel-interaction', () => ({
  authorizeSpacePanelInteraction: vi.fn(async ({ spaceSlug, authToken }) => {
    const person = PEOPLE[authToken.slice('token-'.length)];
    const space = SPACES.find((s) => s.slug === spaceSlug);
    return {
      authorized: Boolean(
        person && space && world.stored.has(`${space.id}:${person.id}`),
      ),
    };
  }),
}));
vi.mock('../../../space/server/is-on-chain-member-or-delegate', () => ({
  isOnChainMemberOrDelegate: vi.fn(async (web3SpaceId: number, address) =>
    (world.onChain.delegators.get(`${web3SpaceId}:${address}`) ?? []).some(
      (d) => world.onChain.members.get(web3SpaceId)?.includes(d),
    ),
  ),
}));
vi.mock('../../../common/web3/public-client', () => ({
  publicClient: {
    readContract: vi.fn(async ({ functionName, args }) => {
      const { members, delegates, delegators } = world.onChain;
      const spacesWith = (map: Map<number, string[]>) =>
        [...map]
          .filter(([, list]) => list.includes(args[0]))
          .map(([id]) => BigInt(id));
      if (functionName === 'getSpaceDetails') {
        return [0, 0, 0, 0, members.get(Number(args[0])) ?? []];
      }
      if (functionName === 'getDelegatesForSpace') {
        return delegates.get(Number(args[0])) ?? [];
      }
      if (functionName === 'getDelegators') {
        return delegators.get(`${Number(args[1])}:${args[0]}`) ?? [];
      }
      if (functionName === 'getMemberSpaces') return spacesWith(members);
      if (functionName === 'getSpacesForDelegate') return spacesWith(delegates);
      throw new Error(`unexpected read ${functionName}`);
    }),
  },
}));

vi.mock('../room-records', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../room-records')>()),
  findRoomRecords: vi.fn(async ({ roomId }) => world.records.get(roomId) ?? []),
  findPeopleByMatrixUserIds: vi.fn(async ({ matrixUserIds }) =>
    (matrixUserIds as string[]).flatMap((matrixUserId) => {
      const name = matrixUserId.slice(1).split(':')[0]!;
      const person = PEOPLE[name];
      return person
        ? [{ matrixUserId, personId: person.id, address: person.address }]
        : [];
    }),
  ),
  findMemberPersonIds: vi.fn(async ({ spaceIds, personIds }) =>
    (personIds as number[]).filter((personId) =>
      (spaceIds as number[]).some((s) => world.stored.has(`${s}:${personId}`)),
    ),
  ),
  findRoomOwner: vi.fn(
    async (owner: { kind: string; slug?: string; sectionKey?: string }) =>
      world.owners.get(`${owner.kind}:${owner.slug ?? owner.sectionKey}`) ??
      null,
  ),
  findQuestDraftAudiences: vi.fn(async () => [
    {
      authorPersonId: world.draft.authorPersonId,
      payload: { invited: world.draft.invited },
    },
  ]),
  findSectionDocumentIds: vi.fn(async () => world.sectionDocuments),
  findProposalOwner: vi.fn(
    async (proposal: { documentSlug?: string; documentId?: number }) =>
      proposal.documentSlug === 'the-proposal' || proposal.documentId === 1
        ? {
            spaceId: SUB.id,
            creatorId: world.proposalCreatorId,
            joinRequest: world.joinRequest,
          }
        : null,
  ),
}));

vi.mock('../../../space-quests/server/drafts', () => ({
  questDraftVisibleToViewer: (
    viewerPersonId: number,
    draft: { authorPersonId: number; payload: { invited: number[] } },
  ) =>
    draft.authorPersonId === viewerPersonId ||
    draft.payload.invited.includes(viewerPersonId),
}));

vi.mock('../matrix-http-client', async (importOriginal) => {
  const room = (roomId: string) => {
    const found = world.rooms.get(roomId);
    if (!found) throw new Error('M_FORBIDDEN');
    return found;
  };
  const newRoom = (type?: string, admin?: string) => {
    const roomId = `!new-${world.created.length}:matrix.hypha.earth`;
    world.created.push({ type, admin });
    world.rooms.set(roomId, {
      creator: '@hypha_bot_prod:matrix.hypha.earth',
      type,
      members: new Map(),
    });
    return roomId;
  };
  return {
    ...(await importOriginal<typeof import('../matrix-http-client')>()),
    getMatrixHomeserverUrl: () => 'https://matrix.example',
    getMatrixBotAsToken: () => 'bot-token',
    getMatrixBotUserId: () => '@hypha_bot_prod:matrix.hypha.earth',
    getMatrixAdditionalBotAsTokens: () => [],
    matrixWhoAmI: async () => '@hypha_bot_prod:matrix.hypha.earth',
    matrixGetRoomState: async (roomId: string) => {
      const found = room(roomId);
      return [
        {
          type: 'm.room.create',
          sender: found.creator,
          content: found.type ? { type: found.type } : {},
        },
        ...[...found.members].map(([userId, membership]) => ({
          type: 'm.room.member',
          state_key: userId,
          content: { membership },
        })),
        ...(found.archived
          ? [{ type: 'io.hypha.room.archived', content: { archived: true } }]
          : []),
      ];
    },
    matrixResolveRoomAlias: async (alias: string) =>
      world.aliases.get(alias) ?? null,
    matrixGetRoomType: async (roomId: string) => room(roomId).type ?? null,
    matrixGetJoinOrInviteRoomMembers: async (roomId: string) => [
      ...room(roomId).members.keys(),
    ],
    matrixInviteUser: async () => undefined,
    matrixJoinRoomAsPuppet: async (roomId: string, userId: string) => {
      room(roomId).members.set(userId, 'join');
    },
    matrixCreateRoom: async (
      _name: string,
      _token: string,
      _hs: string,
      type?: string,
    ) => newRoom(type),
    matrixCreateAliasedRoom: async (
      _name: string,
      localpart: string,
      _token: string,
      _hs: string,
      type?: string,
    ) => {
      const roomId = newRoom(type);
      world.aliases.set(`#${localpart}:matrix.hypha.earth`, roomId);
      return roomId;
    },
    matrixDeleteRoomAlias: async (alias: string) => {
      world.aliases.delete(alias);
    },
    matrixApplyRoomPowerLevels: async (
      _roomId: string,
      _token: string,
      _hs: string,
      { grantPl100ToUserId }: { grantPl100ToUserId?: string },
    ) => {
      const last = world.created.at(-1);
      if (last && grantPl100ToUserId) last.admin = grantPl100ToUserId;
    },
  };
});

import {
  addRoomMembersAction,
  createBotOwnedRoomAction,
  ensureDirectPairRoomAction,
  ensureEcosystemChatRoomAction,
  ensureMemberJoinedRoomAction,
  ensureNetworkChatRoomAction,
  ensurePublicChatRoomAction,
} from '../actions';
import { HYPHA_ROOM_TYPES } from '../../room-types';
import { findPeopleByMatrixUserIds } from '../room-records';
import { checkRoomLink, roomLinkRefusal } from '../room-access';

const as = (name: string) => ({ authToken: `token-${name}` });
const ROOM = '!room:matrix.hypha.earth';

function seedRoom(
  {
    type,
    creator = BOT,
    members = {},
    archived,
  }: {
    type?: string;
    creator?: string;
    members?: Record<string, string>;
    archived?: boolean;
  },
  roomId = ROOM,
) {
  world.rooms.set(roomId, {
    creator,
    type,
    members: new Map(
      Object.entries(members).map(([name, value]) => [mxid(name), value]),
    ),
    archived,
  });
}

const link = (
  kind: string,
  spaceId = SUB.id,
  { id = 1, status = 'proposed' }: { id?: number; status?: string } = {},
) =>
  world.records.set(ROOM, [
    ...(world.records.get(ROOM) ?? []),
    { kind, id, spaceId, ...(kind === 'quest' ? { status } : {}) },
  ]);

const membership = (name: string, roomId = ROOM) =>
  world.rooms.get(roomId)!.members.get(mxid(name));

const join = (name: string, roomId = ROOM) =>
  ensureMemberJoinedRoomAction({ roomId }, as(name));

beforeEach(() => {
  world.rooms.clear();
  world.aliases.clear();
  world.records.clear();
  world.owners.clear();
  world.stored.clear();
  world.onChain.members.clear();
  world.onChain.delegates.clear();
  world.onChain.delegators.clear();
  world.created.length = 0;
  world.draft.authorPersonId = PEOPLE.member!.id;
  world.draft.invited = [];
  world.proposalCreatorId = PEOPLE.peer!.id;
  world.joinRequest = false;
  world.sectionDocuments = [];
  world.stored.add(`${SUB.id}:${PEOPLE.member!.id}`);
  world.stored.add(`${SUB.id}:${PEOPLE.peer!.id}`);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('room actions need a verified session', () => {
  it.each([undefined, '', 'forged'])('reject the token %j', async (token) => {
    seedRoom({ type: HYPHA_ROOM_TYPES.space });
    const session = { authToken: token };
    const calls = [
      () => ensureMemberJoinedRoomAction({ roomId: ROOM }, session),
      () =>
        addRoomMembersAction(
          { roomId: ROOM, matrixUserIds: [mxid('peer')] },
          session,
        ),
      () =>
        createBotOwnedRoomAction(
          { title: 't', roomType: HYPHA_ROOM_TYPES.group },
          session,
        ),
      () => ensureNetworkChatRoomAction(session),
      () => ensureEcosystemChatRoomAction({ spaceSlug: 'sub' }, session),
      () => ensurePublicChatRoomAction({ spaceSlug: 'sub' }, session),
      () =>
        ensureDirectPairRoomAction(
          { otherMatrixUserId: mxid('peer') },
          session,
        ),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toThrow('Sign in to continue.');
    }
    expect(world.created).toEqual([]);
    expect(world.rooms.get(ROOM)!.members.size).toBe(0);
  });
});

describe('joining a room', () => {
  const KINDS = [
    ['space', HYPHA_ROOM_TYPES.space],
    ['signal', HYPHA_ROOM_TYPES.signal],
    ['proposal', HYPHA_ROOM_TYPES.proposal],
    ['context', HYPHA_ROOM_TYPES.context],
    ['quest', HYPHA_ROOM_TYPES.quest],
    ['deal', HYPHA_ROOM_TYPES.pipeline],
  ] as const;

  it.each(KINDS)('%s room: members only', async (kind, type) => {
    seedRoom({ type });
    link(kind);
    expect(await join('outsider')).toEqual({
      joined: false,
      reason: 'members_only',
    });
    expect(membership('outsider')).toBeUndefined();
    expect(await join('member')).toEqual({ joined: true });
    expect(membership('member')).toBe('join');
  });

  it('joins the signed-in caller and nobody named by the browser', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.space });
    link('space');
    await ensureMemberJoinedRoomAction(
      { roomId: ROOM, matrixUserId: mxid('outsider') } as { roomId: string },
      as('member'),
    );
    expect([...world.rooms.get(ROOM)!.members.keys()]).toEqual([
      mxid('member'),
    ]);
  });

  it('admits members into a linked room made before rooms had a type', async () => {
    seedRoom({ creator: mxid('peer') });
    link('space');
    expect(await join('member')).toEqual({ joined: true });
    expect((await join('outsider')).joined).toBe(false);
  });

  it.each([
    ['of another kind', { type: HYPHA_ROOM_TYPES.dm }],
    [
      'typed by someone other than a bot',
      { type: HYPHA_ROOM_TYPES.space, creator: mxid('peer') },
    ],
  ])('refuses a linked room %s', async (_label, room) => {
    seedRoom(room);
    link('space');
    expect(await join('member')).toEqual({ joined: false });
  });

  it('refuses a room linked to more than one record', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.space });
    link('space', SUB.id);
    link('space', OTHER.id);
    world.stored.add(`${OTHER.id}:${PEOPLE.member!.id}`);
    expect(await join('member')).toEqual({ joined: false });
  });

  it.each([HYPHA_ROOM_TYPES.network, HYPHA_ROOM_TYPES.spacePublic])(
    'admits any signed-in person into an unlinked %s room made by a bot',
    async (type) => {
      seedRoom({ type });
      expect(await join('outsider')).toEqual({ joined: true });
      seedRoom({ type, creator: mxid('peer') });
      expect((await join('outsider')).joined).toBe(false);
    },
  );

  it.each([
    HYPHA_ROOM_TYPES.group,
    HYPHA_ROOM_TYPES.dm,
    HYPHA_ROOM_TYPES.ecosystem,
    HYPHA_ROOM_TYPES.space,
    undefined,
  ])('refuses an unlinked room of type %s', async (type) => {
    seedRoom({ type });
    expect(await join('member')).toEqual({ joined: false });
  });

  it('accepts an invite, and resolves an alias before deciding', async () => {
    seedRoom({
      type: HYPHA_ROOM_TYPES.group,
      members: { outsider: 'invite' },
    });
    world.aliases.set(`#some-alias:${HS}`, ROOM);
    expect(await join('outsider', `#some-alias:${HS}`)).toEqual({
      joined: true,
    });
    expect(membership('outsider')).toBe('join');
  });

  it('refuses a room the bot cannot see', async () => {
    expect(await join('member', `!missing:${HS}`)).toEqual({ joined: false });
  });
});

describe('adding other people', () => {
  const add = (caller: string, ...names: string[]) =>
    addRoomMembersAction(
      { roomId: ROOM, matrixUserIds: names.map(mxid) },
      as(caller),
    );

  it.each(['signal', 'proposal', 'context'] as const)(
    '%s room: a member adds members, stored or on chain',
    async (kind) => {
      seedRoom({ type: HYPHA_ROOM_TYPES[kind] });
      link(kind);
      world.onChain.members.set(SUB.web3SpaceId, ['0xAAA4']);
      world.onChain.delegates.set(SUB.web3SpaceId, ['0xAAA5']);
      world.onChain.delegators.set(`${SUB.web3SpaceId}:0xAAA5`, ['0xAAA4']);
      expect(
        await add('member', 'peer', 'chain', 'delegate', 'outsider', 'nobody'),
      ).toEqual({ failed: [mxid('outsider'), mxid('nobody')] });
      for (const name of ['peer', 'chain', 'delegate']) {
        expect(membership(name)).toBe('join');
      }
      expect(membership('outsider')).toBeUndefined();
    },
  );

  it('adds at most 50 people in one call and ignores what is not an id', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.group, members: { member: 'join' } });
    const many = Array.from({ length: 51 }, (_, i) => mxid(`nobody${i}`));
    const { failed } = await addRoomMembersAction(
      { roomId: ROOM, matrixUserIds: [7 as never, ...many] },
      as('member'),
    );
    expect(failed).toHaveLength(51);
    expect(findPeopleByMatrixUserIds).toHaveBeenLastCalledWith(
      { matrixUserIds: many.slice(0, 50) },
      expect.anything(),
    );
  });

  it('a non-member adds nobody', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.signal });
    link('signal');
    expect(await add('outsider', 'peer')).toEqual({ failed: [mxid('peer')] });
    expect(membership('peer')).toBeUndefined();
  });

  it.each(['space', 'quest', 'deal'] as const)(
    '%s room: the browser adds nobody',
    async (kind) => {
      seedRoom({
        type: kind === 'deal' ? HYPHA_ROOM_TYPES.pipeline : undefined,
        members: { member: 'join' },
      });
      link(kind);
      expect(await add('member', 'peer')).toEqual({ failed: [mxid('peer')] });
    },
  );

  it('group: someone in it adds a Hypha person', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.group, members: { member: 'join' } });
    expect(await add('member', 'outsider', 'nobody')).toEqual({
      failed: [mxid('nobody')],
    });
    expect(membership('outsider')).toBe('join');
  });

  it.each([
    ['the caller is not in it', { members: { peer: 'join' } }],
    ['it is archived', { members: { member: 'join' }, archived: true }],
    ['no bot made it', { members: { member: 'join' }, creator: mxid('peer') }],
  ])('group: nobody is added when %s', async (_label, room) => {
    seedRoom({ type: HYPHA_ROOM_TYPES.group, ...room });
    expect(await add('member', 'outsider')).toEqual({
      failed: [mxid('outsider')],
    });
  });
});

describe('creating a room', () => {
  const create = (
    caller: string,
    request: Parameters<typeof createBotOwnedRoomAction>[0],
  ) => createBotOwnedRoomAction(request, as(caller));

  it('group: its creator is joined and gets full rights', async () => {
    const result = await create('outsider', {
      title: 't',
      roomType: HYPHA_ROOM_TYPES.group,
    });
    expect(membership('outsider', result!.roomId!)).toBe('join');
    expect(world.created).toEqual([
      { type: HYPHA_ROOM_TYPES.group, admin: mxid('outsider') },
    ]);
  });

  it('proposal: full rights go to the proposal creator', async () => {
    const result = await create('member', {
      title: 't',
      roomType: HYPHA_ROOM_TYPES.proposal,
      documentSlug: 'the-proposal',
    });
    expect(membership('member', result!.roomId!)).toBe('join');
    expect(world.created[0]!.admin).toBe(mxid('peer'));
  });

  it.each([HYPHA_ROOM_TYPES.space, HYPHA_ROOM_TYPES.context] as const)(
    '%s: nobody gets full rights',
    async (roomType) => {
      await create('member', { title: 't', roomType, spaceSlug: 'sub' });
      expect(world.created).toEqual([{ type: roomType, admin: undefined }]);
    },
  );

  it('join request: the person asking opens its room, and adds nobody', async () => {
    world.proposalCreatorId = PEOPLE.outsider!.id;
    world.joinRequest = true;
    const result = await create('outsider', {
      title: 't',
      roomType: HYPHA_ROOM_TYPES.proposal,
      documentSlug: 'the-proposal',
    });
    expect(membership('outsider', result!.roomId!)).toBe('join');
    expect(world.created[0]!.admin).toBe(mxid('outsider'));

    seedRoom({ type: HYPHA_ROOM_TYPES.proposal });
    link('proposal');
    expect(await join('outsider')).toEqual({ joined: true });
    const { failed } = await addRoomMembersAction(
      { roomId: ROOM, matrixUserIds: [mxid('peer')] },
      as('outsider'),
    );
    expect(failed).toEqual([mxid('peer')]);
    expect(membership('peer')).toBeUndefined();
    expect(await join('peer')).toEqual({ joined: true });
  });

  it('other proposals: a creator who is not a member stays out', async () => {
    world.proposalCreatorId = PEOPLE.outsider!.id;
    const refused = { reason: 'members_only' };
    expect(
      await create('outsider', {
        title: 't',
        roomType: HYPHA_ROOM_TYPES.proposal,
        documentSlug: 'the-proposal',
      }),
    ).toEqual({ roomId: null, ...refused });
    seedRoom({ type: HYPHA_ROOM_TYPES.proposal });
    link('proposal');
    expect(await join('outsider')).toEqual({ joined: false, ...refused });
  });

  it('proposal made by a space: no person gets full rights', async () => {
    world.proposalCreatorId = null;
    await create('member', {
      title: 't',
      roomType: HYPHA_ROOM_TYPES.proposal,
      documentSlug: 'the-proposal',
    });
    expect(world.created[0]!.admin).toBeUndefined();
  });

  it('refuses non-members and creates nothing', async () => {
    for (const request of [
      { title: 't', roomType: HYPHA_ROOM_TYPES.space, spaceSlug: 'sub' },
      { title: 't', roomType: HYPHA_ROOM_TYPES.context, spaceSlug: 'sub' },
      {
        title: 't',
        roomType: HYPHA_ROOM_TYPES.proposal,
        documentSlug: 'the-proposal',
      },
    ] as const) {
      expect(await create('outsider', request)).toEqual({
        roomId: null,
        reason: 'members_only',
      });
    }
    expect(world.created).toEqual([]);
  });

  it('refuses kinds only server code creates', async () => {
    await create('member', {
      title: 't',
      roomType: HYPHA_ROOM_TYPES.signal,
    } as never);
    expect(world.created).toEqual([]);
  });
});

describe('shared and direct rooms', () => {
  it('opens the network room for any signed-in person', async () => {
    const result = await ensureNetworkChatRoomAction(as('outsider'));
    expect(membership('outsider', result!.roomId)).toBe('join');
  });

  it('opens a public room only for a space that exists', async () => {
    const result = await ensurePublicChatRoomAction(
      { spaceSlug: 'sub' },
      as('outsider'),
    );
    expect(membership('outsider', result!.roomId)).toBe('join');
    expect(
      await ensurePublicChatRoomAction({ spaceSlug: 'nope' }, as('outsider')),
    ).toBeNull();
    expect(world.created).toHaveLength(1);
  });

  it('honours the member room hint only for a member room a bot made', async () => {
    const open = (memberRoomId?: string) =>
      ensurePublicChatRoomAction(
        { spaceSlug: 'sub', memberRoomId },
        as('outsider'),
      );
    const first = await open();
    // The public room named as the hint: it must keep its alias.
    expect(await open(first!.roomId)).toEqual(first);
    seedRoom({ type: HYPHA_ROOM_TYPES.space });
    world.aliases.set(`#hypha-public-sub:${HS}`, ROOM);
    const reopened = await open(ROOM);
    expect(reopened!.roomId).not.toBe(ROOM);
    expect(membership('outsider')).toBeUndefined();
  });

  const ecosystem = (name: string, spaceSlug = 'sub') =>
    ensureEcosystemChatRoomAction({ spaceSlug }, as(name));

  it.each([
    ['a stored membership', () => world.stored.add(`${OTHER.id}:2`)],
    [
      'an on-chain membership',
      () => world.onChain.members.set(OTHER.web3SpaceId, ['0xAAA2']),
    ],
    [
      'an on-chain delegation',
      () => {
        world.onChain.members.set(OTHER.web3SpaceId, ['0xAAA4']);
        world.onChain.delegates.set(OTHER.web3SpaceId, ['0xAAA2']);
        world.onChain.delegators.set(`${OTHER.web3SpaceId}:0xAAA2`, ['0xAAA4']);
      },
    ],
  ])('opens the ecosystem room for %s in another space', async (_l, seed) => {
    seed();
    const result = await ecosystem('outsider');
    expect(membership('outsider', result!.roomId!)).toBe('join');
    expect(world.aliases.has(`#hypha-ecosystem-root:${HS}`)).toBe(true);
  });

  it('refuses the ecosystem room to non-members and unknown spaces', async () => {
    expect(await ecosystem('outsider')).toEqual({
      roomId: null,
      reason: 'members_only',
    });
    expect(await ecosystem('member', 'nope')).toBeNull();
    expect(world.created).toEqual([]);
  });

  it('opens a direct room for the caller and one other Hypha person', async () => {
    const open = (other: string) =>
      ensureDirectPairRoomAction(
        { otherMatrixUserId: mxid(other) },
        as('member'),
      );
    const result = await open('outsider');
    expect(membership('member', result!.roomId)).toBe('join');
    expect(membership('outsider', result!.roomId)).toBe('join');
    expect(await open('member')).toBeNull();
    expect(await open('nobody')).toBeNull();
    expect(world.created).toHaveLength(1);
  });
});

describe('quest rooms', () => {
  it('a draft room admits its author', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    link('questDraft');
    expect((await join('outsider')).joined).toBe(false);
    expect(await join('member')).toEqual({ joined: true });
  });

  it('a draft room is closed to members who were not invited onto it', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    link('questDraft');
    expect((await join('peer')).joined).toBe(false);
    expect(membership('peer')).toBeUndefined();

    world.draft.invited = [PEOPLE.peer!.id];
    expect(await join('peer')).toEqual({ joined: true });
  });

  it('once the quest is proposed, its room is open to members of the space', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    link('questDraft');
    link('quest');
    expect(await join('peer')).toEqual({ joined: true });
  });

  it('a quest that was proposed again keeps its room', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    link('quest');
    link('proposal');
    link('quest');
    link('proposal');
    expect(await join('member')).toEqual({ joined: true });
  });

  it('a quest that took its proposal room admits members', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.proposal });
    link('quest');
    link('proposal');
    expect(await join('outsider')).toEqual({
      joined: false,
      reason: 'members_only',
    });
    expect(await join('member')).toEqual({ joined: true });
  });

  it('a task room admits members of its quest space only', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.questTask });
    link('questTask');
    expect(await join('outsider')).toEqual({
      joined: false,
      reason: 'members_only',
    });
    expect(await join('member')).toEqual({ joined: true });
  });

  it('a task room of another type is refused', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.space });
    link('questTask');
    expect((await join('member')).joined).toBe(false);
    expect(membership('member')).toBeUndefined();
  });

  it('a quest, its draft and its proposal may share one room', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    link('quest');
    link('questDraft');
    link('proposal');
    expect(await join('outsider')).toEqual({
      joined: false,
      reason: 'members_only',
    });
    expect(await join('member')).toEqual({ joined: true });
  });

  it.each([
    [
      'two spaces',
      [['quest', SUB.id] as const, ['questDraft', OTHER.id] as const],
    ],
    [
      'two proposals and no quest',
      [['proposal', SUB.id] as const, ['proposal', SUB.id] as const],
    ],
    ['a space room', [['space', SUB.id] as const, ['quest', SUB.id] as const]],
    ['a signal', [['signal', SUB.id] as const, ['quest', SUB.id] as const]],
  ])('refuses a room shared across %s', async (_name, records) => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    for (const [kind, spaceId] of records) link(kind, spaceId);
    expect((await join('member')).joined).toBe(false);
    expect(membership('member')).toBeUndefined();
  });

  it('a proposed quest: a member adds members to the discussion', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    link('quest');
    link('proposal');
    const { failed } = await addRoomMembersAction(
      { roomId: ROOM, matrixUserIds: [mxid('peer'), mxid('outsider')] },
      as('member'),
    );
    expect(failed).toEqual([mxid('outsider')]);
    expect(membership('peer')).toBe('join');
  });

  it.each(['active', 'paused', 'completed'])(
    'an %s quest: opening its proposal adds nobody, members still join',
    async (status) => {
      seedRoom({ type: HYPHA_ROOM_TYPES.quest });
      link('quest', SUB.id, { status });
      link('proposal');
      const { failed } = await addRoomMembersAction(
        { roomId: ROOM, matrixUserIds: [mxid('peer')] },
        as('member'),
      );
      expect(failed).toEqual([mxid('peer')]);
      expect(await join('member')).toEqual({ joined: true });
    },
  );

  it('the browser adds nobody to a quest room without a proposal', async () => {
    seedRoom({
      type: HYPHA_ROOM_TYPES.quest,
      members: { member: 'join' },
    });
    link('quest');
    link('questDraft');
    const shared = await addRoomMembersAction(
      { roomId: ROOM, matrixUserIds: [mxid('peer')] },
      as('member'),
    );
    expect(shared.failed).toEqual([mxid('peer')]);

    world.records.set(ROOM, []);
    link('quest');
    const single = await addRoomMembersAction(
      { roomId: ROOM, matrixUserIds: [mxid('peer')] },
      as('member'),
    );
    expect(single.failed).toEqual([mxid('peer')]);
    expect(membership('peer')).toBeUndefined();
  });
});

describe('Compass section rooms', () => {
  it.each([HYPHA_ROOM_TYPES.context, HYPHA_ROOM_TYPES.proposal])(
    'a section and its proposals share a %s room with members',
    async (type) => {
      seedRoom({ type });
      link('context');
      link('proposal');
      link('proposal');
      expect(await join('outsider')).toEqual({
        joined: false,
        reason: 'members_only',
      });
      expect(await join('member')).toEqual({ joined: true });
      const { failed } = await addRoomMembersAction(
        { roomId: ROOM, matrixUserIds: [mxid('peer'), mxid('outsider')] },
        as('member'),
      );
      expect(failed).toEqual([mxid('outsider')]);
      expect(membership('peer')).toBe('join');
    },
  );

  it('a section revised many times still admits members', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.context });
    link('context');
    for (let id = 1; id <= 30; id++) link('proposal', SUB.id, { id });
    expect(await join('member')).toEqual({ joined: true });
  });

  it('refuses a room two sections share', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.context });
    link('context');
    link('context');
    link('proposal');
    expect((await join('member')).joined).toBe(false);
  });

  const owners = () => {
    world.owners.set('proposal:p', {
      id: 1,
      spaceId: SUB.id,
      chatRoomId: null,
    });
    world.owners.set('context:mission', {
      id: 7,
      spaceId: SUB.id,
      chatRoomId: null,
    });
  };
  const storeOn = (kind: 'proposal' | 'context') => {
    world.rooms.get(ROOM)!.members.set(mxid('member'), 'join');
    return checkRoomLink(
      {
        roomId: ROOM,
        personId: PEOPLE.member!.id,
        owner:
          kind === 'proposal'
            ? { kind, slug: 'p' }
            : { kind, spaceSlug: 'sub', sectionKey: 'mission' },
      },
      { db: {} as never },
    );
  };

  it("lets a linked proposal take its section's room, and no other", async () => {
    owners();
    seedRoom({ type: HYPHA_ROOM_TYPES.context });
    link('context');
    expect(await storeOn('proposal')).toBe('linked');
    world.sectionDocuments = [1];
    expect(await storeOn('proposal')).toBe('ok');
  });

  it("lets a section take its linked proposal's room, and no other", async () => {
    owners();
    seedRoom({ type: HYPHA_ROOM_TYPES.proposal });
    link('proposal');
    expect(await storeOn('context')).toBe('linked');
    world.sectionDocuments = [1];
    expect(await storeOn('context')).toBe('ok');
  });

  it('lets only a Compass proposal keep a Context room made for it', async () => {
    owners();
    seedRoom({ type: HYPHA_ROOM_TYPES.context });
    expect(await storeOn('proposal')).toBe('unfit');
    world.owners.get('proposal:p')!.label = 'Space Context';
    expect(await storeOn('proposal')).toBe('ok');
  });
});

describe('storing a room on a record', () => {
  const owner = { kind: 'space', slug: 'sub' } as const;
  const check = (
    roomId = ROOM,
    who: Parameters<typeof checkRoomLink>[0]['owner'] = owner,
    inRoom = true,
  ) => {
    if (inRoom) world.rooms.get(roomId)?.members.set(mxid('member'), 'join');
    return checkRoomLink(
      { roomId, owner: who, personId: PEOPLE.member!.id },
      { db: {} as never },
    );
  };

  beforeEach(() => {
    world.owners.set('space:sub', {
      id: SUB.id,
      spaceId: SUB.id,
      chatRoomId: null,
    });
    world.owners.set('proposal:p', {
      id: 40,
      spaceId: SUB.id,
      chatRoomId: null,
    });
    world.owners.set('context:goals', {
      id: 50,
      spaceId: SUB.id,
      chatRoomId: null,
    });
  });

  it('takes a room the bot made for this kind of record', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.space });
    expect(await check()).toBe('ok');
  });

  it.each([
    ['of another type', { type: HYPHA_ROOM_TYPES.group }],
    [
      'made by a person',
      { type: HYPHA_ROOM_TYPES.space, creator: mxid('member') },
    ],
    ['without a type', {}],
  ])('refuses a room %s', async (_name, room) => {
    seedRoom(room);
    expect(await check()).toBe('unfit');
  });

  it('refuses a room the person storing it is not in', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.space });
    expect(await check(ROOM, owner, false)).toBe('unfit');
  });

  it('counts only the known bot accounts as the bot', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.space, creator: mxid('my_hypha_bot') });
    expect(await check()).toBe('unfit');
  });

  it('refuses a room that cannot be read, and an alias', async () => {
    expect(await check('!missing:matrix.hypha.earth')).toBe('unfit');
    world.aliases.set('#hypha-network:matrix.hypha.earth', ROOM);
    seedRoom({ type: HYPHA_ROOM_TYPES.space });
    expect(await check('#hypha-network:matrix.hypha.earth')).toBe('unfit');
  });

  it('refuses a room another record holds', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.space });
    link('signal');
    expect(await check()).toBe('linked');
  });

  it('keeps the room a record already holds, whatever its type', async () => {
    seedRoom({});
    link('space');
    world.owners.set('space:sub', {
      id: 1,
      spaceId: SUB.id,
      chatRoomId: ` ${ROOM} `,
    });
    expect(await check()).toBe('ok');
  });

  it("lets a proposal take its quest's room, from the same space only", async () => {
    const proposal = { kind: 'proposal', slug: 'p' } as const;
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    link('quest', SUB.id);
    link('questDraft', SUB.id);
    expect(await check(ROOM, proposal)).toBe('ok');
    // Proposed again: the earlier proposal holds the room too.
    link('proposal', SUB.id, { id: 39 });
    expect(await check(ROOM, proposal)).toBe('ok');

    world.records.set(ROOM, []);
    link('quest', OTHER.id);
    expect(await check(ROOM, proposal)).toBe('linked');
  });

  it('keeps a room that only a draft holds away from a proposal', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    link('questDraft', SUB.id);
    expect(await check(ROOM, { kind: 'proposal', slug: 'p' })).toBe('linked');
  });

  it('keeps a quest room away from a Space and a Context section', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    link('quest');
    expect(await check(ROOM, owner)).toBe('linked');
    expect(
      await check(ROOM, {
        kind: 'context',
        spaceSlug: 'sub',
        sectionKey: 'goals',
      }),
    ).toBe('linked');
  });

  it('refuses a record that is not there', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.context });
    expect(
      await check(ROOM, {
        kind: 'context',
        spaceSlug: 'sub',
        sectionKey: 'unknown',
      }),
    ).toBe('unfit');
  });

  it('keeps an unlinked quest room away from a proposal', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.quest });
    expect(await check(ROOM, { kind: 'proposal', slug: 'p' })).toBe('unfit');
  });

  it('lets a proposal take its own kind of room', async () => {
    seedRoom({ type: HYPHA_ROOM_TYPES.proposal });
    expect(await check(ROOM, { kind: 'proposal', slug: 'p' })).toBe('ok');
  });

  it('answers with the words shown to the person', () => {
    expect(roomLinkRefusal('ok')).toBeNull();
    expect(roomLinkRefusal('linked')).toBe(
      'This chat room is already used elsewhere.',
    );
    expect(roomLinkRefusal('unfit')).toBe(
      'This chat room cannot be used here.',
    );
  });
});
