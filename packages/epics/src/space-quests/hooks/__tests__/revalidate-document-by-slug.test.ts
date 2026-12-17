import { beforeEach, describe, expect, it, vi } from 'vitest';

const mutate = vi.hoisted(() => vi.fn());

vi.mock('swr', () => ({
  default: vi.fn(),
  mutate,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    getAccessToken: async () => null,
    user: null,
    isLoading: false,
  }),
}));

import {
  documentBySlugSwrKey,
  revalidateDocumentBySlug,
} from '../use-space-quests';

describe('revalidateDocumentBySlug', () => {
  beforeEach(() => {
    mutate.mockReset();
    mutate.mockResolvedValue(undefined);
  });

  it('refetches the overlay document key', async () => {
    await revalidateDocumentBySlug('quest-test-proposal');
    expect(mutate).toHaveBeenCalledWith(
      documentBySlugSwrKey('quest-test-proposal'),
    );
  });

  it('writes a known room onto a cached document before refetching', async () => {
    await revalidateDocumentBySlug('quest-test-proposal', '!quest:example.org');
    expect(mutate).toHaveBeenCalledWith(
      documentBySlugSwrKey('quest-test-proposal'),
      expect.any(Function),
      { revalidate: true },
    );
    const updater = mutate.mock.calls[0]?.[1] as (current: {
      chatRoomId: string | null;
      slug: string;
    }) => { chatRoomId: string | null; slug: string };
    expect(updater({ chatRoomId: null, slug: 'quest-test-proposal' })).toEqual({
      chatRoomId: '!quest:example.org',
      slug: 'quest-test-proposal',
    });
  });

  it('keeps a cached document room instead of overwriting it with the quest room', async () => {
    await revalidateDocumentBySlug('quest-test-proposal', '!quest:example.org');
    const updater = mutate.mock.calls[0]?.[1] as (current: {
      chatRoomId: string | null;
      slug: string;
    }) => { chatRoomId: string | null; slug: string };
    expect(
      updater({
        chatRoomId: '!document:example.org',
        slug: 'quest-test-proposal',
      }),
    ).toEqual({
      chatRoomId: '!document:example.org',
      slug: 'quest-test-proposal',
    });
  });
});
