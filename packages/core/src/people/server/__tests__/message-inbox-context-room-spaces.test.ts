import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { readContract } = vi.hoisted(() => ({
  readContract: vi.fn(),
}));
vi.mock('../../../common/server/web3-rpc/client', () => ({
  web3Client: { readContract },
}));
vi.mock('../../../governance/server/proposal-ids-withdrawn', () => ({
  proposalIdsWithdrawn: async () => new Set<number>(),
}));

import {
  coherences,
  documents,
  spaces,
} from '@hypha-platform/storage-postgres';

import { getMessageInboxContext } from '../message-inbox-context';

const WALLET = '0x00000000000000000000000000000000000000aa';
const ARCHIVED_SIGNAL_ROOM = '!archived-signal:example.org';
const PROPOSAL_ROOM = '!proposal:example.org';
const UNKNOWN_ROOM = '!nobody-owns-this:example.org';

const ECOSYSTEM = {
  id: 1,
  slug: 'energy',
  title: 'Energy',
  parentId: null,
  chatRoomId: null,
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

type Rows = Record<string, unknown>[];

/**
 * A database that answers by table and by the columns asked for. The room
 * lookup asks each table that can own a room for `{ roomId, spaceId }`; every
 * other read here finds nothing, as for a member whose spaces the chain lookup
 * could not list.
 */
function database(owners: { signals?: Rows; proposals?: Rows; spaces?: Rows }) {
  const select = vi.fn((columns: Record<string, unknown>) => {
    const keys = Object.keys(columns).sort().join(',');
    let rows: Rows = [];
    const query = {
      from: (table: unknown) => {
        if (keys === 'roomId,spaceId') {
          if (table === coherences) rows = owners.signals ?? [];
          if (table === documents) rows = owners.proposals ?? [];
        } else if (table === spaces && 'ecosystemLogoUrlLight' in columns) {
          rows = owners.spaces ?? [];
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
  return { select };
}

describe('getMessageInboxContext room spaces', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    readContract.mockRejectedValue(new Error('member spaces timed out'));
  });

  it('names the space of a joined room no label covers, without listing it', async () => {
    const context = await getMessageInboxContext(
      {
        memberId: 7,
        walletAddress: WALLET,
        joinedRoomIds: [ARCHIVED_SIGNAL_ROOM, PROPOSAL_ROOM, UNKNOWN_ROOM],
      },
      {
        db: database({
          signals: [{ roomId: ARCHIVED_SIGNAL_ROOM, spaceId: 2 }],
          proposals: [{ roomId: PROPOSAL_ROOM, spaceId: 1 }],
          spaces: [ECOSYSTEM, CIRCLE],
        }) as never,
      },
    );

    // A child space without a mark of its own shows its ecosystem's.
    expect(context.roomSpaces[ARCHIVED_SIGNAL_ROOM]).toEqual({
      slug: 'energy-circle',
      title: 'Energy circle',
      logoUrl: 'https://img.example/energy.png',
    });
    expect(context.roomSpaces[PROPOSAL_ROOM]).toEqual({
      slug: 'energy',
      title: 'Energy',
      logoUrl: 'https://img.example/energy.png',
    });
    expect(context.roomSpaces[UNKNOWN_ROOM]).toBeUndefined();
    expect(context.roomLogos[ARCHIVED_SIGNAL_ROOM]).toBe(
      'https://img.example/energy.png',
    );

    // Naming the space adds no row to Messages.
    expect(context.signals).toEqual([]);
    expect(context.proposals).toEqual([]);
    expect(context.spaces).toEqual([]);
  });

  it('names a space that has no mark at all', async () => {
    const context = await getMessageInboxContext(
      {
        memberId: 7,
        walletAddress: WALLET,
        joinedRoomIds: [PROPOSAL_ROOM],
      },
      {
        db: database({
          proposals: [{ roomId: PROPOSAL_ROOM, spaceId: 1 }],
          spaces: [{ ...ECOSYSTEM, logoUrl: null }],
        }) as never,
      },
    );

    expect(context.roomSpaces[PROPOSAL_ROOM]).toEqual({
      slug: 'energy',
      title: 'Energy',
      logoUrl: null,
    });
    expect(context.roomLogos[PROPOSAL_ROOM]).toBeUndefined();
  });

  it('asks for no room and names none', async () => {
    const db = database({ spaces: [ECOSYSTEM] });
    const context = await getMessageInboxContext(
      { memberId: 7, walletAddress: WALLET },
      { db: db as never },
    );

    expect(context.roomSpaces).toEqual({});
    expect(context.roomLogos).toEqual({});
  });
});
