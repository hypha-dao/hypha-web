import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../space-quests/server/delete-proposed-quest-for-document', () => ({
  deleteUnacceptedProposedQuestByDocumentId: vi.fn(),
}));

import { documents } from '@hypha-platform/storage-postgres';
import { updateAgreementBySlug } from '../mutations';
import type { DatabaseInstance } from '../../../common/server/types';

function sqlText(
  node: unknown,
  out: string[] = [],
  seen = new WeakSet<object>(),
): string[] {
  if (typeof node === 'string') {
    out.push(node);
    return out;
  }
  if (!node || typeof node !== 'object' || seen.has(node)) return out;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) sqlText(item, out, seen);
    return out;
  }
  for (const value of Object.values(node)) {
    sqlText(value, out, seen);
  }
  return out;
}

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

  it('links the requested room when the stored id is only whitespace', async () => {
    const updates: Array<{ set: Record<string, unknown> }> = [];
    const wheres: unknown[] = [];
    const db = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => [
                    { id: 9, chatRoomId: '   ', slug: 'quest-proposal' },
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
              where(clause: unknown) {
                wheres.push(clause);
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
    expect(updates).toHaveLength(1);
    expect(updates[0]?.set.chatRoomId).toBe('!room-a:hs');
    expect(sqlText(wheres).join('')).toContain('[^[:space:]]');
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

describe('updateAgreementBySlug first web3ProposalId write is atomic', () => {
  const ccCurrent = {
    label: 'Core Contributor',
    web3ProposalId: null as number | null,
  };

  it('writes web3ProposalId only where the stored id is still null', async () => {
    const wheres: unknown[] = [];
    const db = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => [ccCurrent],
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
              where(clause: unknown) {
                wheres.push(clause);
                return {
                  returning: async () => [
                    { slug: 'cc', web3ProposalId: patch.web3ProposalId },
                  ],
                };
              },
            };
          },
        };
      },
    } as unknown as DatabaseInstance;

    const result = await updateAgreementBySlug(
      { slug: 'cc', web3ProposalId: 42 },
      { db },
    );

    expect(result.web3ProposalId).toBe(42);
    expect(sqlText(wheres).join('')).toMatch(/web3_proposal_id/i);
    expect(sqlText(wheres).join('')).toMatch(/is null/i);
  });

  it('throws when a Core Contributor document is already linked to a different id', async () => {
    const patches: Array<Record<string, unknown>> = [];
    const db = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => [
                    { label: 'Core Contributor', web3ProposalId: 7 },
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
            patches.push({ ...patch });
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

    await expect(
      updateAgreementBySlug({ slug: 'cc', web3ProposalId: 99 }, { db }),
    ).rejects.toThrow(
      'This proposal is already linked to a different on-chain id.',
    );
    expect(patches).toEqual([]);
  });

  it('keeps a same-id retry on a Core Contributor document', async () => {
    const patches: Array<Record<string, unknown>> = [];
    const db = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => [
                    {
                      label: 'Core Contributor',
                      slug: 'cc',
                      web3ProposalId: 42,
                    },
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
            patches.push({ ...patch });
            return {
              where() {
                return {
                  returning: async () => [
                    { slug: 'cc', web3ProposalId: patch.web3ProposalId },
                  ],
                };
              },
            };
          },
        };
      },
    } as unknown as DatabaseInstance;

    const result = await updateAgreementBySlug(
      { slug: 'cc', web3ProposalId: 42 },
      { db },
    );

    expect(result.web3ProposalId).toBe(42);
    expect(patches).toEqual([]);
  });

  it('throws when the first write loses the race to a different id', async () => {
    let selects = 0;
    const racing = {
      select() {
        selects += 1;
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () =>
                    selects === 1
                      ? [{ label: 'Core Contributor', web3ProposalId: null }]
                      : [{ slug: 'cc', web3ProposalId: 7 }],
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

    await expect(
      updateAgreementBySlug({ slug: 'cc', web3ProposalId: 99 }, { db: racing }),
    ).rejects.toThrow(
      'This proposal is already linked to a different on-chain id.',
    );
  });

  it('still writes other fields after a lost first-id race to the same id', async () => {
    let updateCount = 0;
    const patches: Array<Record<string, unknown>> = [];
    let selects = 0;
    const db = {
      select() {
        selects += 1;
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () =>
                    selects === 1
                      ? [{ label: 'Core Contributor', web3ProposalId: null }]
                      : [{ slug: 'cc', web3ProposalId: 99, leadImage: null }],
                };
              },
            };
          },
        };
      },
      update() {
        return {
          set(patch: Record<string, unknown>) {
            patches.push({ ...patch });
            updateCount += 1;
            return {
              where() {
                return {
                  returning: async () =>
                    updateCount === 1
                      ? []
                      : [{ slug: 'cc', web3ProposalId: 99, leadImage: 'img' }],
                };
              },
            };
          },
        };
      },
    } as unknown as DatabaseInstance;

    const result = await updateAgreementBySlug(
      { slug: 'cc', web3ProposalId: 99, leadImage: 'img' },
      { db },
    );

    expect(result.leadImage).toBe('img');
    expect(result.web3ProposalId).toBe(99);
    expect(patches).toHaveLength(2);
    expect(patches[1]?.web3ProposalId).toBeUndefined();
    expect(patches[1]?.leadImage).toBe('img');
  });

  it('does not store a non-number web3ProposalId on a Core Contributor document', async () => {
    const patches: Array<Record<string, unknown>> = [];
    const db = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => [
                    {
                      label: 'Core Contributor',
                      slug: 'cc',
                      web3ProposalId: null,
                      title: 'Kept',
                    },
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
            patches.push({ ...patch });
            return {
              where() {
                return {
                  returning: async () => [
                    { slug: 'cc', web3ProposalId: patch.web3ProposalId },
                  ],
                };
              },
            };
          },
        };
      },
    } as unknown as DatabaseInstance;

    const result = await updateAgreementBySlug(
      { slug: 'cc', web3ProposalId: '42' as never },
      { db },
    );

    expect(result.web3ProposalId).toBeNull();
    expect(patches).toEqual([]);
  });

  it('still overwrites web3ProposalId on non-Core Contributor agreements', async () => {
    const patches: Array<Record<string, unknown>> = [];
    const db = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => [{ label: 'Funding', web3ProposalId: 7 }],
                };
              },
            };
          },
        };
      },
      update() {
        return {
          set(patch: Record<string, unknown>) {
            patches.push({ ...patch });
            return {
              where() {
                return {
                  returning: async () => [
                    { slug: 'funding', web3ProposalId: patch.web3ProposalId },
                  ],
                };
              },
            };
          },
        };
      },
    } as unknown as DatabaseInstance;

    const result = await updateAgreementBySlug(
      { slug: 'funding', web3ProposalId: 99 },
      { db },
    );

    expect(result.web3ProposalId).toBe(99);
    expect(patches).toHaveLength(1);
    expect(patches[0]?.web3ProposalId).toBe(99);
  });
});
