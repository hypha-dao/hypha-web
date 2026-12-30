// @vitest-environment jsdom
import * as React from 'react';
import { EventType, type MatrixClient } from 'matrix-js-sdk';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SELF = '@prod_privy_did_privy_self:example.org';
const ADA = '@prod_privy_did_privy_ada:example.org';
const BEN = '@prod_privy_did_privy_ben:example.org';
const ROOM_ID = '!room:example.org';
const NOW = Date.parse('2026-11-15T16:20:00.000Z');
const MINUTE = 60_000;
const REPORT_LIMIT = 25;

type Person = { sub: string; name: string; surname: string; nickname: string };

const world = vi.hoisted(() => ({
  client: null as unknown,
  people: [] as Array<{
    sub: string;
    name: string;
    surname: string;
    nickname: string;
  }>,
  lookedUp: [] as string[][],
}));

vi.mock('@hypha-platform/core/matrix-context', () => ({
  useMatrix: () => ({ client: world.client }),
}));
vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({ jwt: null }),
}));
vi.mock('../../../common/human-chat-panel-context', () => ({
  useHumanChatPanel: () => ({ openCoherenceChat: () => undefined }),
}));
vi.mock('@hypha-platform/core/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@hypha-platform/core/client')>()),
  // As the real hook does: a new Map on every render, whatever it holds.
  usePeopleBySubs: ({ subs }: { subs?: readonly string[] | null }) => {
    world.lookedUp.push([...(subs ?? [])].sort());
    return {
      peopleBySub: new Map(world.people.map((person) => [person.sub, person])),
      pendingSubs: new Set<string>(),
      isLoading: false,
    };
  },
}));

import { HomeMentionsBridge, type HomeMentionsState } from '../home-mentions';

function message(input: {
  id: string;
  sender: string;
  ts: number;
  body: string;
  /** `m.mentions.user_ids`, as the composer sends them. */
  mentions?: string[];
}) {
  const content = {
    msgtype: 'm.text',
    body: input.body,
    ...(input.mentions ? { 'm.mentions': { user_ids: input.mentions } } : {}),
  };
  return {
    getType: () => EventType.RoomMessage,
    getSender: () => input.sender,
    getTs: () => input.ts,
    getId: () => input.id,
    isRedacted: () => false,
    getContent: () => content,
    getWireContent: () => content,
    sender: { userId: input.sender, name: input.sender },
  };
}

