import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  restoreOrphanProposedSpaceContextSections,
  restoreSpaceContextSectionsAfterWithdrawnProposal,
  revertSpaceContextSectionsByDocumentId,
} from '../mutations';

function sqlParts(
  node: unknown,
  out: string[] = [],
  seen = new Set<unknown>(),
): string[] {
  if (node == null || seen.has(node)) return out;
  if (typeof node === 'string') {
    out.push(node);
    return out;
  }
  if (typeof node !== 'object') return out;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) sqlParts(item, out, seen);
    return out;
  }
  const rec = node as {
    name?: unknown;
    queryChunks?: unknown[];
    value?: unknown;
  };
  if (typeof rec.name === 'string') out.push(rec.name);
  if ('value' in rec && rec.value != null) out.push(String(rec.value));
  if (Array.isArray(rec.queryChunks)) sqlParts(rec.queryChunks, out, seen);
  return out;
}

function updateDb() {
  const updates: Record<string, unknown>[] = [];
  const db = {
    update: () => ({
      set: (values: Record<string, unknown>) => {
        updates.push(values);
        return {
          where: () => ({
            returning: () => [{ id: 4, status: 'draft' }],
          }),
        };
      },
    }),
  } as never;
  return { db, updates };
}

describe('restoreOrphanProposedSpaceContextSections', () => {
  it('restores proposed cards whose proposal row is already gone', async () => {
    const { db, updates } = updateDb();

    const count = await restoreOrphanProposedSpaceContextSections(
      { spaceId: 95 },
      { db },
    );

    expect(count).toBe(1);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ proposalDocumentId: null });
  });
});

describe('null ratified markdown', () => {
  it('restores a withdrawn proposal to draft or not_started when ratified markdown is missing', async () => {
    const { db, updates } = updateDb();

    await restoreSpaceContextSectionsAfterWithdrawnProposal(
      { documentId: 6120 },
      { db },
    );

    const status = sqlParts(updates[0]?.status);
    expect(status).toContain('ratified_markdown');
    expect(status.some((part) => part.includes('not_started'))).toBe(true);
    expect(status.some((part) => part.includes('draft'))).toBe(true);
    expect(status.some((part) => part.includes("'ratified'"))).toBe(true);
  });

  it('restores a rejected proposal to draft or not_started when ratified markdown is missing', async () => {
    const { db, updates } = updateDb();

    await revertSpaceContextSectionsByDocumentId({ documentId: 6120 }, { db });

    const status = sqlParts(updates[0]?.status);
    expect(status).toContain('ratified_markdown');
    expect(status.some((part) => part.includes('not_started'))).toBe(true);
    expect(status.some((part) => part.includes('draft'))).toBe(true);
    expect(status.some((part) => part.includes("'ratified'"))).toBe(true);
    expect(status.some((part) => part.includes("'rejected'"))).toBe(true);
  });
});

describe('withdraw keeps the working draft', () => {
  it('keeps a ratified section draft that differs from the ratified text', async () => {
    const section = {
      markdown: 'A new idea from chat.',
      ratifiedMarkdown: 'We restore land.',
      proposalDocumentId: 6120 as number | null,
    };
    const updates: Record<string, unknown>[] = [];
    const db = {
      update: () => ({
        set: (values: Record<string, unknown>) => {
          updates.push(values);
          if ('markdown' in values && typeof values.markdown === 'string') {
            section.markdown = values.markdown;
          }
          if (values.proposalDocumentId === null) {
            section.proposalDocumentId = null;
          }
          return {
            where: () => ({
              returning: () => [{ id: 4, status: 'ratified' }],
            }),
          };
        },
      }),
    } as never;

    await restoreSpaceContextSectionsAfterWithdrawnProposal(
      { documentId: 6120 },
      { db },
    );

    expect(updates).toHaveLength(1);
    expect(updates[0]).not.toHaveProperty('markdown');
    expect(section.markdown).toBe('A new idea from chat.');
    expect(section.proposalDocumentId).toBeNull();
  });
});

describe('blank markdown after restore', () => {
  it('treats newline-only markdown as blank in the restore and revert SQL', async () => {
    const newlineOnly = '\n';
    expect(newlineOnly.trim()).toBe('');

    const restored = updateDb();
    await restoreSpaceContextSectionsAfterWithdrawnProposal(
      { documentId: 6120 },
      { db: restored.db },
    );
    expect(
      sqlParts(restored.updates[0]?.status).some((part) =>
        part.includes('^\\s*$'),
      ),
    ).toBe(true);

    const reverted = updateDb();
    await revertSpaceContextSectionsByDocumentId(
      { documentId: 6120 },
      { db: reverted.db },
    );
    expect(
      sqlParts(reverted.updates[0]?.status).some((part) =>
        part.includes('^\\s*$'),
      ),
    ).toBe(true);
  });
});
