// @vitest-environment jsdom
import * as React from 'react';
import { EventType, type MatrixClient } from 'matrix-js-sdk';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { InboxContext } from '../messages-inbox';

const SELF = '@prod_privy_did_privy_self:example.org';
const ADA = '@prod_privy_did_privy_ada:example.org';
const ROOM_ID = '!room:example.org';
const SIGNAL_ROOM = 'io.hypha.room.signal';
const PIPELINE_ROOM = 'io.hypha.room.pipeline';
const DM_ROOM = 'io.hypha.room.dm';
const NOW = Date.parse('2026-11-15T16:20:00.000Z');
const MINUTE = 60_000;
const REPORT_LIMIT = 25;

const ENERGY = {
  slug: 'energy',
  title: 'Energy',
  logoUrl: 'https://img.example/energy.png',
};

const world = vi.hoisted(() => ({
  client: null as unknown,
  /** What the Messages inbox lookup answered; undefined while it has not. */
  inbox: undefined as unknown,
  /** As a cache that hands out a new object for the same answer would. */
  freshInboxPerRender: false,
  opened: [] as unknown[][],
  /** The lookup as the bridge set it up: its key and its request. */
  lookup: null as null | { key: unknown; fetcher: unknown },
}));

vi.mock('@hypha-platform/core/matrix-context', () => ({
  useMatrix: () => ({ client: world.client }),
}));
vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({ jwt: 'token' }),
}));
vi.mock('swr', () => ({
  default: (key: unknown, fetcher: unknown) => {
    world.lookup = { key, fetcher };
    return {
      data:
        world.inbox && world.freshInboxPerRender
          ? structuredClone(world.inbox)
          : world.inbox,
    };
  },
}));
vi.mock('../../../common/human-chat-panel-context', () => ({
  useHumanChatPanel: () => ({
    openCoherenceChat: (...args: unknown[]) => {
      world.opened.push(args);
    },
  }),
}));
vi.mock('@hypha-platform/core/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@hypha-platform/core/client')>()),
  usePeopleBySubs: () => ({
    peopleBySub: new Map(),
    pendingSubs: new Set<string>(),
    isLoading: false,
  }),
}));

import { HomeMentionsBridge, type HomeMentionsState } from '../home-mentions';

function clientWith(roomType: string | undefined) {
  const content = { msgtype: 'm.text', body: `${SELF} can you look?` };
  const event = {
    getType: () => EventType.RoomMessage,
    getSender: () => ADA,
    getTs: () => NOW - 5 * MINUTE,
    getId: () => '$ask',
    isRedacted: () => false,
    getContent: () => content,
    getWireContent: () => content,
    sender: { userId: ADA, name: ADA },
  };
  const room = {
    roomId: ROOM_ID,
    name: 'Presentations ready',
    getMyMembership: () => 'join',
    getLiveTimeline: () => ({ getEvents: () => [event] }),
    getEventReadUpTo: () => null,
    getAccountData: () => undefined,
    compareEventOrdering: () => null,
    hasUserReadEvent: () => false,
    getMember: () => null,
    getCanonicalAlias: () => null,
    getAltAliases: () => [],
    getType: () => roomType,
  };
  const listeners = new Set<() => void>();
  return {
    emitSync: () => listeners.forEach((listener) => listener()),
    client: {
      getUserId: () => SELF,
      getRooms: () => [room],
      getRoom: (roomId: string) => (roomId === ROOM_ID ? room : null),
      getSyncState: () => 'PREPARED',
      isInitialSyncComplete: () => true,
      on: (_event: string, listener: () => void) => listeners.add(listener),
      removeListener: (_event: string, listener: () => void) =>
        listeners.delete(listener),
    } as unknown as MatrixClient,
  };
}

const LOADING: HomeMentionsState = {
  status: 'loading',
  mentions: [],
  open: () => false,
};

/** Home keeps each report in state, so a report renders the bridge again. */
function Home({ reports }: { reports: HomeMentionsState[] }) {
  const [mentions, setMentions] = React.useState(LOADING);
  const onChange = React.useCallback(
    (next: HomeMentionsState) => {
      reports.push(next);
      // Without this the loop this test guards against never ends.
      if (reports.length > REPORT_LIMIT) {
        throw new Error('HomeMentionsBridge reports on every render');
      }
      setMentions(next);
    },
    [reports],
  );
  return (
    <>
      <ul>
        {mentions.mentions.map((mention) => (
          <li key={mention.id}>
            <span data-testid="space">{mention.spaceTitle ?? ''}</span>
            <span data-testid="space-slug">{mention.spaceSlug ?? ''}</span>
            <span data-testid="space-logo">
              {mention.spaceLogo?.logoUrl ?? ''}
            </span>
            <span data-testid="room">{mention.roomTitle}</span>
            <button
              type="button"
              data-testid="open"
              onClick={() => mentions.open(mention.id)}
            />
          </li>
        ))}
      </ul>
      <HomeMentionsBridge
        lang="en"
        directMessageLabel="Direct message"
        unknownMemberLabel="Someone"
        onChange={onChange}
      />
    </>
  );
}

