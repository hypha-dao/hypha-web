import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const gate = vi.fn();
vi.mock('../space-read-gate', () => ({
  authorizeSpaceRead: (...a: unknown[]) => gate(...a),
}));
const viewerFilter = vi.fn();
vi.mock('../viewer-access', () => ({
  filterSpacesForViewer: (...a: unknown[]) => viewerFilter(...a),
}));

import { decideSpaceAccess, hasScope } from '../policy';

/** Any channel: the data modules are faked, so the id only has to be present. */
const TEST_CHANNEL_ID = 'test-channel';

const via = (spaceGrants: number[] | null) => ({
  clientId: 'c',
  scopes: ['spaces:read'],
  spaceGrants,
});
const mcp = (grants: number[] | null = null) =>
  ({ kind: 'user', person: {}, address: '0x1', via: via(grants) } as never);
const space = { id: 5, web3SpaceId: 50 };

beforeEach(() => {
  vi.clearAllMocks();
  gate.mockResolvedValue({ ok: true });
});

describe('AccessPolicy: decideSpaceAccess', () => {
  it('full when grants, on-chain id and the matrix all allow', async () => {
    expect(
      await decideSpaceAccess(space, {
        actor: mcp(),
        channelId: TEST_CHANNEL_ID,
      }),
    ).toEqual({
      outcome: 'full',
    });
  });

  it('none outside the grants, without asking the matrix', async () => {
    expect(
      await decideSpaceAccess(space, {
        actor: mcp([1, 2]),
        channelId: TEST_CHANNEL_ID,
      }),
    ).toMatchObject({
      outcome: 'none',
      failure: { code: 'not_found' },
    });
    expect(gate).not.toHaveBeenCalled();
  });

  it('an unchosen space is decided as for a guest, and only for a feature marked public', async () => {
    const ctx = { actor: mcp([1]), channelId: TEST_CHANNEL_ID };
    expect(await decideSpaceAccess(space, ctx, { publicData: 'open' })).toEqual(
      { outcome: 'full', publicOnly: true },
    );
    expect(gate).toHaveBeenCalledTimes(1);
    expect(gate.mock.calls[0]![1]).toEqual({
      actor: { kind: 'guest' },
      channelId: TEST_CHANNEL_ID,
    });
    // refused: one answer, whatever the level's own refusal says
    gate.mockResolvedValue({ ok: false, code: 'unauthenticated' });
    expect(
      await decideSpaceAccess(space, ctx, { publicData: 'open' }),
    ).toMatchObject({ outcome: 'none', failure: { code: 'not_found' } });
    expect(viewerFilter).not.toHaveBeenCalled();
    // only listed: `minimal`, and only for the feature that asks for it
    viewerFilter.mockResolvedValue({ visible: [space], levels: new Map() });
    expect(
      await decideSpaceAccess(space, ctx, { publicData: 'listed' }),
    ).toEqual({ outcome: 'minimal', publicOnly: true });
    expect(viewerFilter.mock.calls[0]![1].actor).toEqual({ kind: 'guest' });
  });

  it('an empty choice opens nothing that is not public; null means no restriction', async () => {
    expect(
      (
        await decideSpaceAccess(space, {
          actor: mcp([]),
          channelId: TEST_CHANNEL_ID,
        })
      ).outcome,
    ).toBe('none');
    expect(
      (
        await decideSpaceAccess(space, {
          actor: mcp(null),
          channelId: TEST_CHANNEL_ID,
        })
      ).outcome,
    ).toBe('full');
    expect(
      (
        await decideSpaceAccess(space, {
          actor: mcp([5]),
          channelId: TEST_CHANNEL_ID,
        })
      ).outcome,
    ).toBe('full');
  });

  it('a grant-aware caller is refused a space with no on-chain id', async () => {
    const d = await decideSpaceAccess(
      { id: 5, web3SpaceId: null },
      { actor: mcp(), channelId: TEST_CHANNEL_ID },
    );
    expect(d.outcome).toBe('none');
    expect(gate).not.toHaveBeenCalled();
  });

  it('other callers keep the matrix verdict for a space with no on-chain id', async () => {
    const api = { kind: 'user', person: {}, address: '0x1' } as never;
    expect(
      (
        await decideSpaceAccess(
          { id: 5, web3SpaceId: null },
          { actor: api, channelId: TEST_CHANNEL_ID },
        )
      ).outcome,
    ).toBe('full');
  });

  it('none carries the matrix failure (refused, or the check failed closed)', async () => {
    gate.mockResolvedValue({ ok: false, code: 'forbidden' });
    expect(
      await decideSpaceAccess(space, {
        actor: mcp(),
        channelId: TEST_CHANNEL_ID,
      }),
    ).toMatchObject({
      outcome: 'none',
      failure: { code: 'forbidden' },
    });
    gate.mockResolvedValue({ ok: false, code: 'access_check_failed' });
    expect(
      await decideSpaceAccess(space, {
        actor: mcp(),
        channelId: TEST_CHANNEL_ID,
      }),
    ).toMatchObject({
      outcome: 'none',
      failure: { code: 'access_check_failed' },
    });
  });

  it('never returns minimal for a chosen space or an unmarked feature', async () => {
    for (const g of [null, [5], []] as const) {
      const d = await decideSpaceAccess(space, {
        actor: mcp(g as never),
        channelId: TEST_CHANNEL_ID,
      });
      expect(d.outcome).not.toBe('minimal');
    }
  });
});

describe('hasScope', () => {
  it('is true only for a caller through the authorization server whose token has the scope', () => {
    expect(hasScope(mcp(), 'spaces:read')).toBe(true);
    expect(hasScope(mcp(), 'signals:write')).toBe(false);
    const writer = {
      kind: 'user',
      person: {},
      address: '0x1',
      via: { ...via(null), scopes: ['spaces:read', 'signals:write'] },
    } as never;
    expect(hasScope(writer, 'signals:write')).toBe(true);
  });

  it('fails closed for callers without via and for guests', () => {
    const apiBearer = { kind: 'user', person: {}, address: '0x1' } as never;
    expect(hasScope(apiBearer, 'signals:write')).toBe(false);
    expect(hasScope(apiBearer, 'spaces:read')).toBe(false);
    expect(hasScope({ kind: 'guest' }, 'signals:write')).toBe(false);
  });

  it('matches the exact scope, never a prefix or a part', () => {
    const odd = {
      kind: 'user',
      person: {},
      address: '0x1',
      via: { ...via(null), scopes: ['signals:write:extra', 'signals'] },
    } as never;
    expect(hasScope(odd, 'signals:write')).toBe(false);
  });
});
