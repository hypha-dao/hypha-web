import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Call = { fn: string; spaceId: bigint };

const mocks = vi.hoisted(() => ({
  readContract: vi.fn(),
  publicReadContract: vi.fn(),
  findSelf: vi.fn(),
  findSpaceByWeb3Id: vi.fn(),
  findAllOrganizationSpacesForNodeById: vi.fn(),
}));

vi.mock('@hypha-platform/core/client', () => ({
  publicClient: { readContract: mocks.publicReadContract },
  getSpaceVisibility: (args: { spaceId: bigint }) => ({
    fn: 'visibility',
    ...args,
  }),
  isMember: (args: { spaceId: bigint }) => ({ fn: 'isMember', ...args }),
  getSpaceDetails: (args: { spaceId: bigint }) => ({ fn: 'details', ...args }),
  getDelegatesForSpace: (args: { spaceId: bigint }) => ({
    fn: 'delegates',
    ...args,
  }),
  getDelegators: (args: { spaceId: bigint }) => ({ fn: 'delegators', ...args }),
}));
vi.mock('@hypha-platform/core/server', () => ({
  findSelf: mocks.findSelf,
  getDb: () => ({ name: 'access-test-db' }),
  web3Client: { readContract: mocks.readContract },
  findSpaceByWeb3Id: mocks.findSpaceByWeb3Id,
  findAllOrganizationSpacesForNodeById:
    mocks.findAllOrganizationSpacesForNodeById,
}));

import {
  TransparencyLevel,
  VISIBILITY_CACHE_MAX_ENTRIES,
  checkSpaceAccess,
  resetSpaceVisibilityCacheForTests,
  spaceVisibilityCacheSizeForTests,
} from '../check-space-access';

const MEMBER = '0x00000000000000000000000000000000000a11ce';
const T0 = new Date('2026-01-01T00:00:00Z');

/** What the chain says: each space's access level, and who is a member. */
let chain: {
  access: Record<string, TransparencyLevel>;
  member: boolean;
};

const anonymous = () => new NextRequest('http://localhost/api/v1/spaces/x');
const signedIn = () =>
  new NextRequest('http://localhost/api/v1/spaces/x', {
    headers: { Authorization: 'Bearer token-sentinel' },
  });

const reads = (fn: string, spaceId?: bigint) =>
  (mocks.readContract.mock.calls as [Call][]).filter(
    ([call]) =>
      call.fn === fn && (spaceId === undefined || call.spaceId === spaceId),
  ).length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  vi.resetAllMocks();
  resetSpaceVisibilityCacheForTests();
  chain = { access: {}, member: false };
  mocks.readContract.mockImplementation(async (call: Call) => {
    switch (call.fn) {
      case 'visibility':
        return [
          0n,
          BigInt(
            chain.access[call.spaceId.toString()] ?? TransparencyLevel.SPACE,
          ),
        ];
      case 'isMember':
        return chain.member;
      case 'delegates':
        return [];
      default:
        throw new Error(`unexpected read ${call.fn}`);
    }
  });
  mocks.findSelf.mockResolvedValue({ address: MEMBER });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('checkSpaceAccess: PUBLIC space', () => {
  beforeEach(() => {
    chain.access['7'] = TransparencyLevel.PUBLIC;
  });

  it('reads the chain once for requests within 30 seconds', async () => {
    expect(await checkSpaceAccess(anonymous(), 7)).toEqual({ hasAccess: true });
    vi.setSystemTime(T0.getTime() + 29_999);
    expect(await checkSpaceAccess(anonymous(), 7n)).toEqual({
      hasAccess: true,
    });
    expect(await checkSpaceAccess(signedIn(), 7)).toEqual({ hasAccess: true });

    expect(reads('visibility')).toBe(1);
    // A public space asks nothing about the caller.
    expect(mocks.findSelf).not.toHaveBeenCalled();
    expect(reads('isMember')).toBe(0);
  });

  it('reads the chain again once the 30 seconds are over', async () => {
    await checkSpaceAccess(anonymous(), 7);
    vi.setSystemTime(T0.getTime() + 30_000);
    await checkSpaceAccess(anonymous(), 7);
    expect(reads('visibility')).toBe(2);
  });

  it('enforces a space that became restricted as soon as its entry runs out', async () => {
    expect((await checkSpaceAccess(anonymous(), 7)).hasAccess).toBe(true);

    chain.access['7'] = TransparencyLevel.SPACE;
    vi.setSystemTime(T0.getTime() + 30_000);
    const denied = await checkSpaceAccess(anonymous(), 7);
    expect(denied.hasAccess).toBe(false);
    expect(denied.response?.status).toBe(401);
  });

  it('enforces a space that became restricted at once for a caller that asks for a fresh read', async () => {
    expect((await checkSpaceAccess(anonymous(), 7)).hasAccess).toBe(true);

    chain.access['7'] = TransparencyLevel.SPACE;
    const denied = await checkSpaceAccess(anonymous(), 7, {
      freshVisibility: true,
    });
    expect(denied.hasAccess).toBe(false);
    expect(denied.response?.status).toBe(401);
    expect(reads('visibility')).toBe(2);

    // The fresh read replaced the entry: nobody gets the old PUBLIC answer.
    expect((await checkSpaceAccess(anonymous(), 7)).hasAccess).toBe(false);
    expect(reads('visibility')).toBe(2);
  });

  it('keeps the answer of the later read when two reads finish out of order', async () => {
    // The first read starts while the space is PUBLIC and is slow to answer.
    let answerFirst: (value: unknown) => void = () => undefined;
    mocks.readContract.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerFirst = resolve;
        }),
    );
    const first = checkSpaceAccess(anonymous(), 7);

    // The space becomes restricted; a second read starts and answers first.
    chain.access['7'] = TransparencyLevel.SPACE;
    const second = await checkSpaceAccess(anonymous(), 7, {
      freshVisibility: true,
    });
    expect(second.hasAccess).toBe(false);

    answerFirst([0n, BigInt(TransparencyLevel.PUBLIC)]);
    await first;

    // The old PUBLIC answer did not replace the newer restricted one.
    const after = await checkSpaceAccess(anonymous(), 7);
    expect(after.hasAccess).toBe(false);
    expect(after.response?.status).toBe(401);
    expect(reads('visibility')).toBe(2);
  });

  it('does not make another space public', async () => {
    chain.access['8'] = TransparencyLevel.SPACE;
    expect((await checkSpaceAccess(anonymous(), 7)).hasAccess).toBe(true);

    const other = await checkSpaceAccess(anonymous(), 8);
    expect(other.hasAccess).toBe(false);
    expect(other.response?.status).toBe(401);
    expect(reads('visibility', 8n)).toBe(1);
  });
});

