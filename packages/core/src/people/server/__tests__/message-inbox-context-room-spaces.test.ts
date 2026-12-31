import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const chain = vi.hoisted(() => ({
  /** `getMemberSpaces` of the caller's wallet, as the inbox lookup reads it. */
  readContract: vi.fn(),
  /** Levels per on-chain space id, as the transparency rule reads them. */
  readSpaceVisibilityBatch: vi.fn(),
  readMemberSpaceIds: vi.fn(),
  readDelegateSpaceIds: vi.fn(),
  readSpaceMembersBatch: vi.fn(),
  readDelegatorsBatch: vi.fn(),
}));
const matrix = vi.hoisted(() => ({
  openPersonMatrix: vi.fn(),
  joinedRooms: vi.fn(),
}));

vi.mock('../../../common/server/web3-rpc/client', () => ({
  web3Client: { readContract: chain.readContract },
}));
vi.mock('../../../governance/server/proposal-ids-withdrawn', () => ({
  proposalIdsWithdrawn: async () => new Set<number>(),
}));
vi.mock('../../../access/chain-reads', () => ({
  readSpaceVisibilityBatch: chain.readSpaceVisibilityBatch,
  readMemberSpaceIds: chain.readMemberSpaceIds,
  readDelegateSpaceIds: chain.readDelegateSpaceIds,
  readSpaceMembersBatch: chain.readSpaceMembersBatch,
  readDelegatorsBatch: chain.readDelegatorsBatch,
}));
vi.mock('../../../data-access/organisation', () => ({
  readSpaceTree: async () => [],
}));
vi.mock('../../../data-access/person-matrix', () => {
  class MatrixRequestError extends Error {
    constructor(public status: number) {
      super(`matrix ${status}`);
    }
  }
  return { MatrixRequestError, openPersonMatrix: matrix.openPersonMatrix };
});

import {
  coherences,
  documents,
  spaceQuests,
  spaces,
} from '@hypha-platform/storage-postgres';

import { roomSpaceAccessFor } from '../../../access/room-space-access';
import { clearChainFactsCaches } from '../../../access/viewer-access';
import type { ReadCtx } from '../../../data-access/types';
import {
  getMessageInboxContext,
  type MessageInboxRoomSpaceAccess,
} from '../message-inbox-context';

const WALLET = '0x00000000000000000000000000000000000000aa';
const CHANNEL = '00000000-0000-0000-0000-0000000000c1';
const SIGNAL_ROOM = '!archived-signal:example.org';
const PROPOSAL_ROOM = '!proposal:example.org';
const QUEST_ROOM = '!quest:example.org';
const SPACE_ROOM = '!space-chat:example.org';
const UNKNOWN_ROOM = '!nobody-owns-this:example.org';

/** On-chain ids: 11 is the ecosystem, 12 the circle inside it. */
const ECOSYSTEM = {
  id: 1,
  slug: 'energy',
  title: 'Energy',
  parentId: null,
  chatRoomId: SPACE_ROOM,
  logoUrl: 'https://img.example/energy.png',
  ecosystemLogoUrlLight: null,
  ecosystemLogoUrlDark: null,
  web3SpaceId: 11,
};
const CIRCLE = {
  id: 2,
  slug: 'energy-circle',
  title: 'Energy circle',
  parentId: 1,
  chatRoomId: null,
  logoUrl: null,
  ecosystemLogoUrlLight: null,
  ecosystemLogoUrlDark: null,
  web3SpaceId: 12,
};
const ENERGY_NAME = {
  slug: 'energy',
  title: 'Energy',
  logoUrl: 'https://img.example/energy.png',
};
const CIRCLE_NAME = {
  slug: 'energy-circle',
  title: 'Energy circle',
  logoUrl: 'https://img.example/energy.png',
};

const PUBLIC = { discoverability: 0, access: 0 };
const PRIVATE = { discoverability: 3, access: 3 };

type Rows = Record<string, unknown>[];
type Owners = {
  signals?: Rows;
  proposals?: Rows;
  quests?: Rows;
  /** Rooms that are a space's own chat. */
  spaceRooms?: Rows;
  /** Every space row the database holds. */
  spaces?: Rows;
  /** Spaces the caller's wallet is a member of, once the chain has said so. */
  memberSpaces?: Rows;
};

/**
 * A database that answers by table and by the columns asked for. The room
 * lookup asks each table that can own a room for `{ roomId, spaceId }`. The
 * first read of space rows is the caller's member spaces, when the chain
 * named any; every other read here finds nothing.
 */