const text = (testId: string) => screen.getByTestId(testId).textContent;

const context = (extra: Partial<InboxContext>): InboxContext => ({
  spaces: [],
  signals: [],
  ...extra,
});

describe('HomeMentionsBridge: the space a mention is from', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    world.client = null;
    world.inbox = undefined;
    world.freshInboxPerRender = false;
    world.opened = [];
    world.lookup = null;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  // Sending a room id proves nothing: the server names a room, and the space
  // that owns it, only for someone it can prove may know them. So the request
  // is the rooms and the member's own token, and nothing that asks for more.
  it('asks the lookup about each room, as the signed-in member', async () => {
    world.client = clientWith(SIGNAL_ROOM).client;
    render(<Home reports={[]} />);

    const [url, token, rooms] = world.lookup?.key as [string, string, string];
    expect([url, token, rooms]).toEqual([
      '/api/v1/people/me/message-inbox-context',
      'token',
      ROOM_ID,
    ]);

    const fetched = vi.fn<
      [string, RequestInit?],
      Promise<{ ok: boolean; json: () => Promise<InboxContext> }>
    >(async () => ({ ok: true, json: async () => context({}) }));
    vi.stubGlobal('fetch', fetched);
    try {
      await (
        world.lookup?.fetcher as (key: [string, string, string]) => unknown
      )([url, token, rooms]);
    } finally {
      vi.unstubAllGlobals();
    }
    const [calledUrl, init] = fetched.mock.calls[0]!;
    expect(calledUrl).toBe(url);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer token' });
    expect(JSON.parse(String(init?.body))).toEqual({ rooms: [ROOM_ID] });
  });

  it('takes the space from the channel label', () => {
    world.client = clientWith(SIGNAL_ROOM).client;
    world.inbox = context({
      signals: [
        {
          roomId: ROOM_ID,
          title: 'Company presentations',
          type: 'Opportunity',
          slug: 'signal-1',
          spaceSlug: 'energy',
          spaceTitle: 'Energy',
          rootSlug: 'energy',
          rootTitle: 'Energy',
          logoUrl: ENERGY.logoUrl,
          notified: false,
        },
      ],
      // The label is the room's identity; the owner only fills a gap.
      roomSpaces: { [ROOM_ID]: { slug: 'other', title: 'Other' } },
    });
    render(<Home reports={[]} />);

    expect(text('space')).toBe('Energy');
    expect(text('space-slug')).toBe('energy');
    expect(text('space-logo')).toBe(ENERGY.logoUrl);
    expect(text('room')).toBe('Company presentations');

    act(() => screen.getByTestId('open').click());
    expect(world.opened).toHaveLength(1);
    const [roomId, title, slug, , spaceSlug, options] = world.opened[0]!;
    expect([roomId, title, slug, spaceSlug]).toEqual([
      ROOM_ID,
      'Company presentations',
      'signal-1',
      'energy',
    ]);
    expect(options).toMatchObject({ channel: 'signal' });
  });

  it('takes the space of a Pipeline chat from its label, and opens it by the deal', () => {
    world.client = clientWith(PIPELINE_ROOM).client;
    world.inbox = context({
      pipelines: [
        {
          roomId: ROOM_ID,
          title: 'Solar farm lease',
          dealId: 31,
          spaceSlug: 'energy',
          spaceTitle: 'Energy',
          rootSlug: 'energy',
          rootTitle: 'Energy',
          logoUrl: ENERGY.logoUrl,
        },
      ],
    });
    render(<Home reports={[]} />);

    expect(text('space')).toBe('Energy');
    expect(text('space-slug')).toBe('energy');
    expect(text('room')).toBe('Solar farm lease');

    act(() => screen.getByTestId('open').click());
    const [roomId, title, slug, , spaceSlug, options] = world.opened[0]!;
    expect([roomId, title, slug, spaceSlug]).toEqual([
      ROOM_ID,
      'Solar farm lease',
      '31',
      'energy',
    ]);
    expect(options).toMatchObject({ channel: 'pipeline' });
  });

  // What the server leaves out for someone it could not prove anything for:
  // no label, no owner, no mark. The card then has no other source.
  it.each([
    ['a signal', SIGNAL_ROOM],
    ['a Pipeline chat', PIPELINE_ROOM],
  ])(
    'shows no space for %s the server said nothing about, and opens without one',
    (_kind, roomType) => {
      world.client = clientWith(roomType).client;
      world.inbox = context({
        pipelines: [],
        roomLogos: {},
        roomSpaces: {},
        // Labels of other rooms are not this room's.
        signals: [
          {
            roomId: '!another:example.org',
            title: 'Company presentations',
            type: 'Opportunity',
            slug: 'signal-1',
            spaceSlug: 'energy',
            spaceTitle: 'Energy',
            rootSlug: 'energy',
            rootTitle: 'Energy',
            logoUrl: ENERGY.logoUrl,
            notified: false,
          },
        ],
      });
      render(<Home reports={[]} />);

      expect(text('space')).toBe('');
      expect(text('space-slug')).toBe('');
      expect(text('space-logo')).toBe('');
      expect(text('room')).toBe('Presentations ready');

      act(() => screen.getByTestId('open').click());
      const [roomId, title, slug, , spaceSlug] = world.opened[0]!;
      expect([roomId, title, slug, spaceSlug]).toEqual([
        ROOM_ID,
        'Presentations ready',
        '',
        null,
      ]);
      expect(JSON.stringify(world.opened)).not.toMatch(/energy/i);
    },
  );

  it('takes the space from the room owner when no label names the room', () => {
    world.client = clientWith(SIGNAL_ROOM).client;
    world.inbox = context({ roomSpaces: { [ROOM_ID]: ENERGY } });
    render(<Home reports={[]} />);

    expect(text('space')).toBe('Energy');
    expect(text('space-slug')).toBe('energy');
    expect(text('space-logo')).toBe(ENERGY.logoUrl);
    // Still the room's own name: the owner names the space, not the item.
    expect(text('room')).toBe('Presentations ready');

    // The chat opens for that space, so its header and its members are known.
    act(() => screen.getByTestId('open').click());
    const [roomId, title, slug, , spaceSlug, options] = world.opened[0]!;
    expect([roomId, title, slug, spaceSlug]).toEqual([
      ROOM_ID,
      'Presentations ready',
      '',
      'energy',
    ]);
    expect(options).toMatchObject({
      channel: 'signal',
      scrollToEventId: '$ask',
    });
  });

  it('takes the owner only under the room id it asked about', () => {
    world.client = clientWith(SIGNAL_ROOM).client;
    // Not what the server sends: a key that only shares the local part.
    world.inbox = context({ roomSpaces: { '!room': ENERGY } });
    render(<Home reports={[]} />);
    expect(text('space')).toBe('');
  });

  it('shows no space, and opens by room id, when nothing knows the room', () => {
    world.client = clientWith(SIGNAL_ROOM).client;
    world.inbox = context({});
    render(<Home reports={[]} />);

    expect(text('space')).toBe('');
    expect(text('space-slug')).toBe('');
    expect(text('room')).toBe('Presentations ready');

    act(() => screen.getByTestId('open').click());
    const [roomId, , slug, , spaceSlug] = world.opened[0]!;
    expect([roomId, slug, spaceSlug]).toEqual([ROOM_ID, '', null]);
  });

  it('gives a direct chat no space', () => {
    world.client = clientWith(DM_ROOM).client;
    world.inbox = context({ roomSpaces: { [ROOM_ID]: ENERGY } });
    render(<Home reports={[]} />);

    expect(text('space')).toBe('');
    act(() => screen.getByTestId('open').click());
    const [, , slug, , spaceSlug, options] = world.opened[0]!;
    expect([slug, spaceSlug]).toEqual(['', null]);
    expect(options).toEqual({ scrollToEventId: '$ask' });
  });

  // The rendering loop on the preview (React error 185) came from reporting a
  // new list on every render. The space now comes from a second answer, so it
  // must add one report when it arrives and none after.
  it('reports the space once when the answer arrives, then settles', () => {
    const matrix = clientWith(SIGNAL_ROOM);
    world.client = matrix.client;
    const reports: HomeMentionsState[] = [];
    const view = render(<Home reports={reports} />);
    expect(text('space')).toBe('');
    const before = reports.length;

    // The answer arrives, and from here every render gets a new object that
    // says the same thing.
    world.inbox = context({ roomSpaces: { [ROOM_ID]: ENERGY } });
    world.freshInboxPerRender = true;
    expect(() => view.rerender(<Home reports={reports} />)).not.toThrow();
    expect(text('space')).toBe('Energy');
    expect(reports).toHaveLength(before + 1);

    const settled = reports.length;
    act(() => {
      matrix.emitSync();
      vi.advanceTimersByTime(5_000);
    });
    expect(reports).toHaveLength(settled);
  });
});
