import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../space-quests/server/delete-proposed-quest-for-document', () => ({
  deleteUnacceptedProposedQuestByDocumentId: vi.fn(),
}));

import { documents } from '@hypha-platform/storage-postgres';
import { updateAgreementBySlug } from '../mutations';
import type { DatabaseInstance } from '../../../common/server/types';

describe('updateAgreementBySlug chatRoomId is link-if-none', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps room B when the document already has one', async () => {
    const updates: Array<{ set: Record<string, unknown> }> = [];
    const db = {
      select() {
        return {
          from(table: unknown) {
            expect(table).toBe(documents);
            return {
              where() {
                return {
                  limit: async () => [
                    { id: 9, chatRoomId: '!room-b:hs', slug: 'quest-proposal' },
                  ],
                };
              },
            };
          },
        };
      },
      update() {
        return {
          set(patch: Record<string, unknown>) {
            updates.push({ set: patch });
            return {
              where() {
                return {
                  returning: async () => [],
                };
              },
            };
          },
        };
      },
    } as unknown as DatabaseInstance;

    const result = await updateAgreementBySlug(
      { slug: 'quest-proposal', chatRoomId: '!room-a:hs' },
      { db },
    );

    expect(result.chatRoomId).toBe('!room-b:hs');
    expect(updates).toHaveLength(0);
  });

  it('links room A when the document has none', async () => {
    const db = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => [
                    { id: 9, chatRoomId: null, slug: 'quest-proposal' },
                  ],
                };
              },
            };
          },
        };
      },
      update() {
        return {
          set(patch: Record<string, unknown>) {
            return {
              where() {
                return {
                  returning: async () => [{ chatRoomId: patch.chatRoomId }],
                };
              },
            };
          },
        };
      },
    } as unknown as DatabaseInstance;

    const result = await updateAgreementBySlug(
      { slug: 'quest-proposal', chatRoomId: '!room-a:hs' },
      { db },
    );
    expect(result.chatRoomId).toBe('!room-a:hs');
  });

  it('returns the stored room when another writer links between read and update', async () => {
    let selectCount = 0;
    const db = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => {
                    selectCount += 1;
                    if (selectCount === 1) {
                      return [
                        { id: 9, chatRoomId: null, slug: 'quest-proposal' },
                      ];
                    }
                    if (selectCount === 2) {
                      return [{ chatRoomId: '!room-a:hs' }];
                    }
                    return [
                      {
                        id: 9,
                        chatRoomId: '!room-a:hs',
                        slug: 'quest-proposal',
                      },
                    ];
                  },
                };
              },
            };
          },
        };
      },
      update() {
        return {
          set() {
            return {
              where() {
                return {
                  returning: async () => [],
                };
              },
            };
          },
        };
      },
    } as unknown as DatabaseInstance;

    const result = await updateAgreementBySlug(
      { slug: 'quest-proposal', chatRoomId: '!room-b:hs' },
      { db },
    );

    expect(result.chatRoomId).toBe('!room-a:hs');
  });

  it('does not UPDATE with an empty SET when only slug is passed', async () => {
    const updates: Array<{ set: Record<string, unknown> }> = [];
    const db = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => [
                    { id: 9, slug: 'member-invite', chatRoomId: null },
                  ],
                };
              },
            };
          },
        };
      },
      update() {
        return {
          set(patch: Record<string, unknown>) {
            updates.push({ set: patch });
            return {
              where() {
                return {
                  returning: async () => [{ slug: 'member-invite' }],
                };
              },
            };
          },
        };
      },
    } as unknown as DatabaseInstance;

    const result = await updateAgreementBySlug(
      { slug: 'member-invite' },
      { db },
    );

    expect(result.slug).toBe('member-invite');
    expect(updates).toHaveLength(0);
  });
});
