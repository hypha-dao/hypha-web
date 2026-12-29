import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const listing = vi.fn();
vi.mock('../../data-access/core-contributors', () => ({
  listSpaceCoreContributors: (_r: unknown, ...a: unknown[]) => listing(...a),
}));
const decide = vi.fn();
vi.mock('../../access/policy', () => ({
  decideSpaceAccess: (...a: unknown[]) => decide(...a),
}));

import { listCoreContributors } from '../list-core-contributors';

const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: '0x1',
    via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
    ...over,
  } as never);
const run = (input: Record<string, unknown> = {}, c = caller()) =>
  listCoreContributors({ spaceSlug: 'alpha', ...input } as never, {
    actor: c,
    channelId: 'test-channel',
  });

const role = (over: Record<string, unknown> = {}) => ({
  person: {
    id: 7,
    slug: 'ada',
    name: 'Ada',
    surname: 'Lovelace',
    nickname: null,
  },
  roleTitle: 'Core Engineer',
  status: 'active',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ outcome: 'full' });
  listing.mockResolvedValue({
    spaceSlug: 'alpha',
    contributors: [
      role(),
      role({
        person: {
          id: 3,
          slug: 'bob',
          name: 'Bob',
          surname: 'Stone',
          nickname: null,
        },
        roleTitle: 'Steward',
        status: 'expired',
      }),
      role({
        person: {
          id: 9,
          slug: 'cara',
          name: 'Cara',
          surname: 'Ng',
          nickname: null,
        },
        roleTitle: 'Proposed steward',
        status: 'proposed',
      }),
    ],
  });
});

describe('listCoreContributors', () => {
  it('returns people by handle, never person ids, with isMe', async () => {
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items).toEqual([
      {
        handle: 'ada',
        name: 'Ada Lovelace',
        isMe: true,
        roles: [{ title: 'Core Engineer', status: 'active' }],
      },
      {
        handle: 'bob',
        name: 'Bob Stone',
        isMe: false,
        roles: [{ title: 'Steward', status: 'expired' }],
      },
      {
        handle: 'cara',
        name: 'Cara Ng',
        isMe: false,
        roles: [{ title: 'Proposed steward', status: 'proposed' }],
      },
    ]);
    expect(JSON.stringify(r.data)).not.toMatch(/"id":\s*[0-9]/);
  });

  it('narrows by query on handle or name', async () => {
    const r = await run({ query: 'bob' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((item) => item.handle)).toEqual(['bob']);
  });

  it('status past is expired only; omitted status keeps proposed', async () => {
    const past = await run({ status: 'past' });
    expect(past.ok).toBe(true);
    if (!past.ok) return;
    expect(past.data.items.map((item) => item.handle)).toEqual(['bob']);

    const active = await run({ status: 'active' });
    expect(active.ok).toBe(true);
    if (!active.ok) return;
    expect(active.data.items.map((item) => item.handle)).toEqual(['ada']);
  });

  it('hides a space the caller may not see', async () => {
    decide.mockResolvedValue({
      outcome: 'none',
      failure: { code: 'not_found' },
    });
    expect(await run()).toMatchObject({ ok: false, code: 'not_found' });
    expect(listing).not.toHaveBeenCalled();
  });
});
