import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const listing = vi.fn();
const storeUpdate = vi.fn();
vi.mock('../../data-access/core-contributors', () => ({
  listSpaceCoreContributors: (_r: unknown, ...a: unknown[]) => listing(...a),
  storeCoreContributorUpdate: (...a: unknown[]) => storeUpdate(...a),
}));

import { postCoreContributorUpdate } from '../post-core-contributor-update';
import { appOrigin, mcpClientOrigin } from '../../origin';

const CLIENT = 'https://client.example/meta.json';
const ORIGIN = mcpClientOrigin({ clientId: CLIENT, clientName: 'Example AI' });
const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7, name: 'Ada', surname: 'Lovelace', avatarUrl: 'a.png' },
    address: '0x1',
    via: {
      clientId: CLIENT,
      scopes: ['spaces:read', 'core-contributors:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
    ...over,
  } as never);
const ctx = (c = caller()) => ({
  actor: c,
  channelId: 'test-channel',
  origin: ORIGIN,
});
const take = vi.fn();
const deps = () => ({ rateLimiter: { take } });
const input = {
  spaceSlug: 'alpha',
  text: '  Shipped the payouts table.  ',
  links: [{ label: 'PR', url: 'https://github.com/example/pr/1' }],
};
const run = (i: unknown = input, c: unknown = ctx()) =>
  postCoreContributorUpdate(i as never, c as never, deps());

const role = (over: Record<string, unknown> = {}) => ({
  id: 11,
  spaceId: 5,
  person: { id: 7, slug: 'ada' },
  roleTitle: 'Core Engineer',
  status: 'active',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  listing.mockResolvedValue({
    spaceSlug: 'alpha',
    contributors: [role()],
  });
  storeUpdate.mockResolvedValue({
    ok: true,
    update: { id: 99 },
    duplicate: false,
  });
});

describe('postCoreContributorUpdate', () => {
  it('posts as the person who holds the role, with the edge origin', async () => {
    const c = ctx();
    const r = await run(input, c);
    expect(r).toEqual({
      ok: true,
      data: {
        spaceId: 5,
        personId: 7,
        spaceSlug: 'alpha',
        handle: 'ada',
        duplicate: false,
      },
    });
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ id: 5 }),
      expect.anything(),
      { scope: 'core-contributors:write' },
      expect.anything(),
    );
    expect(storeUpdate).toHaveBeenCalledWith(c, {
      spaceId: 5,
      personId: 7,
      text: 'Shipped the payouts table.',
      links: [{ label: 'PR', url: 'https://github.com/example/pr/1' }],
      actor: { id: 7, name: 'Ada Lovelace', avatarUrl: 'a.png' },
    });
    expect(take).toHaveBeenCalledWith(
      'core-contributors.update:test-channel:7',
    );
  });

  it('nobody else can post on that person, and spends nothing', async () => {
    listing.mockResolvedValue({
      spaceSlug: 'alpha',
      contributors: [role({ person: { id: 3, slug: 'other' } })],
    });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'forbidden',
      field: 'role',
    });
    expect(take).not.toHaveBeenCalled();
    expect(storeUpdate).not.toHaveBeenCalled();
  });

  it('an expired role cannot post', async () => {
    listing.mockResolvedValue({
      spaceSlug: 'alpha',
      contributors: [role({ status: 'expired' })],
    });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'forbidden',
      field: 'role',
    });
    expect(storeUpdate).not.toHaveBeenCalled();
  });

  it('a proposed role cannot post', async () => {
    listing.mockResolvedValue({
      spaceSlug: 'alpha',
      contributors: [role({ status: 'proposed' })],
    });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'forbidden',
      field: 'role',
    });
  });

  it('passes on the write rule refusal before reading roles', async () => {
    for (const code of ['forbidden', 'not_found', 'invalid_identity']) {
      decide.mockResolvedValueOnce({ ok: false, code });
      expect(await run()).toMatchObject({ ok: false, code });
    }
    expect(listing).not.toHaveBeenCalled();
  });

  it.each([
    ['an empty text', { text: '   ' }],
    ['a text over 2000', { text: 'x'.repeat(2001) }],
    [
      'a link that is not a web link',
      { links: [{ label: 'x', url: 'javascript:alert(1)' }] },
    ],
    [
      'a link without a label',
      { links: [{ label: '', url: 'https://a.example' }] },
    ],
    [
      'nine links',
      {
        links: Array.from({ length: 9 }, () => ({
          label: 'x',
          url: 'https://a.example',
        })),
      },
    ],
  ])('refuses invalid input (%s) before any access check', async (_, over) => {
    expect(await run({ ...input, ...over })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    expect(findSpace).not.toHaveBeenCalled();
  });

  it('rate limited per person', async () => {
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 4 });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'rate_limited',
      retryAfterSeconds: 4,
    });
    expect(storeUpdate).not.toHaveBeenCalled();
  });

  it('returns duplicate when the store reused a recent post', async () => {
    storeUpdate.mockResolvedValue({
      ok: true,
      update: { id: 99 },
      duplicate: true,
    });
    expect(await run()).toMatchObject({
      ok: true,
      data: { duplicate: true },
    });
  });

  it('refuses a caller that is not an AI client of the token', async () => {
    expect(
      await run(input, { actor: caller(), origin: appOrigin() }),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(storeUpdate).not.toHaveBeenCalled();
  });
});
