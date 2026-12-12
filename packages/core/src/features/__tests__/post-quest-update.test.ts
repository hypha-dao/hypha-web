import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
// The data-access boundary is faked: no database, no query module.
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
vi.mock('../../data-access/quests', () => ({
  readQuestsListing: (_r: unknown, ...a: unknown[]) => listing(...a),
  storeQuestUpdate: (...a: unknown[]) => storeUpdate(...a),
}));

import { postQuestUpdate } from '../post-quest-update';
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
      scopes: ['spaces:read', 'quests:write'],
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
  questSlug: 'clean-water',
  text: '  Two pumps fixed.  ',
  milestone: 2,
  links: [{ label: 'Photos', url: 'https://photos.example/1' }],
};
const run = (i: unknown = input, c: unknown = ctx()) =>
  postQuestUpdate(i as never, c as never, deps());

const quest = (over: Record<string, unknown> = {}) => ({
  id: 77,
  slug: 'clean-water',
  status: 'active',
  leadPersonId: 3,
  members: [{ personId: 7 }, { personId: null }],
  milestones: [{ order: 1 }, { order: 2 }],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  listing.mockResolvedValue({ items: [quest()], total: 1 });
  storeUpdate.mockResolvedValue({ ok: true, quest: {} });
});

describe('postQuestUpdate', () => {
  it('posts through the app function as the person, with the edge origin', async () => {
    const c = ctx();
    const r = await run(input, c);
    expect(r).toEqual({
      ok: true,
      data: {
        spaceId: 5,
        questId: 77,
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        milestone: 2,
      },
    });
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ id: 5 }),
      expect.anything(),
      { scope: 'quests:write' },
      expect.anything(),
    );
    expect(listing).toHaveBeenCalledWith(
      expect.objectContaining({ spaceId: 5, slug: 'clean-water' }),
    );
    expect(storeUpdate).toHaveBeenCalledWith(c, {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      input: {
        text: 'Two pumps fixed.',
        milestoneOrder: 2,
        milestoneLabel: null,
        links: [{ label: 'Photos', url: 'https://photos.example/1' }],
      },
      actor: { id: 7, name: 'Ada Lovelace', avatarUrl: 'a.png' },
    });
    expect(take).toHaveBeenCalledWith('quests.update:test-channel:7');
  });

  it('the quest lead may post too; a nickname stands in for a missing name', async () => {
    listing.mockResolvedValue({
      items: [quest({ leadPersonId: 7, members: [] })],
    });
    const r = await run(
      { ...input, milestone: undefined, links: undefined },
      ctx(caller({ person: { id: 7, nickname: 'ada' } })),
    );
    expect(r).toMatchObject({ ok: true, data: { milestone: null } });
    expect(storeUpdate.mock.calls[0]![1]).toMatchObject({
      input: { milestoneOrder: null, links: [] },
      actor: { id: 7, name: 'ada', avatarUrl: null },
    });
  });

  it('only the quest lead and members: anyone else is refused, and spends nothing', async () => {
    listing.mockResolvedValue({
      items: [quest({ leadPersonId: 3, members: [{ personId: 8 }] })],
    });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'forbidden',
      field: 'quest',
    });
    expect(take).not.toHaveBeenCalled();
    expect(storeUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ['archived', 'archived'],
    ['proposed', 'not_active'],
    ['completed', 'not_active'],
  ])('a %s quest takes no update (%s)', async (status, code) => {
    listing.mockResolvedValue({ items: [quest({ status })] });
    expect(await run()).toMatchObject({ ok: false, code });
    expect(storeUpdate).not.toHaveBeenCalled();
  });

  it('a paused quest takes updates', async () => {
    listing.mockResolvedValue({ items: [quest({ status: 'paused' })] });
    expect(await run()).toMatchObject({ ok: true });
  });

  it('a milestone must be one of the quest', async () => {
    expect(await run({ ...input, milestone: 9 })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'milestone',
    });
    expect(storeUpdate).not.toHaveBeenCalled();
  });

  it('not found for an unknown quest, or one of another space', async () => {
    listing.mockResolvedValueOnce({ items: [] });
    expect(await run()).toMatchObject({ ok: false, code: 'not_found' });
    listing.mockResolvedValueOnce({ items: [quest({ slug: 'other' })] });
    expect(await run()).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('passes on the write rule refusal before reading the quest', async () => {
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

  it.each([
    ['archived', 'archived'],
    ['not_active', 'not_active'],
    ['forbidden', 'forbidden'],
    ['not_found', 'not_found'],
  ])(
    'maps a change between the check and the post (%s)',
    async (error, code) => {
      storeUpdate.mockResolvedValue({ ok: false, error });
      expect(await run()).toMatchObject({ ok: false, code });
    },
  );

  it('refuses a caller that is not an AI client of the token', async () => {
    expect(
      await run(input, { actor: caller(), origin: appOrigin() }),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(storeUpdate).not.toHaveBeenCalled();
  });
});