function clientWith(
  events: ReturnType<typeof message>[],
  options?: { synced?: boolean },
) {
  const room = {
    roomId: ROOM_ID,
    name: 'Core Contributors',
    getMyMembership: () => 'join',
    getLiveTimeline: () => ({ getEvents: () => events }),
    getEventReadUpTo: () => null,
    getAccountData: () => undefined,
    compareEventOrdering: () => null,
    hasUserReadEvent: () => false,
    getMember: () => null,
    getCanonicalAlias: () => null,
    getAltAliases: () => [],
    getType: () => undefined,
  };
  const listeners = new Set<() => void>();
  const state = { synced: options?.synced ?? true };
  return {
    state,
    emitSync: () => listeners.forEach((listener) => listener()),
    client: {
      getUserId: () => SELF,
      getRooms: () => [room],
      getRoom: (roomId: string) => (roomId === ROOM_ID ? room : null),
      getSyncState: () => (state.synced ? 'PREPARED' : null),
      isInitialSyncComplete: () => state.synced,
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

/**
 * Home's side of the bridge: it keeps what the bridge reports in state, so
 * every report renders the page, and the bridge with it, again.
 */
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
      <output data-testid="status">{mentions.status}</output>
      <ul>
        {mentions.mentions.map((mention) => (
          <li key={mention.id} data-testid="mention">
            {mention.senderName || 'Someone'}: {mention.text}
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

const person = (id: string, name: string, surname: string): Person => ({
  sub: `did:privy:${id}`,
  name,
  surname,
  nickname: '',
});

describe('HomeMentionsBridge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    world.people = [];
    world.lookedUp = [];
    world.client = null;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  // The crash on the preview (React error 185): every render of the bridge
  // reported a new state object, Home stored it and rendered again, without end.
  it('reports once and lets Home settle, with or without mentions', () => {
    for (const events of [
      [],
      [
        message({
          id: '$ask',
          sender: ADA,
          ts: NOW - 5 * MINUTE,
          body: `${SELF} can you look?`,
        }),
      ],
    ]) {
      world.client = clientWith(events).client;
      const reports: HomeMentionsState[] = [];
      expect(() => render(<Home reports={reports} />)).not.toThrow();
      expect(screen.getByTestId('status').textContent).toBe('ready');
      expect(screen.queryAllByTestId('mention')).toHaveLength(events.length);
      // Loading, then what it read. More would mean it reports per render.
      expect(reports.length).toBeLessThanOrEqual(3);
      const settled = reports.length;
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      expect(reports).toHaveLength(settled);
      cleanup();
    }
  });

  it('reports again only when what it read changes', () => {
    const events = [
      message({
        id: '$ask',
        sender: ADA,
        ts: NOW - 5 * MINUTE,
        body: `${SELF} can you look?`,
      }),
    ];
    const matrix = clientWith(events);
    world.client = matrix.client;
    const reports: HomeMentionsState[] = [];
    render(<Home reports={reports} />);
    const settled = reports.length;

    // A sync that brings nothing new.
    act(() => {
      matrix.emitSync();
      vi.advanceTimersByTime(1_000);
    });
    expect(reports).toHaveLength(settled);

    // A profile that arrives names the sender: one more report.
    world.people = [person('ada', 'Ada', 'Lovelace')];
    events.push(
      message({
        id: '$second',
        sender: ADA,
        ts: NOW - MINUTE,
        body: `${SELF} one more thing`,
      }),
    );
    act(() => {
      matrix.emitSync();
      vi.advanceTimersByTime(1_000);
    });
    expect(reports.length).toBeGreaterThan(settled);
    expect(
      screen.getAllByTestId('mention').map((row) => row.textContent),
    ).toEqual([
      'Ada Lovelace: @Someone one more thing',
      'Ada Lovelace: @Someone can you look?',
    ]);
    const after = reports.length;
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(reports).toHaveLength(after);
  });

  it('names everyone a message mentions, not only its sender', () => {
    world.people = [
      person('self', 'Vlad', 'H'),
      person('ada', 'Ada', 'Lovelace'),
      person('ben', 'Ben', 'Okri'),
    ];
    world.client = clientWith([
      message({
        id: '$ask',
        sender: ADA,
        ts: NOW - 5 * MINUTE,
        // The editor escapes the underscores of an id.
        body: `${SELF.split('_').join('\\_')} ${BEN} please review`,
        mentions: [SELF, BEN],
      }),
    ]).client;
    render(<Home reports={[]} />);
    expect(screen.getByTestId('mention').textContent).toBe(
      'Ada Lovelace: @Vlad H @Ben Okri please review',
    );
    expect(world.lookedUp.at(-1)).toEqual([
      'did:privy:ada',
      'did:privy:ben',
      'did:privy:self',
    ]);
  });

  it('never shows a raw Matrix id for a member it cannot name', () => {
    world.client = clientWith([
      message({
        id: '$ask',
        sender: ADA,
        ts: NOW - 5 * MINUTE,
        body: `${SELF} ${BEN} please review`,
      }),
    ]).client;
    render(<Home reports={[]} />);
    const text = screen.getByTestId('mention').textContent ?? '';
    expect(text).toBe('Someone: @Someone @Someone please review');
    expect(text).not.toMatch(/privy|example\.org/);
  });

  it('stays loading until the first sync, so no mentions is not shown too early', () => {
    const events = [
      message({
        id: '$ask',
        sender: ADA,
        ts: NOW - 5 * MINUTE,
        body: `${SELF} can you look?`,
      }),
    ];
    // Before the first sync the session knows no room yet.
    const matrix = clientWith([], { synced: false });
    world.client = matrix.client;
    render(<Home reports={[]} />);
    expect(screen.getByTestId('status').textContent).toBe('loading');

    matrix.state.synced = true;
    (
      matrix.client.getRooms()[0] as unknown as {
        getLiveTimeline: () => unknown;
      }
    ).getLiveTimeline = () => ({ getEvents: () => events });
    act(() => {
      matrix.emitSync();
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByTestId('status').textContent).toBe('ready');
    expect(screen.getAllByTestId('mention')).toHaveLength(1);
  });

  it('says mentions are unavailable when the first sync never comes', () => {
    world.client = clientWith([], { synced: false }).client;
    render(<Home reports={[]} />);
    expect(screen.getByTestId('status').textContent).toBe('loading');
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByTestId('status').textContent).toBe('unavailable');
  });

  it('says mentions are unavailable when there is no chat session', () => {
    render(<Home reports={[]} />);
    expect(screen.getByTestId('status').textContent).toBe('loading');
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByTestId('status').textContent).toBe('unavailable');
  });
});
