import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Contract tests (K12): for every enriched route the v2 body contains the v1
 * body's fields unchanged. The v1 body is, by construction, the return value of
 * the core function the v1 handler returns as-is, so each test feeds one
 * fixture through the mocked core function and compares both shapes.
 */

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  documents: {
    spaceId: 'spaceId',
    web3ProposalId: 'web3ProposalId',
    slug: 'slug',
  },
}));
vi.mock('../../../space/utils', () => ({
  isSpaceArchived: (s: { flags?: string[]; memberCount?: number }) =>
    s.flags?.includes('archived') === true || s.memberCount === 0,
}));

const findSpaceBySlug = vi.fn();
const findSpaceHostFieldsBySlug = vi.fn();
const getAllSpaces = vi.fn();
// The data-access boundary is faked: no database, no query module.
vi.mock('../../../data-access/spaces', () => ({
  findSpaceBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpaceBySlug(...a),
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpaceHostFieldsBySlug(...a),
  listAllSpaces: (_request: unknown, ...a: unknown[]) => getAllSpaces(...a),
  listSpacesBySlugs: vi.fn(),
  listSpacesByWeb3Ids: vi.fn(),
  findExistingSlugs: vi.fn(),
  listSharedSourceSpaces: vi.fn(),
}));

const findSharingChannels = vi.fn();
vi.mock('../../../access/shared-sources', () => ({
  findSharingChannels: (...a: unknown[]) => findSharingChannels(...a),
}));

vi.mock('../../../coherence/server/web3/get-member-voting-power', () => ({
  getMemberVotingPower: vi.fn(),
}));

const authorizeSpaceRead = vi.fn();
vi.mock('../../../access/space-read-gate', () => ({
  authorizeSpaceRead: (...a: unknown[]) => authorizeSpaceRead(...a),
}));

const viewer = vi.hoisted(() => ({
  filterSpacesForViewer: vi.fn(),
  getSpaceLevels: vi.fn(),
  relationsForSpaces: vi.fn(),
}));
vi.mock('../../../access/viewer-access', () => viewer);

const chain = vi.hoisted(() => ({
  readChainClock: vi.fn(),
  readSpaceGovernanceBatch: vi.fn(),
  readSpaceVisibilityBatch: vi.fn(),
  readProposalOutcomeIds: vi.fn(),
  readProposalCoreBatch: vi.fn(),
  readProposalVoters: vi.fn(),
  readMemberAndDelegate: vi.fn(),
  readIsProposalWithdrawn: vi.fn(),
}));
vi.mock('../../../access/chain-reads', () => chain);

import { buildSpacesListV2 } from '../spaces-list';
const list = (q: Parameters<typeof buildSpacesListV2>[0]) =>
  buildSpacesListV2(q, { kind: 'guest' }, 'test-channel');
import {
  isPublicPersonShape,
  V2_EXPLICIT_OMISSIONS,
  V2_RESPONSE_DENYLIST,
} from '../../public-profile';

/** v1 item minus exactly the named, documented omissions; nothing else. */
function minus<T extends Record<string, unknown>>(
  item: T,
  omitted: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(item).filter(([key]) => !omitted.includes(key)),
  );
}

/** Fails on any denylisted key at any depth (privacy rule, public-profile.ts). */
function findDenied(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => findDenied(v, `${path}[${i}]`));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, v]) => {
      const here = path ? `${path}.${key}` : key;
      const denied =
        (V2_RESPONSE_DENYLIST as readonly string[]).includes(key) ||
        (key === 'sub' && !isPublicPersonShape(value)) ||
        (key === 'address' && /(^|\.)creator$|(^|\.)person$/.test(path));
      return [...(denied ? [here] : []), ...findDenied(v, here)];
    });
  }
  return [];
}

beforeEach(() => {
  vi.clearAllMocks();
  authorizeSpaceRead.mockResolvedValue({ ok: true });
  // contract tests: everything is visible; the filter itself is tested in viewer-access.test.ts
  viewer.filterSpacesForViewer.mockImplementation(
    async (spaces: unknown[]) => ({
      visible: spaces,
      levels: new Map([[7, { discoverability: 0, access: 1 }]]),
    }),
  );
  chain.readChainClock.mockResolvedValue({
    nowSeconds: 1000,
    asOf: '2026-10-15T00:00:00.000Z',
    asOfBlock: 42,
  });
  chain.readSpaceVisibilityBatch.mockResolvedValue(
    new Map([[7, { discoverability: 0, access: 1 }]]),
  );
  chain.readSpaceGovernanceBatch.mockResolvedValue(
    new Map([
      [
        7,
        {
          quorum: 40,
          unity: 70,
          votingPowerSource: 2,
          joinMethod: 0,
          exitMethod: 0,
          memberCount: 5,
        },
      ],
    ]),
  );
});

