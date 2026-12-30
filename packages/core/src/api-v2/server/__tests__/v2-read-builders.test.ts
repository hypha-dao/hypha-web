import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The v2 bodies of #3009 (K163 D2): each is the core feature's output, with the API's own
 * paging and error codes. The data-access boundary, the access policy and the chain are faked.
 */

vi.mock('server-only', () => ({}));

const data = vi.hoisted(() => ({
  findSpaceHostFieldsBySlug: vi.fn(),
  findSpaceWithSubspacesBySlug: vi.fn(),
  findSpaceById: vi.fn(),
  findProposalDocumentsPage: vi.fn(),
  readSignalWorkflowConfig: vi.fn(),
  findAuthorProfiles: vi.fn(),
}));
vi.mock('../../../data-access/people', () => ({
  findAuthorProfiles: (_r: unknown, authors: unknown) =>
    data.findAuthorProfiles(authors),
}));
vi.mock('../../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, i: unknown) =>
    data.findSpaceHostFieldsBySlug(i),
  findSpaceWithSubspacesBySlug: (_r: unknown, i: unknown) =>
    data.findSpaceWithSubspacesBySlug(i),
  findSpaceById: (_r: unknown, i: unknown) => data.findSpaceById(i),
}));
vi.mock('../../../data-access/proposals', () => ({
  findProposalDocumentsPage: (_r: unknown, i: unknown) =>
    data.findProposalDocumentsPage(i),
  findProposalVoteRefBySlug: vi.fn(),
}));
vi.mock('../../../data-access/signals', () => ({
  readSignalWorkflowConfig: (_r: unknown, i: unknown) =>
    data.readSignalWorkflowConfig(i),
}));
vi.mock('../../../access/policy', () => ({
  isSharedRead: () => false,
  decideSpaceAccess: async () => ({ outcome: 'full' }),
  isSpaceChosen: () => true,
  filterSpacesForCaller: async (spaces: unknown[]) => ({
    visible: spaces,
    levels: new Map(),
    levelsUnreadable: false,
    publicUnreadable: false,
  }),
}));
// No space is shared here; `shared-space.db.integration.test.ts` has the shared reads.
vi.mock('../../../access/shared-sources', () => ({
  openSharedSpace: async () => null,
}));
vi.mock('../../../coherence/server/web3/get-member-voting-power', () => ({
  getMemberVotingPower: vi.fn(),
}));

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

import { buildSpaceV2 } from '../spaces';
import { buildDocumentsListV2 } from '../documents';
import { buildMeV2 } from '../me';
import {
  badLimits,
  MAX_FILTER_ITEMS,
  MAX_PAGE,
  MAX_SEARCH_TERM,
} from '../request';
import type { Caller } from '../../../access/caller';

const CHANNEL = 'channel-1';
const ADDRESS = '0x00000000000000000000000000000000987654a1';
const caller = {
  kind: 'user',
  person: {
    id: 987_654_321,
    sub: 'did:test:sub-sentinel',
    slug: 'ada',
    name: 'Ada',
    surname: 'Lovelace',
    nickname: '',
    avatarUrl: 'https://img.example/ada.png',
    email: 'email-sentinel@example.org',
    preferredCurrency: 'EUR',
  },
  address: ADDRESS,
  via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
} as unknown as Caller;

beforeEach(() => {
  vi.clearAllMocks();
  chain.readChainClock.mockResolvedValue({
    nowSeconds: 1000,
    asOf: '2026-12-15T00:00:00.000Z',
    asOfBlock: 42,
  });
});