describe('checkSpaceAccess: restricted space', () => {
  beforeEach(() => {
    chain.access['9'] = TransparencyLevel.SPACE;
  });

  it('never answers a visitor without a token as if the space were public', async () => {
    for (let i = 0; i < 3; i += 1) {
      const result = await checkSpaceAccess(anonymous(), 9);
      expect(result.hasAccess).toBe(false);
      expect(result.response?.status).toBe(401);
    }
  });

  it('checks identity and membership on every request, cached visibility or not', async () => {
    chain.member = true;
    expect(await checkSpaceAccess(signedIn(), 9)).toEqual({
      hasAccess: true,
      userAddress: MEMBER,
      authToken: 'token-sentinel',
    });
    expect(await checkSpaceAccess(signedIn(), 9)).toMatchObject({
      hasAccess: true,
    });
    expect(mocks.findSelf).toHaveBeenCalledTimes(2);
    expect(reads('isMember', 9n)).toBe(2);
  });

  it('denies a member who left on the very next request', async () => {
    chain.member = true;
    expect((await checkSpaceAccess(signedIn(), 9)).hasAccess).toBe(true);

    chain.member = false;
    const denied = await checkSpaceAccess(signedIn(), 9);
    expect(denied.hasAccess).toBe(false);
    expect(denied.response?.status).toBe(403);
  });

  it('denies a token that names nobody', async () => {
    mocks.findSelf.mockResolvedValue(null);
    const denied = await checkSpaceAccess(signedIn(), 9);
    expect(denied.hasAccess).toBe(false);
    expect(denied.response?.status).toBe(401);
    expect(reads('isMember')).toBe(0);
  });

  it('lets any signed-in person into a NETWORK space, and no anonymous visitor', async () => {
    chain.access['9'] = TransparencyLevel.NETWORK;
    expect((await checkSpaceAccess(signedIn(), 9)).hasAccess).toBe(true);
    expect((await checkSpaceAccess(anonymous(), 9)).hasAccess).toBe(false);
  });

  it('answers 500, not access, when the chain cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.readContract.mockRejectedValue(new Error('rpc down'));
    const result = await checkSpaceAccess(anonymous(), 9);
    expect(result.hasAccess).toBe(false);
    expect(result.response?.status).toBe(500);
    // A failed read is not remembered.
    expect(spaceVisibilityCacheSizeForTests()).toBe(0);
  });
});

describe('checkSpaceAccess: cache size', () => {
  it('never holds more than its limit, dropping the oldest spaces first', async () => {
    const extra = 25;
    for (let id = 1; id <= VISIBILITY_CACHE_MAX_ENTRIES + extra; id += 1) {
      chain.access[String(id)] = TransparencyLevel.PUBLIC;
      await checkSpaceAccess(anonymous(), id);
    }
    expect(spaceVisibilityCacheSizeForTests()).toBe(
      VISIBILITY_CACHE_MAX_ENTRIES,
    );

    const before = reads('visibility');
    // The newest is still remembered, the oldest was dropped and is read again.
    await checkSpaceAccess(anonymous(), VISIBILITY_CACHE_MAX_ENTRIES + extra);
    expect(reads('visibility')).toBe(before);
    await checkSpaceAccess(anonymous(), 1);
    expect(reads('visibility')).toBe(before + 1);
    expect(spaceVisibilityCacheSizeForTests()).toBe(
      VISIBILITY_CACHE_MAX_ENTRIES,
    );
  });

  it('drops entries that ran out before it drops live ones', async () => {
    for (let id = 1; id <= VISIBILITY_CACHE_MAX_ENTRIES; id += 1) {
      chain.access[String(id)] = TransparencyLevel.PUBLIC;
      await checkSpaceAccess(anonymous(), id);
    }
    vi.setSystemTime(T0.getTime() + 30_000);
    chain.access['5000'] = TransparencyLevel.PUBLIC;
    await checkSpaceAccess(anonymous(), 5000);
    expect(spaceVisibilityCacheSizeForTests()).toBe(1);
  });
});
