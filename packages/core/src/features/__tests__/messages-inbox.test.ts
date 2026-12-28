import { describe, expect, it } from 'vitest';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import {
  channelIsRelevant,
  classifyInboxRoom,
  EMPTY_INBOX,
  inboxContextOf,
  matchesInboxContext,
  placeForRoom,
  placeFromAliases,
  type ChatPlace,
} from '../messages/inbox';
import type { MessageInboxContext } from '../../data-access/message-inbox';

const inbox = (
  over: Partial<MessageInboxContext> = {},
): MessageInboxContext => ({
  ...EMPTY_INBOX,
  ...over,
});

describe('classifyInboxRoom', () => {
  it('maps each Messages room type, and skips quest-task', () => {
    expect(
      classifyInboxRoom({
        roomId: '!s',
        roomType: HYPHA_ROOM_TYPES.signal,
        aliases: [],
        inbox: EMPTY_INBOX,
      }),
    ).toMatchObject({ kind: 'signal' });
    expect(
      classifyInboxRoom({
        roomId: '!n',
        roomType: HYPHA_ROOM_TYPES.network,
        aliases: [],
        inbox: EMPTY_INBOX,
      }),
    ).toMatchObject({ kind: 'network' });
    expect(
      classifyInboxRoom({
        roomId: '!t',
        roomType: HYPHA_ROOM_TYPES.questTask,
        aliases: [],
        inbox: EMPTY_INBOX,
      }),
    ).toBeNull();
  });

  it('recognises untyped network, ecosystem and public rooms from aliases', () => {
    expect(placeFromAliases(['#hypha-network:matrix.example'])).toEqual({
      kind: 'network',
      slug: null,
    });
    expect(
      classifyInboxRoom({
        roomId: '!eco',
        roomType: null,
        aliases: ['#hypha-ecosystem-root:matrix.example'],
        inbox: EMPTY_INBOX,
      }),
    ).toMatchObject({ kind: 'ecosystem' });
    expect(
      classifyInboxRoom({
        roomId: '!pub',
        roomType: null,
        aliases: ['#hypha-public-alpha:matrix.example'],
        inbox: EMPTY_INBOX,
      }),
    ).toMatchObject({ kind: 'space-public' });
  });

  it('labels an untyped room from the inbox context', () => {
    const labeled = inbox({
      signals: [
        {
          roomId: '!sig',
          title: 'Need water',
          type: 'need',
          slug: 'need-water',
          spaceSlug: 'alpha',
          spaceTitle: 'Alpha',
          rootSlug: 'root',
          rootTitle: 'Root',
          logoUrl: null,
          notified: true,
        },
      ],
    });
    expect(
      classifyInboxRoom({
        roomId: '!sig',
        roomType: null,
        aliases: [],
        inbox: labeled,
      }),
    ).toMatchObject({
      kind: 'signal',
      place: { signalSlug: 'need-water', spaceSlug: 'alpha' },
    });
  });
});

describe('matchesInboxContext', () => {
  it('maps kinds onto the Messages switcher', () => {
    expect(inboxContextOf('dm')).toBe('direct');
    expect(inboxContextOf('group')).toBe('direct');
    expect(inboxContextOf('signal')).toBe('spaces');
    expect(inboxContextOf('quest')).toBe('spaces');
    expect(inboxContextOf('proposal')).toBe('spaces');
    expect(inboxContextOf('context')).toBe('spaces');
    expect(inboxContextOf('pipeline')).toBe('spaces');
    expect(inboxContextOf('space')).toBe('spaces');
    expect(inboxContextOf('ecosystem')).toBe('ecosystem');
    expect(inboxContextOf('network')).toBe('network');
    expect(matchesInboxContext('signal', 'all')).toBe(true);
    expect(matchesInboxContext('signal', 'spaces')).toBe(true);
    expect(matchesInboxContext('dm', 'spaces')).toBe(false);
    expect(matchesInboxContext('network', 'network')).toBe(true);
  });
});

describe('channelIsRelevant', () => {
  it('keeps Direct and Network, and Spaces only when labeled for this member', () => {
    expect(channelIsRelevant('dm', '!d', EMPTY_INBOX)).toBe(true);
    expect(channelIsRelevant('network', '!n', EMPTY_INBOX)).toBe(true);
    expect(channelIsRelevant('signal', '!s', EMPTY_INBOX)).toBe(false);
    const withSignal = inbox({
      signals: [
        {
          roomId: '!s',
          title: 'Need',
          type: 'need',
          slug: 'need',
          spaceSlug: 'alpha',
          spaceTitle: 'Alpha',
          rootSlug: 'root',
          rootTitle: 'Root',
          logoUrl: null,
          notified: true,
        },
      ],
    });
    expect(channelIsRelevant('signal', '!s', withSignal)).toBe(true);
    const unlabeled = inbox({
      signals: [
        {
          roomId: '!s',
          title: 'Need',
          type: 'need',
          slug: 'need',
          spaceSlug: 'alpha',
          spaceTitle: 'Alpha',
          rootSlug: 'root',
          rootTitle: 'Root',
          logoUrl: null,
          notified: false,
        },
      ],
    });
    // Labeled but not assigned: inspect still has to see team or mention.
    expect(channelIsRelevant('signal', '!s', unlabeled)).toBe(true);
  });
});

describe('ChatPlace', () => {
  it('titles an ecosystem chat with the ecosystem name, not a child space', () => {
    const child = {
      id: 1,
      slug: 'alpha',
      title: 'Alpha',
      parentId: 2,
      chatRoomId: '!child:matrix.example',
      logoUrl: null,
      web3SpaceId: 101,
      rootSlug: 'root',
      rootTitle: 'Root Forest',
    };
    const place = placeForRoom(
      'ecosystem',
      '!eco:matrix.example',
      inbox({ spaces: [child] }),
      ['#hypha-ecosystem-root:matrix.example'],
    );
    expect(place.labelTitle).toBe('Root Forest');
    expect(place.ecosystemTitle).toBe('Root Forest');
    expect(place.ecosystemSlug).toBe('root');

    const byRoom = placeForRoom(
      'ecosystem',
      '!eco:matrix.example',
      inbox({
        spaces: [{ ...child, chatRoomId: '!eco:matrix.example' }],
      }),
      ['#hypha-ecosystem-root:matrix.example'],
    );
    expect(byRoom.labelTitle).toBe('Root Forest');
  });

  it('is the Direct empty place', () => {
    const place: ChatPlace = {
      context: 'direct',
      spaceSlug: null,
      spaceTitle: null,
      ecosystemSlug: null,
      ecosystemTitle: null,
      signalSlug: null,
      questSlug: null,
      proposalSlug: null,
      sectionKey: null,
      dealId: null,
      labelTitle: null,
      spaceId: null,
      web3SpaceId: null,
    };
    expect(place.context).toBe('direct');
  });
});