describe('GET /api/v2/spaces/{slug}: the same space model as the list', () => {
  const stored = {
    id: 1,
    slug: 'alpha',
    title: 'Alpha',
    description: null,
    web3SpaceId: 7,
    parentId: null,
    links: [],
    categories: [],
    flags: [],
    address: '0x000000000000000000000000000000000000a1fa',
    creatorAddress: '0xcreator-sentinel',
    chatRoomId: '!room-sentinel:matrix.example',
    memberAddresses: ['0xmember-sentinel'],
    members: [{ id: 1 }],
    memberPersonIds: [123_456_789],
    documents: [{ id: 1 }],
    subspaces: [],
  };

  beforeEach(() => {
    data.findSpaceHostFieldsBySlug.mockResolvedValue({ id: 1, web3SpaceId: 7 });
    data.findSpaceWithSubspacesBySlug.mockResolvedValue(
      structuredClone(stored),
    );
    data.readSignalWorkflowConfig.mockResolvedValue({ boards: [] });
  });

  it("keeps the space's own address and leaves out people's wallets, member rows, documents and the room", async () => {
    const r = await buildSpaceV2({ slug: 'alpha' }, caller, CHANNEL);
    if (!r.ok) throw new Error('unexpected');
    expect(r.body).toMatchObject({
      slug: 'alpha',
      web3SpaceId: 7,
      address: stored.address,
      subspaces: [],
      parentSlug: null,
    });
    for (const key of [
      'creatorAddress',
      'chatRoomId',
      'memberAddresses',
      'members',
      'memberPersonIds',
      'documents',
    ])
      expect(r.body).not.toHaveProperty(key);
    const text = JSON.stringify(r.body);
    expect(text).not.toContain('sentinel');
    expect(text).not.toContain('123456789');
  });

  it('rejects an unknown include with 400 invalid_include', async () => {
    expect(
      await buildSpaceV2({ slug: 'alpha', include: 'tally' }, caller, CHANNEL),
    ).toMatchObject({ ok: false, status: 400, code: 'invalid_include' });
  });

  it('an unknown space is 404 not_found, with the code', async () => {
    data.findSpaceHostFieldsBySlug.mockResolvedValue(null);
    expect(await buildSpaceV2({ slug: 'nope' }, caller, CHANNEL)).toEqual({
      ok: false,
      status: 404,
      error: 'Not found',
      code: 'not_found',
      message: 'Space not found',
    });
  });
});

describe('GET /api/v2/spaces/{slug}/documents', () => {
  const doc = (slug: string, web3ProposalId: number | null) => ({
    slug,
    title: slug,
    description: '',
    state: 'proposal',
    label: 'Funding',
    web3ProposalId,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    creator: {
      name: 'Ada',
      surname: 'L',
      type: 'person',
      address: '0xcreator-sentinel',
    },
    author: AUTHOR,
  });
  // The channel's own row: the subject only. The names come from the central record.
  const AUTHOR = {
    sub: 'did:test:author',
    slug: null,
    name: null,
    surname: null,
    nickname: null,
    avatarUrl: null,
  };
  const CENTRAL = {
    ...AUTHOR,
    slug: 'grace',
    name: 'Grace',
    surname: 'Hopper',
    email: 'email-sentinel@example.org',
  };
  const creators = async () => {
    const r = await buildDocumentsListV2(
      { spaceSlug: 'alpha' },
      caller,
      CHANNEL,
    );
    if (!r.ok) throw new Error('unexpected');
    return r.body.data.map((item) => item.creator);
  };

  beforeEach(() => {
    data.findSpaceHostFieldsBySlug.mockResolvedValue({ id: 1, web3SpaceId: 7 });
    data.findAuthorProfiles.mockResolvedValue(new Map([[AUTHOR.sub, CENTRAL]]));
    data.findProposalDocumentsPage.mockResolvedValue({
      data: [doc('on-chain', 31), doc('off-chain', null)],
      total: 45,
    });
    chain.readProposalOutcomeIds.mockResolvedValue({
      accepted: new Set([31]),
      rejected: new Set(),
      withdrawn: new Set(),
    });
  });

  it('pages in the {data, pagination} wrapper and carries the on-chain proposal id', async () => {
    const r = await buildDocumentsListV2(
      { spaceSlug: 'alpha', page: 2, pageSize: 20 },
      caller,
      CHANNEL,
    );
    if (!r.ok) throw new Error('unexpected');
    expect(data.findProposalDocumentsPage).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 20, limit: 20, direction: 'desc' }),
    );
    expect(r.body.pagination).toEqual({
      total: 45,
      page: 2,
      pageSize: 20,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true,
    });
    expect(r.body.data).toEqual([
      expect.objectContaining({
        slug: 'on-chain',
        kind: 'proposal',
        web3ProposalId: 31,
        status: 'accepted',
      }),
      expect.objectContaining({
        slug: 'off-chain',
        web3ProposalId: null,
        status: null,
      }),
    ]);
    expect(r.body.data[0]!.creator).not.toHaveProperty('address');
    expect(r.body).toMatchObject({
      asOf: '2026-12-15T00:00:00.000Z',
      asOfBlock: 42,
    });
  });

  it('the author is the whole person from the central record, read once for the page', async () => {
    const all = await creators();
    expect(all).toHaveLength(2);
    for (const creator of all)
      expect(creator).toEqual({
        sub: AUTHOR.sub,
        displayName: 'Grace Hopper',
        name: 'Grace',
        surname: 'Hopper',
        nickname: null,
        slug: 'grace',
        avatarUrl: null,
        type: 'person',
      });
    expect(data.findAuthorProfiles).toHaveBeenCalledOnce();
  });

  it('no central profile: the author is null, never empty strings', async () => {
    data.findAuthorProfiles.mockResolvedValue(new Map());
    expect(await creators()).toEqual([null, null]);
  });

  it('a failed central read: null authors, the list still answers, only codes are logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    data.findAuthorProfiles.mockRejectedValue(
      new Error('params: did:test:author'),
    );
    expect(await creators()).toEqual([null, null]);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain('did:test');
    log.mockRestore();
  });

  it('a Space as author keeps its title and type; no author at all is null', async () => {
    data.findProposalDocumentsPage.mockResolvedValue({
      data: [
        {
          ...doc('by-space', null),
          creator: { name: 'Garden', type: 'space', address: '0x1' },
          author: null,
        },
        { ...doc('by-nobody', null), creator: undefined, author: null },
      ],
      total: 2,
    });
    expect(await creators()).toEqual([
      { name: 'Garden', surname: '', type: 'space' },
      null,
    ]);
  });

  it('defaults to 20 per page and caps the page size at 100', async () => {
    await buildDocumentsListV2({ spaceSlug: 'alpha' }, caller, CHANNEL);
    expect(data.findProposalDocumentsPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: 0, limit: 20 }),
    );
    await buildDocumentsListV2(
      { spaceSlug: 'alpha', pageSize: 500 },
      caller,
      CHANNEL,
    );
    expect(data.findProposalDocumentsPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 100 }),
    );
  });

  it('refuses a bad state, direction or include with 400 before any read', async () => {
    for (const query of [
      { state: 'discussion' },
      { direction: 'up' },
      { include: 'governance' },
    ]) {
      const r = await buildDocumentsListV2(
        { spaceSlug: 'alpha', ...query },
        caller,
        CHANNEL,
      );
      expect(r).toMatchObject({ ok: false, status: 400 });
    }
    expect(data.findSpaceHostFieldsBySlug).not.toHaveBeenCalled();
  });

  it('refuses a page past the limit or an over-long search term with 400 invalid_input, before any read', async () => {
    for (const query of [
      { page: 1e20 },
      { page: MAX_PAGE + 1 },
      { searchTerm: 'x'.repeat(MAX_SEARCH_TERM + 1) },
    ]) {
      const r = await buildDocumentsListV2(
        { spaceSlug: 'alpha', ...query },
        caller,
        CHANNEL,
      );
      expect(r).toMatchObject({
        ok: false,
        status: 400,
        code: 'invalid_input',
      });
    }
    expect(data.findSpaceHostFieldsBySlug).not.toHaveBeenCalled();
    expect(data.findProposalDocumentsPage).not.toHaveBeenCalled();
  });
});

