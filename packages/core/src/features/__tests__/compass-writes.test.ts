import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const suggest = vi.fn();
const patch = vi.fn();
const discard = vi.fn();
vi.mock('../../data-access/space-context', () => ({
  suggestSpaceContextSection: (_r: unknown, ...a: unknown[]) => suggest(...a),
  updateSpaceContextSection: (_r: unknown, ...a: unknown[]) => patch(...a),
  discardSpaceContextSectionSuggestion: (_r: unknown, ...a: unknown[]) =>
    discard(...a),
}));

import { createCompassSection } from '../create-compass-section';
import { updateCompassSection } from '../update-compass-section';
import { deleteCompassSection } from '../delete-compass-section';
import { compassWriteFailure } from '../compass-write';
import { mcpClientOrigin } from '../../origin';
import type { SpaceContextSectionRecord } from '../../space-context/types';

const TEST_CHANNEL_ID = 'test-channel';
const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: '0x1',
    via: {
      clientId: 'https://client.example/meta.json',
      scopes: ['spaces:read', 'compass:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
    ...over,
  } as never);
const ctx = (c = caller()) => ({
  actor: c,
  channelId: TEST_CHANNEL_ID,
  origin: mcpClientOrigin({
    clientId: 'https://client.example/meta.json',
    clientName: 'Example AI',
  }),
});
const take = vi.fn();
const deps = () => ({ rateLimiter: { take } });

const section = (
  over: Partial<SpaceContextSectionRecord> = {},
): SpaceContextSectionRecord => ({
  id: 11,
  spaceId: 5,
  sectionKey: 'custom-abc123',
  title: 'Shared source',
  isCustom: true,
  markdown: 'A draft.',
  ratifiedMarkdown: null,
  hasDraftChanges: true,
  pendingChange: 'add',
  status: 'draft',
  version: 1,
  proposalDocumentId: null,
  ratifiedDocumentId: null,
  ratifiedAt: null,
  removedAt: null,
  chatRoomId: null,
  updatedByPersonId: 7,
  createdAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z',
  proposalTitle: null,
  proposalSlug: null,
  proposalWeb3Id: null,
  proposalStatus: null,
  ratifiedTitle: null,
  ratifiedSlug: null,
  ratifiedWeb3Id: null,
  contributorCount: 1,
  lastEditorName: 'Ada',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  suggest.mockResolvedValue({ ok: true, section: section() });
  patch.mockResolvedValue({
    ok: true,
    section: section({ pendingChange: 'remove', sectionKey: 'mission' }),
  });
  discard.mockResolvedValue({ ok: true });
});

describe('createCompassSection', () => {
  it('suggests a section as a member with compass:write and spends the create budget', async () => {
    const r = await createCompassSection(
      { spaceSlug: 'alpha', title: '  Shared source  ', markdown: 'A draft.' },
      ctx(),
      deps(),
    );
    expect(r.ok).toBe(true);
    expect(decide).toHaveBeenCalledWith(
      { id: 5, slug: 'alpha', web3SpaceId: 50 },
      expect.objectContaining({ actor: expect.anything() }),
      { scope: 'compass:write' },
      { readMembership: undefined },
    );
    expect(suggest).toHaveBeenCalledWith({
      spaceSlug: 'alpha',
      title: 'Shared source',
      markdown: 'A draft.',
      personId: 7,
    });
    expect(take).toHaveBeenCalledWith('compass.create:test-channel:7');
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      spaceId: 5,
      spaceSlug: 'alpha',
      key: 'custom-abc123',
      title: 'Shared source',
    });
    expect(JSON.stringify(r.data)).not.toMatch(/chatRoomId/);
  });

  it('restores a removed section by key', async () => {
    await createCompassSection(
      { spaceSlug: 'alpha', restoreSectionKey: 'custom-abc123' },
      ctx(),
      deps(),
    );
    expect(suggest).toHaveBeenCalledWith({
      spaceSlug: 'alpha',
      restoreSectionKey: 'custom-abc123',
      personId: 7,
    });
  });

  it('a refusal of the write rule is returned as is, and spends no rate budget', async () => {
    decide.mockResolvedValue({ ok: false, code: 'forbidden', message: 'x' });
    expect(
      await createCompassSection(
        { spaceSlug: 'alpha', title: 'Shared source' },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(take).not.toHaveBeenCalled();
    expect(suggest).not.toHaveBeenCalled();
  });

  it('maps a duplicate title and a section on voting', async () => {
    suggest.mockResolvedValue({ ok: false, error: 'duplicate_title' });
    expect(
      await createCompassSection(
        { spaceSlug: 'alpha', title: 'Mission' },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'invalid_input', field: 'title' });
    suggest.mockResolvedValue({ ok: false, error: 'on_voting' });
    expect(
      await createCompassSection(
        { spaceSlug: 'alpha', restoreSectionKey: 'custom-abc123' },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'conflict', field: 'on_voting' });
  });

  it('an empty title is invalid input before the store', async () => {
    expect(
      await createCompassSection(
        { spaceSlug: 'alpha', title: '   ' },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'invalid_input', field: 'title' });
    expect(suggest).not.toHaveBeenCalled();
  });
});

