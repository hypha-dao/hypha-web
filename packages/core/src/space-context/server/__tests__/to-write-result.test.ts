import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const findSpaceShellBySlug = vi.hoisted(() => vi.fn());
const listSpaceContextSections = vi.hoisted(() => vi.fn());

vi.mock('../../../space/server/queries', () => ({
  findSpaceShellBySlug,
}));
vi.mock('../queries', () => ({
  listSpaceContextSections,
}));

import {
  saveSpaceContextSectionDraft,
  suggestSpaceContextSection,
} from '../mutations';

const RATIFIED_DOCUMENT_ID = 6_120;
const RATIFIED_SLUG = 'agreement-ratified-sentinel';
const RATIFIED_TITLE = 'Ratified mission sentinel';

function sectionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 4,
    spaceId: 95,
    sectionKey: 'mission',
    title: null,
    markdown: 'We exist to serve.',
    status: 'ratified',
    version: 3,
    proposalDocumentId: null,
    ratifiedDocumentId: RATIFIED_DOCUMENT_ID,
    ratifiedAt: new Date('2026-02-01T00:00:00Z'),
    ratifiedMarkdown: 'We exist to serve.',
    pendingChange: null,
    removedAt: null,
    chatRoomId: null,
    updatedByPersonId: 7,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function query(rows: unknown[]) {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: () => chain,
    then: (
      resolve: (value: unknown[]) => unknown,
      reject?: (error: unknown) => unknown,
    ) => Promise.resolve(rows).then(resolve, reject),
  };
  return chain;
}

function dbFor(
  row: Record<string, unknown>,
  extras: { contributorCount: number },
) {
  return {
    select: (fields?: Record<string, unknown>) => {
      if (fields && 'name' in fields) {
        return query([{ name: 'Ada Lovelace' }]);
      }
      if (fields && 'slug' in fields && 'id' in fields) {
        return query([
          {
            id: RATIFIED_DOCUMENT_ID,
            title: RATIFIED_TITLE,
            slug: RATIFIED_SLUG,
            web3ProposalId: 88,
          },
        ]);
      }
      if (fields && 'count' in fields) {
        return query([{ count: extras.contributorCount }]);
      }
      return query([row]);
    },
    update: () => ({
      set: (values: Record<string, unknown>) => {
        if (typeof values.markdown === 'string') {
          row.markdown = values.markdown;
          row.version = Number(row.version) + 1;
        }
        if (values.pendingChange === 'add') {
          row.pendingChange = 'add';
          row.status = String(row.markdown ?? '').trim()
            ? 'draft'
            : 'not_started';
        }
        return {
          where: () => ({
            returning: () => [{ ...row }],
          }),
        };
      },
    }),
    insert: () => ({
      values: (values: Record<string, unknown>) => ({
        returning: () => [
          sectionRow({
            id: 99,
            sectionKey: values.sectionKey,
            title: values.title,
            markdown: values.markdown ?? '',
            status: values.status,
            pendingChange: 'add',
            ratifiedDocumentId: null,
            ratifiedAt: null,
            ratifiedMarkdown: null,
            updatedByPersonId: values.updatedByPersonId ?? null,
          }),
        ],
      }),
    }),
  } as never;
}

describe('toWriteResult metadata extras', () => {
  beforeEach(() => {
    findSpaceShellBySlug.mockReset();
    findSpaceShellBySlug.mockResolvedValue({ id: 95, slug: 'alpha' });
    listSpaceContextSections.mockReset();
    listSpaceContextSections.mockResolvedValue({
      sections: [],
      removedSections: [],
    });
  });

  it('updating a ratified section returns its ratified slug and contributor count', async () => {
    const row = sectionRow();
    const result = await saveSpaceContextSectionDraft(
      {
        spaceSlug: 'alpha',
        sectionKey: 'mission',
        markdown: 'We exist to serve the commons.',
        personId: 7,
      },
      { db: dbFor(row, { contributorCount: 2 }) },
    );

    expect(result).toMatchObject({
      ok: true,
      section: {
        markdown: 'We exist to serve the commons.',
        ratifiedSlug: RATIFIED_SLUG,
        contributorCount: 2,
      },
    });
  });

  it('restoring a section returns its ratified slug and contributor count', async () => {
    const row = sectionRow({
      sectionKey: 'custom-abc123',
      title: 'Shared source',
      removedAt: new Date('2026-03-01T00:00:00Z'),
      pendingChange: null,
    });
    const result = await suggestSpaceContextSection(
      { spaceSlug: 'alpha', restoreSectionKey: 'custom-abc123', personId: 7 },
      { db: dbFor(row, { contributorCount: 2 }) },
    );

    expect(result).toMatchObject({
      ok: true,
      section: {
        pendingChange: 'add',
        ratifiedSlug: RATIFIED_SLUG,
        contributorCount: 2,
      },
    });
  });

  it('a new suggested section returns no ratification and no contributors', async () => {
    const result = await suggestSpaceContextSection(
      { spaceSlug: 'alpha', title: 'Shared source', markdown: 'A draft.' },
      { db: dbFor(sectionRow(), { contributorCount: 0 }) },
    );

    expect(result).toMatchObject({
      ok: true,
      section: {
        pendingChange: 'add',
        ratifiedSlug: null,
        contributorCount: 0,
      },
    });
    if (!result.ok) return;
    expect(result.section.ratifiedSlug).toBeNull();
  });
});