describe('query limits', () => {
  it('a filter list over the maximum is 400 invalid_input; within it, no refusal', () => {
    const many = Array.from({ length: MAX_FILTER_ITEMS + 1 }, (_, i) => i);
    expect(badLimits({ lists: { web3SpaceIds: many } })).toMatchObject({
      status: 400,
      code: 'invalid_input',
    });
    expect(
      badLimits({
        page: MAX_PAGE,
        searchTerm: 'x'.repeat(MAX_SEARCH_TERM),
        lists: { slugs: many.slice(1).map(String) },
      }),
    ).toBeNull();
  });
});

describe('GET /api/v2/people/me', () => {
  it('the subject and the public profile, nothing private', async () => {
    const r = await buildMeV2({}, caller, CHANNEL);
    if (!r.ok) throw new Error('unexpected');
    expect(r.body).toEqual({
      sub: 'did:test:sub-sentinel',
      displayName: 'Ada Lovelace',
      slug: 'ada',
      name: 'Ada',
      surname: 'Lovelace',
      nickname: null,
      avatarUrl: 'https://img.example/ada.png',
    });
    expect(r.body).not.toHaveProperty('address');
    expect(r.body).not.toHaveProperty('email');
    expect(r.body).not.toHaveProperty('id');
    const text = JSON.stringify(r.body);
    expect(text).not.toContain('email-sentinel');
    expect(text).not.toContain('987654321');
  });

  it('adds the wallet address only with include=address', async () => {
    const r = await buildMeV2({ include: 'address' }, caller, CHANNEL);
    if (!r.ok) throw new Error('unexpected');
    expect(r.body.address).toBe(ADDRESS);
  });

  it('rejects an unknown include, and a guest is 401', async () => {
    expect(
      await buildMeV2({ include: 'email' }, caller, CHANNEL),
    ).toMatchObject({ ok: false, status: 400, code: 'invalid_include' });
    expect(await buildMeV2({}, { kind: 'guest' }, CHANNEL)).toMatchObject({
      ok: false,
      status: 401,
      code: 'unauthenticated',
    });
  });
});
