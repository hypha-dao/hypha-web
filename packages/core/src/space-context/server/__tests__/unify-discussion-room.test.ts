import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  documents,
  spaceContextSections,
} from '@hypha-platform/storage-postgres';
import { unifyCompassDiscussionRoomsForDocument } from '../link-discussion-room';
import type { DatabaseInstance } from '../../../common/server/types';

const SECTION_ROOM = '!section:matrix.example';
const DOC_ROOM = '!doc:matrix.example';

function dbWith({
  sections,
  document,
  updates,
}: {
  sections: Array<{ id: number; chatRoomId: string | null }>;
  document: { chatRoomId: string | null } | null;
  updates: Array<{ table: unknown; set: Record<string, unknown> }>;
}): DatabaseInstance {
  return {
    select() {
      return {
        from(table: unknown) {
          const rows =
            table === spaceContextSections
              ? sections
              : document
              ? [document]
              : [];
          return {
            where() {
              return {
                limit: async () => rows.slice(0, 1),
                then: (
                  resolve: (value: unknown[]) => unknown,
                  reject?: (error: unknown) => unknown,
                ) => Promise.resolve(rows).then(resolve, reject),
              };
            },
          };
        },
      };
    },
    update(table: unknown) {
      return {
        set(patch: Record<string, unknown>) {
          return {
            where() {
              updates.push({ table, set: patch });
              return {
                returning: async () =>
                  patch.chatRoomId
                    ? [{ chatRoomId: patch.chatRoomId as string }]
                    : [],
              };
            },
          };
        },
      };
    },
  } as unknown as DatabaseInstance;
}

describe('unifyCompassDiscussionRoomsForDocument', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('copies the exclusive section room onto the proposal when the document has none', async () => {
    const updates: Array<{ table: unknown; set: Record<string, unknown> }> = [];
    await unifyCompassDiscussionRoomsForDocument(
      { documentId: 44 },
      {
        db: dbWith({
          sections: [{ id: 42, chatRoomId: SECTION_ROOM }],
          document: { chatRoomId: null },
          updates,
        }),
      },
    );
    expect(updates).toEqual([
      { table: documents, set: { chatRoomId: SECTION_ROOM } },
    ]);
  });

  it('adopts an exclusive leftover document room onto the section', async () => {
    const updates: Array<{ table: unknown; set: Record<string, unknown> }> = [];
    await unifyCompassDiscussionRoomsForDocument(
      { documentId: 44 },
      {
        db: dbWith({
          sections: [{ id: 42, chatRoomId: null }],
          document: { chatRoomId: DOC_ROOM },
          updates,
        }),
      },
    );
    expect(updates).toEqual([
      { table: spaceContextSections, set: { chatRoomId: DOC_ROOM } },
    ]);
  });

  it('does not merge distinct rooms of a multi-section proposal', async () => {
    const updates: Array<{ table: unknown; set: Record<string, unknown> }> = [];
    await unifyCompassDiscussionRoomsForDocument(
      { documentId: 44 },
      {
        db: dbWith({
          sections: [
            { id: 42, chatRoomId: SECTION_ROOM },
            { id: 43, chatRoomId: '!other:matrix.example' },
          ],
          document: { chatRoomId: null },
          updates,
        }),
      },
    );
    expect(updates).toEqual([]);
  });

  it('copies a shared section room onto a multi-section proposal that has none', async () => {
    const updates: Array<{ table: unknown; set: Record<string, unknown> }> = [];
    await unifyCompassDiscussionRoomsForDocument(
      { documentId: 44 },
      {
        db: dbWith({
          sections: [
            { id: 42, chatRoomId: SECTION_ROOM },
            { id: 43, chatRoomId: SECTION_ROOM },
          ],
          document: { chatRoomId: null },
          updates,
        }),
      },
    );
    expect(updates).toEqual([
      { table: documents, set: { chatRoomId: SECTION_ROOM } },
    ]);
  });
});