function database(owners: Owners) {
  let memberSpacesPending = owners.memberSpaces !== undefined;
  const select = vi.fn((columns: Record<string, unknown>) => {
    const keys = Object.keys(columns).sort().join(',');
    let rows: Rows = [];
    const query = {
      from: (table: unknown) => {
        if (keys === 'roomId,spaceId') {
          if (table === coherences) rows = owners.signals ?? [];
          if (table === documents) rows = owners.proposals ?? [];
          if (table === spaceQuests) rows = owners.quests ?? [];
          if (table === spaces) rows = owners.spaceRooms ?? [];
        } else if (table === spaces && 'ecosystemLogoUrlLight' in columns) {
          if (memberSpacesPending) {
            memberSpacesPending = false;
            rows = owners.memberSpaces ?? [];
          } else {
            rows = owners.spaces ?? [];
          }
        }
        return query;
      },
      where: () => query,
      orderBy: () => query,
      limit: () => query,
      innerJoin: () => query,
      then: (
        resolve: (value: Rows) => unknown,
        reject: (reason: unknown) => unknown,
      ) => Promise.resolve(rows).then(resolve, reject),
    };
    return query;
  });
  return { select } as never;
}

const ctx: ReadCtx = {
  channelId: CHANNEL,
  actor: {
    kind: 'user',
    person: { id: 7 } as never,
    address: WALLET,
    channelId: CHANNEL,
  },
};

/** The checks the web route brings: the real rule, the caller's own session. */
const webAccess = () => roomSpaceAccessFor(ctx, { environments: ['preview'] });

/** The caller's own Matrix session is in these rooms. */
function sessionIn(rooms: string[]) {
  matrix.joinedRooms.mockResolvedValue(rooms);
  matrix.openPersonMatrix.mockResolvedValue({
    matrixUserIds: ['@self:example.org'],
    session: {
      kind: 'ok',
      matrixUserId: '@self:example.org',
      session: { joinedRooms: matrix.joinedRooms },
    },
  });
}

function levels(byWeb3Id: Record<number, typeof PUBLIC>) {
  chain.readSpaceVisibilityBatch.mockImplementation(async (ids: number[]) => {
    const found = new Map<number, typeof PUBLIC>();
    for (const id of ids) {
      if (byWeb3Id[id]) found.set(id, byWeb3Id[id]!);
    }
    return found;
  });
}

const read = (
  joinedRoomIds: string[],
  owners: Owners,
  roomSpaceAccess?: MessageInboxRoomSpaceAccess,
) =>
  getMessageInboxContext(
    { memberId: 7, walletAddress: WALLET, joinedRoomIds, roomSpaceAccess },
    { db: database(owners) },
  );

/** One room of each kind, all owned by the same two spaces. */
const EVERY_KIND: Owners = {
  signals: [{ roomId: SIGNAL_ROOM, spaceId: 2 }],
  proposals: [{ roomId: PROPOSAL_ROOM, spaceId: 1 }],
  quests: [{ roomId: QUEST_ROOM, spaceId: 2 }],
  spaceRooms: [{ roomId: SPACE_ROOM, spaceId: 1 }],
  spaces: [ECOSYSTEM, CIRCLE],
};
const EVERY_ROOM = [SIGNAL_ROOM, PROPOSAL_ROOM, QUEST_ROOM, SPACE_ROOM];