describe('updateCompassSection', () => {
  it('writes the draft and/or the removal flag, listing only the given fields', async () => {
    const r = await updateCompassSection(
      {
        spaceSlug: 'alpha',
        sectionKey: 'mission',
        markdown: 'New draft.',
        pendingChange: 'remove',
      },
      ctx(),
      deps(),
    );
    expect(patch).toHaveBeenCalledWith({
      spaceSlug: 'alpha',
      sectionKey: 'mission',
      markdown: 'New draft.',
      pendingChange: 'remove',
      personId: 7,
    });
    expect(take).toHaveBeenCalledWith('compass.edit:test-channel:7');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.fields).toEqual(['markdown', 'pendingChange']);
  });

  it('an empty patch is refused before the store', async () => {
    expect(
      await updateCompassSection(
        { spaceSlug: 'alpha', sectionKey: 'mission' },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'invalid_input', field: 'empty' });
    expect(patch).not.toHaveBeenCalled();
  });

  it('an unknown section key is not treated as an empty patch', async () => {
    expect(
      await updateCompassSection(
        {
          spaceSlug: 'alpha',
          sectionKey: 'unknown-key',
          markdown: 'New draft.',
        },
        ctx(),
        deps(),
      ),
    ).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'sectionKey',
      message: 'Unknown section.',
    });
    expect(patch).not.toHaveBeenCalled();
  });

  it('withdraws a removal suggestion with pendingChange null', async () => {
    await updateCompassSection(
      { spaceSlug: 'alpha', sectionKey: 'mission', pendingChange: null },
      ctx(),
      deps(),
    );
    expect(patch).toHaveBeenCalledWith({
      spaceSlug: 'alpha',
      sectionKey: 'mission',
      pendingChange: null,
      personId: 7,
    });
  });

  it('a refused combined patch does not report success', async () => {
    patch.mockResolvedValue({ ok: false, error: 'not_allowed' });
    expect(
      await updateCompassSection(
        {
          spaceSlug: 'alpha',
          sectionKey: 'custom-abc123',
          markdown: 'Changed.',
          pendingChange: 'remove',
        },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'forbidden', field: 'section' });
    expect(patch).toHaveBeenCalledTimes(1);
  });
});

describe('deleteCompassSection', () => {
  it('discards a suggested addition and spends the edit budget', async () => {
    const r = await deleteCompassSection(
      { spaceSlug: 'alpha', sectionKey: 'custom-abc123' },
      ctx(),
      deps(),
    );
    expect(discard).toHaveBeenCalledWith({
      spaceSlug: 'alpha',
      sectionKey: 'custom-abc123',
    });
    expect(take).toHaveBeenCalledWith('compass.edit:test-channel:7');
    expect(r).toEqual({
      ok: true,
      data: {
        spaceId: 5,
        spaceSlug: 'alpha',
        sectionKey: 'custom-abc123',
        deleted: true,
      },
    });
  });

  it('maps not_allowed when the section is official', async () => {
    discard.mockResolvedValue({ ok: false, error: 'not_allowed' });
    expect(
      await deleteCompassSection(
        { spaceSlug: 'alpha', sectionKey: 'mission' },
        ctx(),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'forbidden', field: 'section' });
  });
});

describe('compassWriteFailure', () => {
  it('maps every store refusal to a feature Failure', () => {
    expect(compassWriteFailure('not_found').code).toBe('not_found');
    expect(compassWriteFailure('on_voting')).toMatchObject({
      code: 'conflict',
      field: 'on_voting',
    });
    expect(compassWriteFailure('removed')).toMatchObject({
      code: 'conflict',
      field: 'removed',
    });
    expect(compassWriteFailure('invalid_title')).toMatchObject({
      code: 'invalid_input',
      field: 'title',
    });
    expect(compassWriteFailure('duplicate_title')).toMatchObject({
      code: 'invalid_input',
      field: 'title',
    });
    expect(compassWriteFailure('not_allowed')).toMatchObject({
      code: 'forbidden',
      field: 'section',
    });
  });
});
