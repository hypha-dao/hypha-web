import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const sync = vi.fn();
const getSection = vi.fn();
vi.mock('../../data-access/space-context', () => ({
  syncSpaceContextProposalStatuses: (_r: unknown, ...a: unknown[]) =>
    sync(...a),
  getSpaceContextSection: (_r: unknown, ...a: unknown[]) => getSection(...a),
}));
const decide = vi.fn();
vi.mock('../../access/policy', () => ({
  decideSpaceAccess: (...a: unknown[]) => decide(...a),
}));

import {
  listCompassSections,
  presentCompassSection,
} from '../list-compass-sections';
import { getCompassSection } from '../get-compass-section';
import type { SpaceContextSectionRecord } from '../../space-context/types';

const TEST_CHANNEL_ID = 'test-channel';
const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: '0x1',
    via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
    ...over,
  } as never);
const ctx = { actor: caller(), channelId: TEST_CHANNEL_ID };

const record = (
  over: Partial<SpaceContextSectionRecord> = {},
): SpaceContextSectionRecord => ({
  id: 11,
  spaceId: 5,
  sectionKey: 'mission',
  title: 'Mission',
  isCustom: false,
  markdown: 'Serve the commons.',
  ratifiedMarkdown: null,
  hasDraftChanges: true,
  pendingChange: null,
  status: 'draft',
  version: 1,
  proposalDocumentId: null,
  ratifiedDocumentId: null,
  ratifiedAt: null,
  removedAt: null,
  chatRoomId: null,
  updatedByPersonId: 7,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  proposalTitle: null,
  proposalSlug: null,
  proposalWeb3Id: null,
  proposalStatus: null,
  ratifiedTitle: null,
  ratifiedSlug: null,
  ratifiedWeb3Id: null,
  contributorCount: 2,
  lastEditorName: 'Ada Lovelace',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ outcome: 'full' });
});

describe('presentCompassSection', () => {
  it('omits person ids and room ids; official text is null until ratified', () => {
    const presented = presentCompassSection(record());
    expect(presented).toMatchObject({
      key: 'mission',
      status: 'draft',
      officialMarkdown: null,
      draftMarkdown: 'Serve the commons.',
      proposable: true,
      discussion: 'not_ready',
      lastEditorName: 'Ada Lovelace',
    });
    expect(presented).not.toHaveProperty('id');
    expect(JSON.stringify(presented)).not.toMatch(/chatRoomId|personId|11/);
  });

  it('a ratified section with no draft change exposes the official text', () => {
    const presented = presentCompassSection(
      record({
        status: 'ratified',
        ratifiedMarkdown: 'We exist to serve.',
        markdown: 'We exist to serve.',
        hasDraftChanges: false,
        chatRoomId: '!room:matrix.example',
      }),
    );
    expect(presented.officialMarkdown).toBe('We exist to serve.');
    expect(presented.draftMarkdown).toBeNull();
    expect(presented.discussion).toBe('ready');
    expect(presented.proposable).toBe(false);
  });

  it('a never-ratified custom addition exposes its markdown as the working draft', () => {
    const presented = presentCompassSection(
      record({
        sectionKey: 'custom-abc123',
        title: 'Shared source',
        isCustom: true,
        pendingChange: 'add',
        ratifiedMarkdown: null,
        hasDraftChanges: false,
        markdown: 'A new source.',
      }),
    );
    expect(presented.officialMarkdown).toBeNull();
    expect(presented.draftMarkdown).toBe('A new source.');
  });
});

