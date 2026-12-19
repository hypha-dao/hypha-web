import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const findPeople = vi.fn();
const findSpaces = vi.fn();
vi.mock('../../data-access/members', () => ({
  findPeopleByAddresses: (_r: unknown, ...a: unknown[]) => findPeople(...a),
  findSpacesByAddresses: (_r: unknown, ...a: unknown[]) => findSpaces(...a),
}));
const roster = vi.fn();
vi.mock('../../access/chain-reads', () => ({
  readSpaceRoster: (...a: unknown[]) => roster(...a),
}));
const decide = vi.fn();
const filterSpaces = vi.fn();
vi.mock('../../access/policy', () => ({
  decideSpaceAccess: (...a: unknown[]) => decide(...a),
  filterSpacesForCaller: (...a: unknown[]) => filterSpaces(...a),
}));

import { listMembers, looksLikeAnId } from '../list-members';

/** Any channel: the data modules are faked, so the id only has to be present. */
const TEST_CHANNEL_ID = 'test-channel';

// Sentinel addresses that cannot occur by chance in output text.
const A = (n: number) => `0x${String(n).padStart(40, 'a')}`;
const ME = 7;

const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: ME, sub: 'did:privy:me' },
    address: A(9),
    via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
    ...over,
  } as never);
const run = (input: Record<string, unknown> = {}, c = caller()) =>
  listMembers(
    {
      spaceSlug: 'alpha',
      paging: { offset: 0, limit: 50 },
      ...input,
    } as never,
    { actor: c, channelId: TEST_CHANNEL_ID },
  );

const person = (
  id: number,
  address: string,
  over: Record<string, unknown> = {},
) => ({
  id,
  address,
  slug: `p${id}`,
  name: `Name${id}`,
  surname: null,
  nickname: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ outcome: 'full' });
  roster.mockResolvedValue({
    members: [A(1), A(2), A(3), A(4)],
    delegates: [A(2), A(5)],
    delegatesComplete: true,
  });
  findPeople.mockResolvedValue([
    person(ME, A(1), { name: 'Zoe', surname: 'Ray' }),
    person(2, A(2), { name: 'Ana', surname: null }),
    person(5, A(5), { name: null, nickname: 'Dele' }),
  ]);
  findSpaces.mockResolvedValue([
    { id: 30, address: A(3), slug: 'beta', title: 'Beta', web3SpaceId: 31 },
  ]);
  filterSpaces.mockImplementation(async (spaces: unknown[]) => ({
    visible: spaces,
    levels: new Map(),
    levelsUnreadable: false,
    publicUnreadable: false,
  }));
});

