import {
  EventType,
  type MatrixClient,
  type MatrixEvent,
  type Room,
} from 'matrix-js-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HOME_MENTION_LIMIT,
  HOME_MENTION_MAX_AGE_MS,
  collectHomeMentions,
  homeMentionText,
  homeMentionUserIds,
  roomMentionsWaiting,
} from '../home-mentions-scan';

const SELF = '@me:example.org';
const ADA = '@ada:example.org';
const BEN = '@ben:example.org';
/** One of the org bots the app trusts without any env configuration. */
const SHARED_BOT = '@hypha_bot_prod:matrix.hypha.earth';

const NOW = Date.parse('2026-11-15T16:20:00.000Z');
const MINUTE = 60_000;
const ROOM_ID = '!room:example.org';

function message(input: {
  id: string | null;
  sender?: string;
  ts: number;
  body?: string;
  type?: string;
  redacted?: boolean;
  /** Explicit `m.mentions.user_ids` (the body does not have to name anyone). */
  mentions?: string[];
  /** Makes this event an `m.replace` edit of the given root id. */
  replaces?: string;
  content?: Record<string, unknown>;
}): MatrixEvent {
  const content: Record<string, unknown> = {
    msgtype: 'm.text',
    body: input.body ?? 'hello',
    ...(input.mentions ? { 'm.mentions': { user_ids: input.mentions } } : {}),
    ...(input.replaces
      ? { 'm.relates_to': { rel_type: 'm.replace', event_id: input.replaces } }
      : {}),
    ...input.content,
  };
  return {
    getType: () => input.type ?? EventType.RoomMessage,
    getSender: () => input.sender,
    getTs: () => input.ts,
    getId: () => input.id ?? undefined,
    isRedacted: () => input.redacted ?? false,
    getContent: () => content,
    getWireContent: () => content,
    sender: input.sender ? { userId: input.sender, name: input.sender } : null,
  } as unknown as MatrixEvent;
}

/** A message from Ada that names the viewer in its body. */
function mention(
  id: string,
  ts: number,
  extra?: Partial<Parameters<typeof message>[0]>,
): MatrixEvent {
  return message({
    id,
    sender: ADA,
    ts,
    body: `${SELF} can you look?`,
    ...extra,
  });
}

function roomFor(
  events: MatrixEvent[],
  options?: {
    roomId?: string;
    membership?: string;
    /** Read receipt of the viewer. */
    readUpTo?: string | null;
    /** `m.fully_read` marker of the viewer. */
    fullyRead?: string | null;
    readEventIds?: string[];
  },
): Room {
  return {
    roomId: options?.roomId ?? ROOM_ID,
    getMyMembership: () => options?.membership ?? 'join',
    getLiveTimeline: () => ({ getEvents: () => events }),
    getEventReadUpTo: () => options?.readUpTo ?? null,
    getAccountData: (type: string) =>
      type === 'm.fully_read' && options?.fullyRead
        ? { getContent: () => ({ event_id: options.fullyRead }) }
        : undefined,
    compareEventOrdering: (left: string, right: string) => {
      const leftIndex = events.findIndex((event) => event.getId() === left);
      const rightIndex = events.findIndex((event) => event.getId() === right);
      if (leftIndex < 0 || rightIndex < 0) return null;
      return Math.sign(leftIndex - rightIndex);
    },
    hasUserReadEvent: (_userId: string, eventId: string) =>
      options?.readEventIds?.includes(eventId) ?? false,
  } as unknown as Room;
}

function clientFor(rooms: Room[]): Pick<MatrixClient, 'getRooms'> {
  return { getRooms: () => rooms };
}

const ids = (events: { eventId: string }[]) =>
  events.map((event) => event.eventId);

const waiting = (room: Room, keep?: ReadonlySet<string>) =>
  roomMentionsWaiting(room, SELF, { now: NOW, keep });