describe('listCompassSections', () => {
  it('filters to the Compass tab and counts over the whole Compass', async () => {
    const mission = record();
    const vision = record({
      id: 12,
      sectionKey: 'vision',
      title: 'Vision',
      status: 'proposed',
      hasDraftChanges: false,
      markdown: 'A future.',
      proposalSlug: 'compass-vision',
      proposalStatus: 'onVoting',
    });
    sync.mockResolvedValue({
      spaceSlug: 'alpha',
      sections: [mission, vision],
      removedSections: [
        {
          sectionKey: 'custom-abc123',
          title: 'Old',
          removedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    });
    const r = await listCompassSections(
      { spaceSlug: 'alpha', filter: 'drafts' },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((s) => s.key)).toEqual(['mission']);
    expect(r.data.counts).toEqual({
      all: 2,
      proposed: 1,
      accepted: 0,
      rejected: 0,
      drafts: 1,
    });
    expect(r.data.removed).toEqual([
      {
        key: 'custom-abc123',
        title: 'Old',
        removedAt: '2026-11-01T00:00:00.000Z',
      },
    ]);
    expect(JSON.stringify(r.data)).not.toMatch(/chatRoomId|"id":/);
  });

  it('a space the caller cannot see is not found, and spends no listing', async () => {
    decide.mockResolvedValue({
      outcome: 'none',
      failure: { code: 'not_found', message: 'x' },
    });
    expect(
      await listCompassSections({ spaceSlug: 'alpha' }, ctx),
    ).toMatchObject({ ok: false, code: 'not_found' });
    expect(sync).not.toHaveBeenCalled();
  });

  it('an unknown space is not found', async () => {
    findSpace.mockResolvedValue(null);
    expect(
      await listCompassSections({ spaceSlug: 'missing' }, ctx),
    ).toMatchObject({ ok: false, code: 'not_found' });
  });
});

describe('getCompassSection', () => {
  it('returns the working draft in full and whether the section was removed', async () => {
    const section = record({
      ratifiedMarkdown: 'Official.',
      markdown: 'Working draft.',
      hasDraftChanges: true,
      status: 'ratified',
    });
    sync.mockResolvedValue({
      spaceSlug: 'alpha',
      sections: [section],
      removedSections: [],
    });
    getSection.mockResolvedValue({ section, messages: [] });
    const r = await getCompassSection(
      { spaceSlug: 'alpha', sectionKey: 'mission' },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      key: 'mission',
      spaceSlug: 'alpha',
      removed: false,
      markdown: 'Working draft.',
      officialMarkdown: 'Official.',
      draftMarkdown: 'Working draft.',
    });
  });

  it('a removed section is still returned so it can be restored', async () => {
    const section = record({
      sectionKey: 'custom-abc123',
      title: 'Old',
      isCustom: true,
      removedAt: '2026-11-01T00:00:00.000Z',
    });
    sync.mockResolvedValue({
      spaceSlug: 'alpha',
      sections: [],
      removedSections: [
        {
          sectionKey: 'custom-abc123',
          title: 'Old',
          removedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    });
    getSection.mockResolvedValue({ section, messages: [] });
    const r = await getCompassSection(
      { spaceSlug: 'alpha', sectionKey: 'custom-abc123' },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.removed).toBe(true);
  });

  it('a removed section with draft changes is not proposable', async () => {
    const section = record({
      sectionKey: 'custom-abc123',
      title: 'Old',
      isCustom: true,
      status: 'ratified',
      ratifiedMarkdown: 'Official.',
      markdown: 'Working draft.',
      hasDraftChanges: true,
      removedAt: '2026-11-01T00:00:00.000Z',
    });
    sync.mockResolvedValue({
      spaceSlug: 'alpha',
      sections: [],
      removedSections: [
        {
          sectionKey: 'custom-abc123',
          title: 'Old',
          removedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    });
    getSection.mockResolvedValue({ section, messages: [] });
    const r = await getCompassSection(
      { spaceSlug: 'alpha', sectionKey: 'custom-abc123' },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.removed).toBe(true);
    expect(r.data.proposable).toBe(false);
  });

  it('a restored section is not removed even when the overview still lists it as removed', async () => {
    const section = record({
      sectionKey: 'custom-abc123',
      title: 'Old',
      isCustom: true,
      pendingChange: 'add',
      removedAt: null,
    });
    sync.mockResolvedValue({
      spaceSlug: 'alpha',
      sections: [],
      removedSections: [
        {
          sectionKey: 'custom-abc123',
          title: 'Old',
          removedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    });
    getSection.mockResolvedValue({ section, messages: [] });
    const r = await getCompassSection(
      { spaceSlug: 'alpha', sectionKey: 'custom-abc123' },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.removed).toBe(false);
  });

  it('an unknown section key is invalid input', async () => {
    expect(
      await getCompassSection(
        { spaceSlug: 'alpha', sectionKey: 'not-a-section' },
        ctx,
      ),
    ).toMatchObject({ ok: false, code: 'invalid_input', field: 'sectionKey' });
    expect(getSection).not.toHaveBeenCalled();
  });
});