describe('listMembers', () => {
  it('lists members and delegates with their relation, ordered by name; no address or id', async () => {
    const r = await run();
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.data.items).toEqual([
      {
        kind: 'person',
        name: 'Ana',
        handle: 'p2',
        isMember: true,
        isDelegate: true,
        isMe: false,
      },
      {
        kind: 'space',
        slug: 'beta',
        title: 'Beta',
        isMember: true,
        isDelegate: false,
      },
      {
        kind: 'person',
        name: 'Dele',
        handle: 'p5',
        isMember: false,
        isDelegate: true,
        isMe: false,
      },
      {
        kind: 'person',
        name: 'Zoe Ray',
        handle: 'p7',
        isMember: true,
        isDelegate: false,
        isMe: true,
      },
    ]);
    expect(r.data.counts).toEqual({
      members: 4,
      delegates: 2,
      withoutProfile: 1,
      hiddenSpaces: 0,
    });
    expect(r.data.total).toBe(4);
    expect(JSON.stringify(r.data)).not.toMatch(/0xa{20}|did:privy|"id"/);
    expect(findPeople).toHaveBeenCalledWith({
      addresses: [A(1), A(2), A(3), A(4), A(5)],
    });
  });

  it('a member space the caller may not see is counted, never listed', async () => {
    filterSpaces.mockResolvedValue({
      visible: [],
      levels: new Map(),
      levelsUnreadable: false,
      publicUnreadable: false,
    });
    const r = await run();
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.items.some((i) => i.kind === 'space')).toBe(false);
    expect(r.data.counts.hiddenSpaces).toBe(1);
  });

  it('levels nobody could read are a failed check, never hidden spaces', async () => {
    filterSpaces.mockResolvedValue({
      visible: [],
      levels: new Map(),
      levelsUnreadable: true,
      publicUnreadable: false,
    });
    expect(await run()).toMatchObject({ code: 'access_check_failed' });
  });

  it('an archived member space is counted as not shown, not as a missing profile', async () => {
    findSpaces.mockResolvedValue([
      {
        id: 30,
        address: A(3),
        slug: 'beta',
        title: 'Beta',
        web3SpaceId: 31,
        archived: true,
      },
    ]);
    const r = await run();
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.items.some((i) => i.kind === 'space')).toBe(false);
    expect(r.data.counts).toMatchObject({ hiddenSpaces: 1, withoutProfile: 1 });
    expect(filterSpaces).not.toHaveBeenCalled();
  });

  it('a space title that carries an address is dropped; the slug stays', async () => {
    findSpaces.mockResolvedValue([
      {
        id: 30,
        address: A(3),
        slug: 'beta',
        title: `Treasury ${A(3)}`,
        web3SpaceId: 31,
        archived: false,
      },
    ]);
    const r = await run();
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.items.find((i) => i.kind === 'space')).toMatchObject({
      slug: 'beta',
      title: null,
    });
    expect(JSON.stringify(r.data)).not.toContain(A(3));
  });

  it('a person wins over a space for the same address', async () => {
    findSpaces.mockResolvedValue([
      { id: 31, address: A(2), slug: 'gamma', title: 'Gamma', web3SpaceId: 2 },
    ]);
    const r = await run();
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.items.some((i) => i.kind === 'space')).toBe(false);
    expect(filterSpaces).not.toHaveBeenCalled();
    expect(r.data.counts.withoutProfile).toBe(2);
  });

  it('text that looks like an id is dropped, and the name falls back to the nickname', async () => {
    findPeople.mockResolvedValue([
      person(2, A(2), {
        name: 'ana@example.org',
        nickname: 'Ana',
        slug: 'did:privy:abc',
      }),
      person(3, A(4), { name: A(4), slug: '@x:matrix.example' }),
    ]);
    const r = await run();
    if (!r.ok) throw new Error('expected ok');
    const people = r.data.items.filter((i) => i.kind === 'person');
    expect(people).toEqual([
      expect.objectContaining({ name: 'Ana', handle: null }),
      expect.objectContaining({ name: null, handle: null }),
    ]);
    expect(JSON.stringify(r.data)).not.toMatch(
      /example\.org|did:privy|0xa{20}|@x:/,
    );
  });

  it.each([
    ['ana@example.org', true],
    [`wallet ${A(1)}`, true],
    ['did:privy:abc', true],
    ['@ana:matrix.example', true],
    ['Ana Silva', false],
    ['ana-silva', false],
    ['@ana', false],
  ])('looksLikeAnId(%s) is %s', (text, expected) => {
    expect(looksLikeAnId(text)).toBe(expected);
  });

  it('filters by query and by relation; counts stay for the whole space', async () => {
    const delegates = await run({ only: 'delegates' });
    if (!delegates.ok) throw new Error('expected ok');
    expect(
      delegates.data.items.map((i) => i.kind === 'person' && i.name),
    ).toEqual(['Ana', 'Dele']);
    expect(delegates.data.total).toBe(2);
    expect(delegates.data.counts.members).toBe(4);

    const members = await run({ only: 'members' });
    if (!members.ok) throw new Error('expected ok');
    expect(members.data.total).toBe(3);

    const byQuery = await run({ query: 'BET' });
    if (!byQuery.ok) throw new Error('expected ok');
    expect(byQuery.data.items).toEqual([
      expect.objectContaining({ kind: 'space', slug: 'beta' }),
    ]);
    const byHandle = await run({ query: 'p5' });
    if (!byHandle.ok) throw new Error('expected ok');
    expect(byHandle.data.items).toEqual([
      expect.objectContaining({ name: 'Dele' }),
    ]);
  });

  it('pages the sorted list; the page size is capped', async () => {
    const page = await run({ paging: { offset: 1, limit: 2 } });
    if (!page.ok) throw new Error('expected ok');
    expect(
      page.data.items.map((i) => (i.kind === 'person' ? i.name : i.title)),
    ).toEqual(['Beta', 'Dele']);
    expect(page.data.total).toBe(4);
    const capped = await run({ paging: { offset: 0, limit: 1000 } });
    if (!capped.ok) throw new Error('expected ok');
    expect(capped.data.items).toHaveLength(4);
  });

  it('says when the delegate list was cut', async () => {
    roster.mockResolvedValue({
      members: [A(1)],
      delegates: [],
      delegatesComplete: false,
    });
    const r = await run();
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.delegatesComplete).toBe(false);
  });

  it('a space the caller may not see is not found, and nothing is read', async () => {
    decide.mockResolvedValue({
      outcome: 'none',
      failure: { ok: false, code: 'forbidden' },
    });
    expect(await run()).toMatchObject({ code: 'not_found' });
    findSpace.mockResolvedValueOnce(null);
    expect(await run()).toMatchObject({ code: 'not_found' });
    expect(roster).not.toHaveBeenCalled();
    expect(findPeople).not.toHaveBeenCalled();
  });

  it('a failed access check stays a failed check', async () => {
    decide.mockResolvedValue({
      outcome: 'none',
      failure: { ok: false, code: 'access_check_failed' },
    });
    expect(await run()).toMatchObject({ code: 'access_check_failed' });
    expect(roster).not.toHaveBeenCalled();
  });

  it('a space with no on-chain id is not found', async () => {
    findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: null });
    expect(await run()).toMatchObject({ code: 'not_found' });
    expect(roster).not.toHaveBeenCalled();
  });

  it('an unread chain is a failure, never an empty list', async () => {
    roster.mockRejectedValue(new Error('rpc down'));
    expect(await run()).toMatchObject({ code: 'chain_read_failed' });
    expect(findPeople).not.toHaveBeenCalled();
  });

  it('a failed database read is a failure', async () => {
    findPeople.mockRejectedValue(new Error('db down'));
    expect(await run()).toMatchObject({ code: 'access_check_failed' });
  });

  it('a guest is refused', async () => {
    expect(await run({}, { kind: 'guest' } as never)).toMatchObject({
      code: 'unauthenticated',
    });
    expect(findSpace).not.toHaveBeenCalled();
  });

  it('applies the person’s choice through the access policy, serving public data', async () => {
    await run();
    expect(decide).toHaveBeenCalledWith(
      { id: 5, slug: 'alpha', web3SpaceId: 50 },
      expect.objectContaining({ actor: expect.anything() }),
      { publicData: 'open' },
    );
    expect(filterSpaces).toHaveBeenCalledWith(
      [expect.objectContaining({ id: 30 })],
      expect.objectContaining({ actor: expect.anything() }),
      { publicData: true },
    );
  });
});