beforeEach(() => {
  // The bot check reads these; a developer's own env must not change a result.
  vi.stubEnv('NEXT_PUBLIC_MATRIX_BOT_USER_ID', '');
  vi.stubEnv('NEXT_PUBLIC_HYPHA_MATRIX_ADDITIONAL_BOT_USER_IDS', '');
  vi.stubEnv('HYPHA_MATRIX_ADDITIONAL_BOT_USER_IDS', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('roomMentionsWaiting', () => {
  describe('what counts as a mention of the viewer', () => {
    it('lists an unread message by someone else that names the viewer in its body', () => {
      const ts = NOW - 5 * MINUTE;
      expect(waiting(roomFor([mention('$m', ts)]))).toEqual([
        {
          eventId: '$m',
          roomId: ROOM_ID,
          senderId: ADA,
          body: `${SELF} can you look?`,
          timestamp: ts,
          unread: true,
        },
      ]);
    });

    it('lists a message that names the viewer only in m.mentions', () => {
      const room = roomFor([
        message({
          id: '$m',
          sender: ADA,
          ts: NOW - MINUTE,
          body: 'can you look?',
          mentions: [SELF],
        }),
      ]);
      expect(waiting(room)).toMatchObject([
        { eventId: '$m', body: 'can you look?', unread: true },
      ]);
    });

    it('does not list a message that mentions nobody or only someone else', () => {
      const room = roomFor([
        message({ id: '$plain', sender: ADA, ts: NOW - 3 * MINUTE }),
        message({
          id: '$other-body',
          sender: ADA,
          ts: NOW - 2 * MINUTE,
          body: `${BEN} can you look?`,
        }),
        message({
          id: '$other-field',
          sender: ADA,
          ts: NOW - MINUTE,
          mentions: [BEN],
        }),
      ]);
      expect(waiting(room)).toEqual([]);
    });

    it('does not count the viewer named only in the quoted part of a reply', () => {
      const room = roomFor([
        message({
          id: '$reply',
          sender: ADA,
          ts: NOW - MINUTE,
          body: `> <${BEN}> ${SELF} can you look?\n\nI will take it`,
        }),
      ]);
      expect(waiting(room)).toEqual([]);
    });

    it('gives the body without the quoted reply above it', () => {
      const room = roomFor([
        message({
          id: '$reply',
          sender: ADA,
          ts: NOW - MINUTE,
          body: `> <${BEN}> earlier line\n\n${SELF} what do you think?`,
        }),
      ]);
      expect(waiting(room)).toMatchObject([
        { eventId: '$reply', body: `${SELF} what do you think?` },
      ]);
    });

    it('skips events that are not room messages, have no id or no sender', () => {
      const body = `${SELF} ping`;
      const room = roomFor([
        message({
          id: '$reaction',
          sender: ADA,
          ts: NOW - 4 * MINUTE,
          body,
          type: EventType.Reaction,
        }),
        message({ id: null, sender: ADA, ts: NOW - 3 * MINUTE, body }),
        message({ id: '$nosender', ts: NOW - 2 * MINUTE, body }),
      ]);
      expect(waiting(room)).toEqual([]);
    });

    it('skips a redacted mention', () => {
      const room = roomFor([
        mention('$gone', NOW - MINUTE, { redacted: true }),
      ]);
      expect(waiting(room)).toEqual([]);
    });
  });

  describe('who sent it', () => {
    it("never lists the viewer's own messages, even one that names them", () => {
      const room = roomFor([
        message({
          id: '$own',
          sender: SELF,
          ts: NOW - MINUTE,
          body: `note to ${SELF}`,
          mentions: [SELF],
        }),
      ]);
      expect(waiting(room)).toEqual([]);
    });

    it('skips a mention sent by a trusted Hypha bot', () => {
      const room = roomFor([
        mention('$bot', NOW - 2 * MINUTE, { sender: SHARED_BOT }),
        mention('$ada', NOW - MINUTE),
      ]);
      expect(ids(waiting(room))).toEqual(['$ada']);
    });

    it('skips a mention sent by the bot configured for this environment', () => {
      vi.stubEnv('NEXT_PUBLIC_MATRIX_BOT_USER_ID', '@helper:example.org');
      const room = roomFor([
        mention('$bot', NOW - 2 * MINUTE, { sender: '@helper:example.org' }),
        mention('$named-like-it', NOW - MINUTE, {
          sender: '@hypha-bot:example.org',
        }),
      ]);
      // A `hypha-bot` localpart on the configured bot's homeserver is a bot too.
      expect(waiting(room)).toEqual([]);
    });

    it('lists a mention from a person whose name only looks like the bot', () => {
      const room = roomFor([
        mention('$m', NOW - MINUTE, { sender: '@hypha_bot:elsewhere.test' }),
      ]);
      expect(ids(waiting(room))).toEqual(['$m']);
    });
  });

  describe('how recent it is', () => {
    it('skips a mention older than HOME_MENTION_MAX_AGE_MS', () => {
      const room = roomFor([
        mention('$old', NOW - HOME_MENTION_MAX_AGE_MS - 1),
        mention('$edge', NOW - HOME_MENTION_MAX_AGE_MS),
        mention('$new', NOW - MINUTE),
      ]);
      expect(ids(waiting(room))).toEqual(['$edge', '$new']);
    });

    it('measures the age from the `now` it is given', () => {
      const room = roomFor([mention('$m', NOW - MINUTE)]);
      expect(
        roomMentionsWaiting(room, SELF, {
          now: NOW + HOME_MENTION_MAX_AGE_MS,
        }),
      ).toEqual([]);
    });

    it('skips a mention without a timestamp', () => {
      expect(waiting(roomFor([mention('$zero', 0)]))).toEqual([]);
    });
  });

  describe('replying removes the mention', () => {
    it('lists the mention while the viewer has not written after it', () => {
      const room = roomFor([
        message({ id: '$own-before', sender: SELF, ts: NOW - 10 * MINUTE }),
        mention('$m', NOW - 5 * MINUTE),
      ]);
      expect(ids(waiting(room))).toEqual(['$m']);
    });

    it("drops the mention once the viewer's own message is newer", () => {
      const events = [mention('$m', NOW - 5 * MINUTE)];
      const room = roomFor(events);
      expect(ids(waiting(room))).toEqual(['$m']);

      events.push(
        message({
          id: '$answer',
          sender: SELF,
          ts: NOW - 4 * MINUTE,
          body: 'on it',
        }),
      );
      expect(waiting(room)).toEqual([]);
    });

    it('keeps a mention that arrived after the answer', () => {
      const room = roomFor([
        mention('$first', NOW - 5 * MINUTE),
        message({ id: '$answer', sender: SELF, ts: NOW - 4 * MINUTE }),
        mention('$second', NOW - 3 * MINUTE),
      ]);
      expect(ids(waiting(room))).toEqual(['$second']);
    });

    it("answers by the latest own message, wherever it sits in the timeline's order", () => {
      const room = roomFor([
        message({ id: '$answer', sender: SELF, ts: NOW - 2 * MINUTE }),
        mention('$late-arrival', NOW - 3 * MINUTE),
        message({ id: '$own-old', sender: SELF, ts: NOW - 9 * MINUTE }),
      ]);
      expect(waiting(room)).toEqual([]);
    });

    it('does not take a deleted own message for an answer', () => {
      const room = roomFor([
        mention('$m', NOW - 5 * MINUTE),
        message({
          id: '$deleted',
          sender: SELF,
          ts: NOW - 4 * MINUTE,
          redacted: true,
        }),
      ]);
      expect(ids(waiting(room))).toEqual(['$m']);
    });

    it('does not take an own reaction for an answer', () => {
      const room = roomFor([
        mention('$m', NOW - 5 * MINUTE),
        message({
          id: '$thumb',
          sender: SELF,
          ts: NOW - 4 * MINUTE,
          type: EventType.Reaction,
        }),
      ]);
      expect(ids(waiting(room))).toEqual(['$m']);
    });

    it("does not take another member's message for an answer", () => {
      const room = roomFor([
        mention('$m', NOW - 5 * MINUTE),
        message({ id: '$ben', sender: BEN, ts: NOW - 4 * MINUTE }),
      ]);
      expect(ids(waiting(room))).toEqual(['$m']);
    });
  });

  describe('newer messages in the room', () => {
    it("lists a mention that the sender's later messages follow", () => {
      // The retest: an own message from the day before, read up to there,
      // then the mention and three more messages from the same person.
      const events = [
        message({ id: '$own', sender: SELF, ts: NOW - 27 * 60 * MINUTE }),
        mention('$mention', NOW - 4 * MINUTE),
        message({ id: '$f1', sender: ADA, ts: NOW - 3 * MINUTE, body: 'one' }),
        message({ id: '$f2', sender: ADA, ts: NOW - 2 * MINUTE, body: 'two' }),
        message({ id: '$f3', sender: ADA, ts: NOW - MINUTE, body: 'three' }),
      ];
      expect(ids(waiting(roomFor(events, { readUpTo: '$own' })))).toEqual([
        '$mention',
      ]);
      expect(ids(waiting(roomFor(events)))).toEqual(['$mention']);
    });

    it('lists a mention with messages from several people after it', () => {
      const events = [
        mention('$mention', NOW - 30 * MINUTE),
        ...Array.from({ length: 9 }, (_, index) =>
          message({
            id: `$later-${index}`,
            sender: index % 2 === 0 ? BEN : ADA,
            ts: NOW - (20 - index) * MINUTE,
            body: `later ${index}`,
          }),
        ),
      ];
      expect(ids(waiting(roomFor(events)))).toEqual(['$mention']);
    });

    it('drops the mention once the viewer has read past the later messages', () => {
      const events = [
        mention('$mention', NOW - 4 * MINUTE),
        message({ id: '$f1', sender: ADA, ts: NOW - 3 * MINUTE, body: 'one' }),
      ];
      expect(ids(waiting(roomFor(events, { readUpTo: '$f1' })))).toEqual([]);
    });
  });

  describe('read state and `keep`', () => {
    it('drops a mention at or before the read receipt', () => {
      const room = roomFor(
        [
          mention('$read', NOW - 5 * MINUTE),
          message({ id: '$chatter', sender: BEN, ts: NOW - 4 * MINUTE }),
          mention('$unread', NOW - 3 * MINUTE),
        ],
        { readUpTo: '$chatter' },
      );
      expect(waiting(room)).toMatchObject([
        { eventId: '$unread', unread: true },
      ]);
      expect(
        waiting(roomFor([mention('$m', NOW)], { readUpTo: '$m' })),
      ).toEqual([]);
    });

    it('drops a mention at or before the fully-read marker', () => {
      const room = roomFor([mention('$m', NOW - MINUTE)], { fullyRead: '$m' });
      expect(waiting(room)).toEqual([]);
    });

    it('drops a mention the room reports as read by the viewer', () => {
      const room = roomFor([mention('$m', NOW - MINUTE)], {
        readEventIds: ['$m'],
      });
      expect(waiting(room)).toEqual([]);
    });

    it('lists the mention when the read marker cannot be placed in the timeline', () => {
      const room = roomFor([mention('$m', NOW - MINUTE)], {
        readUpTo: '$not-loaded',
      });
      expect(waiting(room)).toMatchObject([{ eventId: '$m', unread: true }]);
    });

    it('keeps a read mention listed, as read, when its id is in `keep`', () => {
      const room = roomFor(
        [
          mention('$kept', NOW - 5 * MINUTE),
          mention('$read', NOW - 4 * MINUTE),
        ],
        { readUpTo: '$read' },
      );
      expect(waiting(room, new Set(['$kept']))).toMatchObject([
        { eventId: '$kept', unread: false },
      ]);
    });

    it('drops a kept mention once the viewer has answered it', () => {
      const events = [mention('$kept', NOW - 5 * MINUTE)];
      const room = roomFor(events, { readUpTo: '$kept' });
      const keep = new Set(['$kept']);
      expect(ids(waiting(room, keep))).toEqual(['$kept']);

      events.push(
        message({ id: '$answer', sender: SELF, ts: NOW - 4 * MINUTE }),
      );
      expect(waiting(room, keep)).toEqual([]);
    });

    it('does not let `keep` bring back anything but a read mention', () => {
      const room = roomFor([
        message({ id: '$plain', sender: ADA, ts: NOW - 3 * MINUTE }),
        mention('$own', NOW - 2 * MINUTE, { sender: SELF }),
        mention('$old', NOW - HOME_MENTION_MAX_AGE_MS - MINUTE),
      ]);
      expect(waiting(room, new Set(['$plain', '$own', '$old']))).toEqual([]);
    });
  });

  describe('edits', () => {
    it('never lists the edit event itself, only the message it edits', () => {
      const room = roomFor([
        mention('$root', NOW - 5 * MINUTE),
        mention('$edit', NOW - 4 * MINUTE, { replaces: '$root' }),
      ]);
      expect(waiting(room)).toMatchObject([
        { eventId: '$root', timestamp: NOW - 5 * MINUTE },
      ]);
    });

    it('lists a message whose edit added the mention', () => {
      const room = roomFor([
        message({ id: '$root', sender: ADA, ts: NOW - 5 * MINUTE }),
        message({
          id: '$edit',
          sender: ADA,
          ts: NOW - 4 * MINUTE,
          replaces: '$root',
          mentions: [SELF],
        }),
      ]);
      expect(ids(waiting(room))).toEqual(['$root']);
    });

    it('drops a message whose edit took the mention out', () => {
      const room = roomFor([
        mention('$root', NOW - 5 * MINUTE),
        message({
          id: '$edit',
          sender: ADA,
          ts: NOW - 4 * MINUTE,
          replaces: '$root',
          body: 'never mind',
        }),
      ]);
      expect(waiting(room)).toEqual([]);
    });

    it('shows the edited text, not the `* ` fallback body of the edit', () => {
      const room = roomFor([
        mention('$root', NOW - 5 * MINUTE),
        message({
          id: '$edit',
          sender: ADA,
          ts: NOW - 4 * MINUTE,
          replaces: '$root',
          body: `* ${SELF} can you look today?`,
          mentions: [SELF],
          content: {
            'm.new_content': {
              msgtype: 'm.text',
              body: `${SELF} can you look today?`,
            },
          },
        }),
      ]);
      expect(waiting(room)).toMatchObject([
        { eventId: '$root', body: `${SELF} can you look today?` },
      ]);
    });

    it("does not take the viewer's edit of an older message for an answer", () => {
      const room = roomFor([
        message({ id: '$mine', sender: SELF, ts: NOW - 30 * MINUTE }),
        mention('$ask', NOW - 5 * MINUTE),
        message({
          id: '$typo',
          sender: SELF,
          ts: NOW - MINUTE,
          replaces: '$mine',
          body: '* fixed a typo',
        }),
      ]);
      expect(ids(waiting(room))).toEqual(['$ask']);
    });

    it("ignores an edit that is not by the message's sender", () => {
      const room = roomFor([
        message({ id: '$root', sender: ADA, ts: NOW - 5 * MINUTE }),
        message({
          id: '$forged',
          sender: BEN,
          ts: NOW - 4 * MINUTE,
          replaces: '$root',
          mentions: [SELF],
        }),
      ]);
      expect(waiting(room)).toEqual([]);
    });
  });
});

describe('collectHomeMentions', () => {
  const collect = (
    rooms: Room[],
    options?: { keep?: ReadonlySet<string>; limit?: number },
  ) => collectHomeMentions(clientFor(rooms), SELF, { now: NOW, ...options });

  it('gathers the waiting mentions of every joined room, newest first', () => {
    const rooms = [
      roomFor(
        [mention('$a-old', NOW - 9 * MINUTE), mention('$a-new', NOW - MINUTE)],
        { roomId: '!a:example.org' },
      ),
      roomFor([mention('$b-mid', NOW - 5 * MINUTE, { sender: BEN })], {
        roomId: '!b:example.org',
      }),
    ];
    expect(collect(rooms)).toEqual([
      expect.objectContaining({ eventId: '$a-new', roomId: '!a:example.org' }),
      expect.objectContaining({
        eventId: '$b-mid',
        roomId: '!b:example.org',
        senderId: BEN,
      }),
      expect.objectContaining({ eventId: '$a-old', roomId: '!a:example.org' }),
    ]);
  });

  it('orders mentions of the same instant by event id', () => {
    const ts = NOW - MINUTE;
    const rooms = [
      roomFor([mention('$c', ts)], { roomId: '!a:example.org' }),
      roomFor([mention('$a', ts), mention('$b', ts)], {
        roomId: '!b:example.org',
      }),
    ];
    expect(ids(collect(rooms))).toEqual(['$a', '$b', '$c']);
  });

  it.each(['invite', 'leave', 'ban', 'knock'])(
    'does not scan a room the viewer has not joined (%s)',
    (membership) => {
      const rooms = [
        roomFor([mention('$elsewhere', NOW - MINUTE)], {
          roomId: '!other:example.org',
          membership,
        }),
        roomFor([mention('$joined', NOW - 2 * MINUTE)]),
      ];
      expect(ids(collect(rooms))).toEqual(['$joined']);
    },
  );

  it('still lists the other rooms when one room cannot be read', () => {
    const broken = roomFor([mention('$lost', NOW - MINUTE)], {
      roomId: '!broken:example.org',
    });
    broken.getLiveTimeline = () => {
      throw new Error('timeline not loaded');
    };
    const rooms = [
      roomFor([mention('$before', NOW - 3 * MINUTE)], {
        roomId: '!a:example.org',
      }),
      broken,
      roomFor([mention('$after', NOW - 2 * MINUTE)], {
        roomId: '!b:example.org',
      }),
    ];
    expect(ids(collect(rooms))).toEqual(['$after', '$before']);
  });

  it('still lists the other rooms when a room cannot say whether it is joined', () => {
    const broken = roomFor([mention('$lost', NOW - MINUTE)], {
      roomId: '!broken:example.org',
    });
    broken.getMyMembership = () => {
      throw new Error('no state yet');
    };
    const rooms = [broken, roomFor([mention('$kept', NOW - 2 * MINUTE)])];
    expect(ids(collect(rooms))).toEqual(['$kept']);
  });

  it('applies the answered rule per room', () => {
    const rooms = [
      roomFor(
        [
          mention('$answered', NOW - 5 * MINUTE),
          message({ id: '$answer', sender: SELF, ts: NOW - 4 * MINUTE }),
        ],
        { roomId: '!a:example.org' },
      ),
      // Older than the answer above, but that answer was in another room.
      roomFor([mention('$waiting', NOW - 8 * MINUTE)], {
        roomId: '!b:example.org',
      }),
    ];
    expect(ids(collect(rooms))).toEqual(['$waiting']);
  });

  it('passes `keep` on to every room', () => {
    const rooms = [
      roomFor([mention('$kept', NOW - 2 * MINUTE)], {
        roomId: '!a:example.org',
        readUpTo: '$kept',
      }),
      roomFor([mention('$read', NOW - MINUTE)], {
        roomId: '!b:example.org',
        readUpTo: '$read',
      }),
    ];
    expect(collect(rooms)).toEqual([]);
    expect(collect(rooms, { keep: new Set(['$kept']) })).toMatchObject([
      { eventId: '$kept', unread: false },
    ]);
  });

  it('keeps only the newest `limit` mentions', () => {
    const rooms = [
      roomFor(
        [
          mention('$1', NOW - 4 * MINUTE),
          mention('$2', NOW - 3 * MINUTE),
          mention('$3', NOW - 2 * MINUTE),
        ],
        { roomId: '!a:example.org' },
      ),
      roomFor([mention('$4', NOW - MINUTE)], { roomId: '!b:example.org' }),
    ];
    expect(ids(collect(rooms, { limit: 2 }))).toEqual(['$4', '$3']);
    expect(collect(rooms, { limit: 0 })).toEqual([]);
    expect(collect(rooms, { limit: -1 })).toEqual([]);
  });

  it('caps the list at HOME_MENTION_LIMIT when no limit is given', () => {
    const total = HOME_MENTION_LIMIT + 5;
    const events = Array.from({ length: total }, (_, index) =>
      mention(
        `$m${String(index).padStart(2, '0')}`,
        NOW - (total - index) * MINUTE,
      ),
    );
    const listed = collect([roomFor(events)]);
    expect(listed).toHaveLength(HOME_MENTION_LIMIT);
    // Newest first: the last one sent leads, the five oldest fell off.
    expect(listed[0]?.eventId).toBe(`$m${total - 1}`);
    expect(listed.at(-1)?.eventId).toBe('$m05');
  });

  it('answers an empty list when there is no room', () => {
    expect(collect([])).toEqual([]);
  });
});

describe('homeMentionText', () => {
  const names: Record<string, string> = {
    [SELF]: 'Me Myself',
    [ADA]: 'Ada Lovelace',
  };
  const labelFor = (id: string) => names[id];
  /** `homeMentionText` with the label Home passes for a member nobody can name. */
  const text = (
    message: string,
    label: (id: string) => string | null | undefined = labelFor,
  ) => homeMentionText(message, label, 'Someone');

  it('replaces Matrix ids with @Name', () => {
    expect(text(`${SELF} can you ask ${ADA} too?`)).toBe(
      '@Me Myself can you ask @Ada Lovelace too?',
    );
  });

  it('asks for the label of each id it finds', () => {
    const lookup = vi.fn((id: string) => names[id]);
    text(`${SELF} and ${ADA}`, lookup);
    expect(lookup.mock.calls.map(([id]) => id)).toEqual([SELF, ADA]);
  });

  it('unwraps an id written as <@user:server>', () => {
    expect(text(`<${ADA}> said hi`)).toBe('@Ada Lovelace said hi');
  });

  it('does not double the @ of a label that already has one', () => {
    expect(text(`hi ${ADA}`, () => '@Ada')).toBe('hi @Ada');
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['an empty name', ''],
    ['only spaces', '   '],
    ['a bare @', '@'],
  ])('never shows the raw id when the label is %s', (_case, label) => {
    expect(text(`hi ${BEN} there`, () => label)).toBe('hi @Someone there');
  });

  it('hides a bridged Hypha account id that has no server part', () => {
    expect(
      text(
        'ask @prod_privy_did_privy_cmpmzzljv00f80cl13hww1t8r today',
        () => null,
      ),
    ).toBe('ask @Someone today');
  });

  it('hides every unnamed id of a message, escaped or not', () => {
    const shown = text(
      '@prod\\_privy\\_did\\_privy\\_cmpmzzljv00f80cl13hww1t8r:srv1294735.hstgr.cloud @prod_privy_did_privy_cmcj7opiz01vjju0mixu3rotw:srv1294735.hstgr.cloud can you confirm?',
      () => null,
    );
    expect(shown).toBe('@Someone @Someone can you confirm?');
    expect(shown).not.toMatch(/privy|hstgr/);
  });

  it('drops the backslashes the editor puts before markdown punctuation', () => {
    expect(text('snake\\_case, \\*not bold\\*, \\~about\\~ 3\\.')).toBe(
      'snake_case, *not bold*, ~about~ 3.',
    );
  });

  it('names an id whose underscores the editor escaped', () => {
    const id = '@prod_privy_did:matrix.hypha.earth';
    expect(
      text('hi @prod\\_privy\\_did:matrix.hypha.earth ok', (found) =>
        found === id ? 'Vlad' : null,
      ),
    ).toBe('hi @Vlad ok');
  });

  it('reduces a markdown link to its text', () => {
    expect(
      text('see [the plan](https://example.org/plan?x=1) and [notes](/n)'),
    ).toBe('see the plan and notes');
  });

  it('collapses line breaks and runs of whitespace into single spaces', () => {
    expect(text('  first line\n\nsecond\tline   end \r\n')).toBe(
      'first line second line end',
    );
  });

  it('applies every rule to one message', () => {
    expect(
      text(
        `${SELF}\nplease read [the\\_plan](https://example.org/p)\n\n  \\*today\\*`,
      ),
    ).toBe('@Me Myself please read the_plan *today*');
  });

  it('answers an empty string for an empty or blank body', () => {
    expect(text('')).toBe('');
    expect(text(' \n\t ')).toBe('');
  });

  it('leaves a text of exactly 280 characters whole', () => {
    const whole = 'a'.repeat(280);
    expect(text(whole)).toBe(whole);
  });

  it('cuts a longer text to 280 characters, the last one an ellipsis', () => {
    const cut = text('a'.repeat(281));
    expect(cut).toBe(`${'a'.repeat(279)}…`);
    expect(cut).toHaveLength(280);
  });

  it('does not leave a space before the ellipsis', () => {
    const cut = text(`${'a'.repeat(278)} ${'b'.repeat(20)}`);
    expect(cut).toBe(`${'a'.repeat(278)}…`);
  });

  it('measures the length after ids became names', () => {
    const filler = 'a'.repeat(270);
    // 270 + 1 + "@Me Myself".length (10) = 281 once named.
    const cut = text(`${filler} ${SELF}`);
    expect(cut).toBe(`${filler} @Me Myse…`);
    expect(cut).toHaveLength(280);
  });
});

describe('homeMentionUserIds', () => {
  it('lists each Matrix id a message names, once', () => {
    expect(homeMentionUserIds(`${ADA} and ${BEN}, then ${ADA} again`)).toEqual([
      ADA,
      BEN,
    ]);
  });

  it('reads an id the editor wrapped or escaped', () => {
    expect(
      homeMentionUserIds(
        '<@ada:example.org> and @prod\\_privy\\_did\\_privy\\_x1:example.org',
      ),
    ).toEqual(['@ada:example.org', '@prod_privy_did_privy_x1:example.org']);
  });

  it('answers an empty list for a message that names nobody', () => {
    expect(homeMentionUserIds('nothing here')).toEqual([]);
  });
});
