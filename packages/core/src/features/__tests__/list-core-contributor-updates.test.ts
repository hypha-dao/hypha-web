import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const detail = vi.fn();
const listing = vi.fn();
vi.mock('../../data-access/core-contributors', () => ({
  getSpaceCoreContributorByPersonSlug: (_r: unknown, ...a: unknown[]) =>
    detail(...a),
  listSpaceCoreContributorUpdates: (_r: unknown, ...a: unknown[]) =>
    listing(...a),
}));
const decide = vi.fn();
vi.mock('../../access/policy', () => ({
  decideSpaceAccess: (...a: unknown[]) => decide(...a),
}));

import { listCoreContributorUpdates } from '../list-core-contributor-updates';

const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 1 },
    address: '0x1',
    via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
    ...over,
  } as never);
const run = (over: Record<string, unknown> = {}) =>
  listCoreContributorUpdates(
    {
      spaceSlug: 'alpha',
      handle: 'ada',
      paging: { offset: 0, limit: 20 },
      ...over,
    } as never,
    { actor: caller(), channelId: 'test-channel' },
  );

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ outcome: 'full' });
  detail.mockResolvedValue({
    spaceSlug: 'alpha',
    person: {
      id: 7,
      slug: 'ada',
      name: 'Ada',
      surname: 'Lovelace',
      nickname: null,
    },
    roles: [{ spaceId: 5, person: { id: 7, slug: 'ada' } }],
    updates: [],
  });
  listing.mockResolvedValue({
    items: [
      {
        createdAt: '2026-12-28T10:00:00.000Z',
        text: 'Shipped the payouts table.',
        links: [{ label: 'PR', url: 'https://github.com/example/pr/1' }],
        origin: { kind: 'mcp_client', clientLabel: 'Example AI' },
      },
    ],
    total: 1,
  });
});

describe('listCoreContributorUpdates', () => {
  it('returns the activity of the named person, newest first as stored', async () => {
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.handle).toBe('ada');
    expect(r.data.name).toBe('Ada Lovelace');
    expect(r.data.items).toHaveLength(1);
    expect(r.data.items[0]!.text).toBe('Shipped the payouts table.');
    expect(listing).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceId: 5,
        personId: 7,
        offset: 0,
        limit: 20,
      }),
    );
  });

  it('passes a time window through', async () => {
    const since = new Date('2026-12-21T00:00:00.000Z');
    const until = new Date('2026-12-28T00:00:00.000Z');
    await run({ since, until });
    expect(listing).toHaveBeenCalledWith(
      expect.objectContaining({ since, until }),
    );
  });

  it('not found when the person is not a core contributor there', async () => {
    detail.mockResolvedValue(null);
    expect(await run()).toMatchObject({ ok: false, code: 'not_found' });
    expect(listing).not.toHaveBeenCalled();
  });

  it('hides a space the caller may not see', async () => {
    decide.mockResolvedValue({
      outcome: 'none',
      failure: { code: 'not_found' },
    });
    expect(await run()).toMatchObject({ ok: false, code: 'not_found' });
    expect(detail).not.toHaveBeenCalled();
  });
});