describe('getMessageInboxContext room spaces', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearChainFactsCaches();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // By default: the wallet is in no space, every space is private, and the
    // caller's chat session is in no room.
    chain.readContract.mockResolvedValue([]);
    chain.readMemberSpaceIds.mockResolvedValue([]);
    chain.readDelegateSpaceIds.mockResolvedValue([]);
    chain.readSpaceMembersBatch.mockResolvedValue(new Map());
    chain.readDelegatorsBatch.mockResolvedValue(new Map());
    levels({ 11: PRIVATE, 12: PRIVATE });
    sessionIn([]);
  });

  it('names the space of a room for a member, with no check beyond membership', async () => {
    chain.readContract.mockResolvedValue([12n]);
    const owners = { ...EVERY_KIND, memberSpaces: [CIRCLE] };

    for (const access of [undefined, webAccess()]) {
      const context = await read([SIGNAL_ROOM, QUEST_ROOM], owners, access);
      // A child space without a mark of its own shows its ecosystem's.
      expect(context.roomSpaces).toEqual({
        [SIGNAL_ROOM]: CIRCLE_NAME,
        [QUEST_ROOM]: CIRCLE_NAME,
      });
    }
    expect(chain.readSpaceVisibilityBatch).not.toHaveBeenCalled();
    expect(matrix.openPersonMatrix).not.toHaveBeenCalled();
  });

  it('names a public space for someone who is not a member, without asking Matrix', async () => {
    levels({ 11: PUBLIC, 12: PRIVATE });

    const context = await read(EVERY_ROOM, EVERY_KIND, webAccess());

    expect(context.roomSpaces).toEqual({
      [PROPOSAL_ROOM]: ENERGY_NAME,
      [SPACE_ROOM]: ENERGY_NAME,
    });
    // The circle stays private: its rooms are not named, and say nothing.
    expect(context.roomSpaces[SIGNAL_ROOM]).toBeUndefined();
    expect(context.roomSpaces[QUEST_ROOM]).toBeUndefined();
  });

  it.each([
    ['an archived signal', SIGNAL_ROOM],
    ['a proposal', PROPOSAL_ROOM],
    ['a quest', QUEST_ROOM],
    ["the space's own room", SPACE_ROOM],
  ])(
    'tells a non-member who is not in the room nothing about %s',
    async (_kind, room) => {
      // A former member: knows the room id, is in no space and in no room.
      const context = await read([room], EVERY_KIND, webAccess());

      expect(context.roomSpaces).toEqual({});
      expect(JSON.stringify(context.roomSpaces)).not.toMatch(/energy/i);
      // Both proofs were tried, and neither held.
      expect(chain.readSpaceVisibilityBatch).toHaveBeenCalledTimes(1);
      expect(matrix.joinedRooms).toHaveBeenCalledTimes(1);
    },
  );

  it('names nothing beyond member spaces when no proof is brought', async () => {
    levels({ 11: PUBLIC, 12: PUBLIC });
    sessionIn(EVERY_ROOM);

    const context = await read(EVERY_ROOM, EVERY_KIND);

    expect(context.roomSpaces).toEqual({});
    expect(chain.readSpaceVisibilityBatch).not.toHaveBeenCalled();
    expect(matrix.openPersonMatrix).not.toHaveBeenCalled();
  });

  it('still names the space for someone in the room when the chain cannot be read', async () => {
    chain.readContract.mockRejectedValue(new Error('member spaces timed out'));
    chain.readSpaceVisibilityBatch.mockResolvedValue(new Map());
    sessionIn([SIGNAL_ROOM, PROPOSAL_ROOM]);

    const context = await read(EVERY_ROOM, EVERY_KIND, webAccess());

    expect(context.roomSpaces).toEqual({
      [SIGNAL_ROOM]: CIRCLE_NAME,
      [PROPOSAL_ROOM]: ENERGY_NAME,
    });
    // Naming the space adds no row to Messages.
    expect(context.signals).toEqual([]);
    expect(context.proposals).toEqual([]);
    expect(context.spaces).toEqual([]);
    expect(matrix.openPersonMatrix).toHaveBeenCalledWith(ctx, {
      personId: 7,
      environment: 'preview',
    });
  });

  it('leaves a private space out when a check fails, and still answers', async () => {
    chain.readSpaceVisibilityBatch.mockRejectedValue(new Error('rpc down'));
    matrix.joinedRooms.mockRejectedValue(new Error('matrix down'));

    const context = await read(EVERY_ROOM, EVERY_KIND, webAccess());

    expect(context.roomSpaces).toEqual({});
    // The mark is what Messages always had; only the name is withheld.
    expect(context.roomLogos[SIGNAL_ROOM]).toBe(ENERGY_NAME.logoUrl);
  });

  it('leaves it out when the caller has no chat session of their own', async () => {
    matrix.openPersonMatrix.mockResolvedValue({
      matrixUserIds: [],
      session: { kind: 'not_linked', why: 'no_account' },
    });

    const context = await read(EVERY_ROOM, EVERY_KIND, webAccess());

    expect(context.roomSpaces).toEqual({});
    expect(matrix.joinedRooms).not.toHaveBeenCalled();
  });

  it('opens the session under the next environment when the first has no link', async () => {
    matrix.joinedRooms.mockResolvedValue([SIGNAL_ROOM]);
    matrix.openPersonMatrix
      .mockResolvedValueOnce({
        matrixUserIds: ['@self:example.org'],
        session: { kind: 'not_linked', why: 'wrong_environment' },
      })
      .mockResolvedValueOnce({
        matrixUserIds: ['@self:example.org'],
        session: {
          kind: 'ok',
          matrixUserId: '@self:example.org',
          session: { joinedRooms: matrix.joinedRooms },
        },
      });

    const context = await read(
      [SIGNAL_ROOM],
      EVERY_KIND,
      roomSpaceAccessFor(ctx, { environments: ['preview', 'production'] }),
    );

    expect(context.roomSpaces).toEqual({ [SIGNAL_ROOM]: CIRCLE_NAME });
    expect(matrix.joinedRooms).toHaveBeenCalledTimes(1);
  });

  it('reads the levels in one batch and the joined rooms once, however many rooms', async () => {
    const rooms = Array.from(
      { length: 60 },
      (_, i) => `!room-${i}:example.org`,
    );
    const context = await read(
      rooms,
      {
        signals: rooms.map((roomId, i) => ({ roomId, spaceId: (i % 2) + 1 })),
        spaces: [ECOSYSTEM, CIRCLE],
      },
      webAccess(),
    );

    expect(context.roomSpaces).toEqual({});
    expect(chain.readSpaceVisibilityBatch).toHaveBeenCalledTimes(1);
    expect(
      [...chain.readSpaceVisibilityBatch.mock.calls[0]![0]].sort(),
    ).toEqual([11, 12]);
    expect(matrix.openPersonMatrix).toHaveBeenCalledTimes(1);
    expect(matrix.joinedRooms).toHaveBeenCalledTimes(1);
  });

  it('does not ask Matrix once every space is proven another way', async () => {
    levels({ 11: PUBLIC, 12: PUBLIC });

    const context = await read(EVERY_ROOM, EVERY_KIND, webAccess());

    expect(Object.keys(context.roomSpaces).sort()).toEqual(
      [...EVERY_ROOM].sort(),
    );
    expect(matrix.openPersonMatrix).not.toHaveBeenCalled();
  });

  it('answers only under the room ids that were asked', async () => {
    chain.readContract.mockResolvedValue([12n]);
    // The owner row is stored with another server name: found by local part.
    const stored = '!archived-signal:old.example.org';

    const context = await read([SIGNAL_ROOM, UNKNOWN_ROOM], {
      signals: [{ roomId: stored, spaceId: 2 }],
      spaces: [ECOSYSTEM, CIRCLE],
      memberSpaces: [CIRCLE],
    });

    expect(Object.keys(context.roomSpaces)).toEqual([SIGNAL_ROOM]);
    expect(context.roomSpaces[SIGNAL_ROOM]).toEqual(CIRCLE_NAME);
  });

  it('does not take being in a room with the same local part as being in the owner room', async () => {
    // The caller is in a room of their own making whose id shares its local
    // part with a private space's room.
    const lookalike = '!archived-signal:elsewhere.example';
    sessionIn([lookalike]);

    const context = await read([lookalike], EVERY_KIND, webAccess());

    expect(context.roomSpaces).toEqual({});
  });

  it('names no space and no mark for a room nothing owns', async () => {
    const context = await read(
      [UNKNOWN_ROOM],
      { spaces: [ECOSYSTEM, CIRCLE] },
      webAccess(),
    );

    expect(context.roomSpaces).toEqual({});
    expect(context.roomLogos).toEqual({});
    expect(chain.readSpaceVisibilityBatch).not.toHaveBeenCalled();
    expect(matrix.openPersonMatrix).not.toHaveBeenCalled();
  });

  it('asks for no room and names none', async () => {
    const context = await read([], EVERY_KIND, webAccess());

    expect(context.roomSpaces).toEqual({});
    expect(context.roomLogos).toEqual({});
  });

  describe('for a connected app, which already read the joined rooms', () => {
    const appCtx = (spaceGrants: number[] | null): ReadCtx => ({
      channelId: CHANNEL,
      actor: {
        kind: 'user',
        person: { id: 7 } as never,
        address: WALLET,
        channelId: CHANNEL,
        via: { clientId: 'app', scopes: [], spaceGrants },
      },
    });

    it('uses that list first, and reads no level when it proves every room', async () => {
      const context = await read(
        EVERY_ROOM,
        EVERY_KIND,
        roomSpaceAccessFor(appCtx(null), { joinedRooms: EVERY_ROOM }),
      );

      expect(Object.keys(context.roomSpaces).sort()).toEqual(
        [...EVERY_ROOM].sort(),
      );
      expect(chain.readSpaceVisibilityBatch).not.toHaveBeenCalled();
      expect(matrix.openPersonMatrix).not.toHaveBeenCalled();
    });

    it('names a space the app was not given only when it is public', async () => {
      chain.readContract.mockResolvedValue([11n, 12n]);
      levels({ 11: PUBLIC, 12: PRIVATE });

      // The person is a member of both and in every room; the app was given
      // neither space.
      const context = await read(
        EVERY_ROOM,
        { ...EVERY_KIND, memberSpaces: [ECOSYSTEM, CIRCLE] },
        roomSpaceAccessFor(appCtx([]), { joinedRooms: EVERY_ROOM }),
      );

      expect(context.roomSpaces).toEqual({
        [PROPOSAL_ROOM]: ENERGY_NAME,
        [SPACE_ROOM]: ENERGY_NAME,
      });
    });
  });
});
