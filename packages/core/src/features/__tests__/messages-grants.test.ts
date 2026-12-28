import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const decide = vi.fn();
vi.mock('../../access/policy', () => ({
  decideSpaceAccess: (...a: unknown[]) => decide(...a),
}));

import { failure } from '../../access/failure';
import type { MessageInboxContext } from '../../data-access/message-inbox';
import type { ReadCtx } from '../../data-access/types';
import {
  EMPTY_INBOX,
  type ChatPlace,
  type MessagesInboxKind,
} from '../messages/inbox';
import { filterChatsBySpaceGrants } from '../messages/grants';
import type { RawChat } from '../messages/inspect';

const FULL = { outcome: 'full' as const };
const DENY = {
  outcome: 'none' as const,
  failure: failure('not_found', 'Space not found'),
};

const place = (over: Partial<ChatPlace> = {}): ChatPlace => ({
  context: 'spaces',
  spaceSlug: 'chosen',
  spaceTitle: 'Chosen',
  ecosystemSlug: null,
  ecosystemTitle: null,
  signalSlug: null,
  questSlug: null,
  proposalSlug: null,
  sectionKey: null,
  dealId: null,
  labelTitle: null,
  spaceId: 1,
  web3SpaceId: 101,
  ...over,
});

const chat = (
  kind: MessagesInboxKind,
  roomId: string,
  over: Partial<RawChat> = {},
): RawChat => ({
  roomId,
  kind,
  roomName: roomId,
  archived: false,
  memberIds: [],
  place: place(),
  ...over,
});

const inboxOf = (
  spaces: MessageInboxContext['spaces'] = [],
): MessageInboxContext => ({
  ...EMPTY_INBOX,
  spaces,
});

const space = (
  id: number,
  slug: string,
  web3SpaceId: number,
  rootSlug = slug,
) => ({
  id,
  slug,
  title: slug,
  parentId: null,
  chatRoomId: `!${slug}:hs`,
  logoUrl: null,
  web3SpaceId,
  rootSlug,
  rootTitle: rootSlug,
});

const ctxOf = (spaceGrants: number[] | null | undefined): ReadCtx =>
  ({
    channelId: 'test-channel',
    actor: {
      kind: 'user',
      person: { id: 7 },
      address: '0x1',
      ...(spaceGrants === undefined
        ? {}
        : { via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants } }),
    },
  } as never);

beforeEach(() => {
  vi.clearAllMocks();
  decide.mockImplementation(async (row: { id: number }) =>
    row.id === 1 ? FULL : DENY,
  );
});

describe('filterChatsBySpaceGrants', () => {
  const restricted = ctxOf([1]);

  it('does not filter when there is no choice, or all spaces are chosen', async () => {
    const chats = [
      chat('signal', '!s', {
        place: place({ spaceId: 2, web3SpaceId: 102, spaceSlug: 'secret' }),
      }),
    ];
    expect(
      await filterChatsBySpaceGrants(chats, EMPTY_INBOX, ctxOf(null)),
    ).toEqual({ ok: true, chats });
    expect(
      await filterChatsBySpaceGrants(chats, EMPTY_INBOX, ctxOf(undefined)),
    ).toEqual({ ok: true, chats });
    expect(decide).not.toHaveBeenCalled();
  });

  it('keeps Direct and Network, and every space-bound kind of a chosen space', async () => {
    const kinds: MessagesInboxKind[] = [
      'space',
      'space-public',
      'signal',
      'pipeline',
      'quest',
      'proposal',
      'context',
    ];
    const chats = [
      chat('dm', '!dm', {
        place: place({
          context: 'direct',
          spaceSlug: null,
          spaceId: null,
          web3SpaceId: null,
        }),
      }),
      chat('group', '!g', {
        place: place({
          context: 'direct',
          spaceSlug: null,
          spaceId: null,
          web3SpaceId: null,
        }),
      }),
      chat('network', '!n', {
        place: place({
          context: 'network',
          spaceSlug: null,
          spaceId: null,
          web3SpaceId: null,
        }),
      }),
      ...kinds.map((kind) => chat(kind, `!${kind}`)),
    ];
    const r = await filterChatsBySpaceGrants(chats, EMPTY_INBOX, restricted);
    expect(r).toEqual({ ok: true, chats });
  });

  it('drops an unchosen space-bound chat and an unmapped one, including listed quests', async () => {
    const chats = [
      chat('signal', '!ok'),
      chat('signal', '!secret', {
        place: place({ spaceId: 2, web3SpaceId: 102, spaceSlug: 'secret' }),
      }),
      chat('quest', '!lost', {
        place: place({ spaceId: null, web3SpaceId: null, spaceSlug: 'ghost' }),
      }),
      chat('space', '!unmapped', {
        place: place({ spaceId: null, web3SpaceId: null, spaceSlug: null }),
      }),
    ];
    const r = await filterChatsBySpaceGrants(chats, EMPTY_INBOX, restricted);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.chats.map((c) => c.roomId)).toEqual(['!ok']);
  });

  it('keeps an ecosystem room when any space in that ecosystem is granted', async () => {
    const inbox = inboxOf([
      space(2, 'leaf', 102, 'forest'),
      space(1, 'chosen', 101, 'forest'),
    ]);
    const eco = chat('ecosystem', '!eco', {
      place: place({
        context: 'ecosystem',
        spaceSlug: 'leaf',
        spaceId: 2,
        web3SpaceId: 102,
        ecosystemSlug: 'forest',
      }),
    });
    const r = await filterChatsBySpaceGrants([eco], inbox, restricted);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.chats.map((c) => c.roomId)).toEqual(['!eco']);
  });

  it('drops an ecosystem room with no granted space, or none that can be mapped', async () => {
    const inbox = inboxOf([space(2, 'leaf', 102, 'other')]);
    const eco = chat('ecosystem', '!eco', {
      place: place({
        context: 'ecosystem',
        spaceSlug: 'leaf',
        spaceId: 2,
        web3SpaceId: 102,
        ecosystemSlug: 'other',
      }),
    });
    const none = await filterChatsBySpaceGrants([eco], inbox, restricted);
    expect(none.ok).toBe(true);
    if (!none.ok) return;
    expect(none.chats).toEqual([]);

    const unmapped = await filterChatsBySpaceGrants(
      [
        chat('ecosystem', '!lost', {
          place: place({
            context: 'ecosystem',
            spaceId: null,
            web3SpaceId: null,
            ecosystemSlug: 'ghost',
          }),
        }),
      ],
      inbox,
      restricted,
    );
    expect(unmapped.ok).toBe(true);
    if (!unmapped.ok) return;
    expect(unmapped.chats).toEqual([]);
  });

  it('fails the list when a chosen space cannot be checked', async () => {
    decide.mockResolvedValue({
      outcome: 'none',
      failure: failure(
        'access_check_failed',
        'Space access could not be checked.',
      ),
    });
    const r = await filterChatsBySpaceGrants(
      [chat('signal', '!s')],
      EMPTY_INBOX,
      restricted,
    );
    expect(r).toMatchObject({ ok: false, code: 'access_check_failed' });
  });
});