describe('GET /api/v2/spaces (twin: GET /api/v1/spaces)', () => {
  const v1Body = [
    {
      id: 1,
      slug: 'alpha',
      title: 'Alpha',
      web3SpaceId: 7,
      memberCount: 5,
      memberAddresses: ['0xaaa', '0xbbb'],
      flags: [],
      // The space's own executor address stays; the room and the creator's wallet do not.
      address: '0x000000000000000000000000000000000000a1fa',
      chatRoomId: '!room-sentinel:matrix.example',
      creatorAddress: '0xcreator-sentinel',
      // Settings and a flag of the database row: v1 can carry them, v2 does not.
      isArchived: false,
      signalWorkflow: { key: 'workflow-sentinel' },
      pipelineConfig: { key: 'pipeline-sentinel' },
    },
    {
      id: 2,
      slug: 'beta',
      title: 'Beta',
      web3SpaceId: null,
      flags: ['sandbox'],
    },
  ];

  it('contains every v1 item unchanged, with and without blocks', async () => {
    getAllSpaces.mockResolvedValue(structuredClone(v1Body));

    const plain = await list({});
    if (!plain.ok) throw new Error('unexpected');
    expect(plain.body.pagination).toEqual({ pageSize: 20, nextCursor: null });
    plain.body.data.forEach((item, i) => {
      expect(item).toMatchObject(
        minus(v1Body[i]!, V2_EXPLICIT_OMISSIONS.spacesListItem),
      );
      for (const omitted of V2_EXPLICIT_OMISSIONS.spacesListItem)
        expect(item).not.toHaveProperty(omitted);
    });
    expect(plain.body.data[0]).toHaveProperty('address', v1Body[0]!.address);
    expect(JSON.stringify(plain.body)).not.toContain('sentinel');
    expect(findDenied(plain.body)).toEqual([]);
    expect(plain.body.data[0]).not.toHaveProperty('visibility');

    const enriched = await list({
      include: 'visibility,governance',
    });
    if (!enriched.ok) throw new Error('unexpected');
    enriched.body.data.forEach((item, i) =>
      expect(item).toMatchObject(
        minus(v1Body[i]!, V2_EXPLICIT_OMISSIONS.spacesListItem),
      ),
    );
    expect(findDenied(enriched.body)).toEqual([]);
    expect(enriched.body.data[0]).toMatchObject({
      visibility: { discoverability: 0, access: 1 },
      governance: { quorum: 40, unity: 70, votingPowerSource: 2 },
    });
    expect(enriched.body.data[0]!.governance).not.toHaveProperty('memberCount');
    // no web3 id: unknown, not absent
    expect(enriched.body.data[1]).toMatchObject({
      visibility: null,
      governance: null,
    });
  });

  it('filters before paginating: a page holds only what the viewer may see', async () => {
    getAllSpaces.mockResolvedValue(structuredClone(v1Body));
    viewer.filterSpacesForViewer.mockImplementation(
      async (all: Array<{ slug: string }>) => ({
        visible: all.filter((s) => s.slug === 'alpha'),
        levels: new Map([[7, { discoverability: 0, access: 1 }]]),
      }),
    );
    const r = await list({ pageSize: 1 });
    if (!r.ok) throw new Error('unexpected');
    expect(r.body.data.map((s) => s.slug)).toEqual(['alpha']);
    expect(r.body.pagination.nextCursor).toBeNull();
    // the filter received the caller, not a pre-filtered list
    expect(viewer.filterSpacesForViewer).toHaveBeenCalledWith(
      expect.any(Array),
      { actor: { kind: 'guest' }, channelId: 'test-channel' },
    );
  });

  it('rejects unknown and single-space-only blocks with 400', async () => {
    expect(await list({ include: 'all' })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await list({ include: 'counts' })).toMatchObject({
      ok: false,
      status: 400,
    });
  });

  it('applies omit filters, and a cursor goes on where the page ended', async () => {
    getAllSpaces.mockResolvedValue(structuredClone(v1Body));
    const r = await list({ omitSandbox: true, pageSize: 1 });
    if (!r.ok) throw new Error('unexpected');
    expect(r.body.data.map((s) => s.slug)).toEqual(['alpha']);
    expect(r.body.pagination).toEqual({ pageSize: 1, nextCursor: null });

    const first = await list({ pageSize: 1 });
    if (!first.ok) throw new Error('unexpected');
    const second = await list({
      pageSize: 1,
      cursor: first.body.pagination.nextCursor!,
    });
    if (!second.ok) throw new Error('unexpected');
    expect(second.body.data.map((s) => s.slug)).toEqual(['beta']);
    expect(second.body.pagination.nextCursor).toBeNull();
    // The shares are not even looked at without `channels=all`.
    expect(findSharingChannels).not.toHaveBeenCalled();
  });

  it('shares that cannot be read fail the list, and only their code is logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    findSharingChannels.mockRejectedValue(new Error('select at host.example'));
    expect(await list({ channels: 'all' })).toMatchObject({
      ok: false,
      status: 500,
      code: 'access_check_failed',
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('host.example');
    log.mockRestore();
  });
});

describe('privacy denylist walker', () => {
  it('catches planted sensitive keys, so a regression cannot pass silently', () => {
    expect(
      findDenied({
        data: [
          { email: 'x', creator: { address: '0x1' } },
          { person: { address: '0x2', sub: 's' }, memberAddresses: [] },
        ],
      }).sort(),
    ).toEqual(
      [
        'data[0].email',
        'data[0].creator.address',
        'data[1].person.address',
        'data[1].person.sub',
        'data[1].memberAddresses',
      ].sort(),
    );
  });

  it('allows a `sub` in a complete person only, and never an email or address next to it', () => {
    const person = {
      sub: 's',
      displayName: null,
      name: null,
      surname: null,
      nickname: null,
      slug: null,
      avatarUrl: null,
    };
    expect(findDenied({ data: [{ creator: person }] })).toEqual([]);
    expect(findDenied({ operation: { sub: 's' } })).toEqual(['operation.sub']);
    expect(
      findDenied({ creator: { ...person, email: 'x', address: '0x1' } }),
    ).toEqual(['creator.email', 'creator.address']);
  });

  it("does not flag a space's own scalar address", () => {
    expect(findDenied({ data: [{ slug: 'a', address: '0xspace' }] })).toEqual(
      [],
    );
  });
});
