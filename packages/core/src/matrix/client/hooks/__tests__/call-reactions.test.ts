import type { MatrixEvent } from 'matrix-js-sdk';
import { describe, expect, it } from 'vitest';
import {
  callReactionName,
  CALL_AWAY_KEY,
  CALL_RAISE_HAND_KEY,
  CALL_RAISE_HAND_NOTICE_TYPE,
  CALL_SESSION_ANCHOR_TYPE,
  isCallEphemeralRoomMessageEvent,
  orderCallRaisedHands,
  parseCallAway,
  parseCallRaisedHand,
  parseCallReaction,
} from '../call-reactions';

const ALICE = '@alice:example.org';
const BOB = '@bob:example.org';

const memberships = [
  { eventId: '$alice', userId: ALICE, deviceId: 'A' },
  { eventId: '$bob', userId: BOB, deviceId: 'B' },
];

function mockEvent(input: {
  type: string;
  content: Record<string, unknown>;
  sender?: string;
  redacted?: boolean;
}): MatrixEvent {
  return {
    getType: () => input.type,
    getSender: () => input.sender ?? ALICE,
    getTs: () => 1000,
    getId: () => '$event',
    isRedacted: () => input.redacted ?? false,
    getContent: () => input.content,
  } as MatrixEvent;
}

const hand = (target: string, key = CALL_RAISE_HAND_KEY) => ({
  type: 'm.reaction',
  content: {
    'm.relates_to': { rel_type: 'm.annotation', event_id: target, key },
  },
});

const reaction = (target: string, emoji: unknown) => ({
  type: 'io.element.call.reaction',
  content: {
    'm.relates_to': { rel_type: 'm.reference', event_id: target },
    emoji,
    name: 'thumbsup',
  },
});

describe('call reactions in Element Call’s format', () => {
  it('uses Element Call’s raised-hand key, byte for byte', () => {
    expect(Buffer.from(CALL_RAISE_HAND_KEY).toString('hex')).toBe(
      'f09f9690efb88f',
    );
  });

  it('reads a hand on the sender’s own current membership only', () => {
    expect(parseCallRaisedHand(mockEvent(hand('$alice')), memberships)).toEqual(
      {
        eventId: '$event',
        membershipEventId: '$alice',
        userId: ALICE,
        deviceId: 'A',
        raisedAt: 1000,
      },
    );
    for (const event of [
      mockEvent(hand('$bob')),
      mockEvent(hand('$replaced')),
      mockEvent(hand('$alice', '👍')),
      mockEvent({ ...hand('$alice'), redacted: true }),
    ]) {
      expect(parseCallRaisedHand(event, memberships)).toBeNull();
    }
  });

  it('reads a reaction on the sender’s own current membership only', () => {
    expect(
      parseCallReaction(mockEvent(reaction('$alice', '🎉')), memberships),
    ).toEqual({ userId: ALICE, emoji: '🎉', mood: null });
    for (const event of [
      mockEvent(reaction('$bob', '🎉')),
      mockEvent(reaction('$alice', 'not an emoji')),
      mockEvent(reaction('$alice', undefined)),
    ]) {
      expect(parseCallReaction(event, memberships)).toBeNull();
    }
  });

  const mood = (target: string, value: unknown) => ({
    type: 'io.element.call.reaction',
    content: {
      'm.relates_to': { rel_type: 'm.reference', event_id: target },
      emoji: '⚡',
      name: 'generic',
      'io.hypha.call.mood': value,
    },
  });

  it.each(['energized', 'discouraged', 'tension'])(
    'reads the %s mood',
    (value) => {
      expect(
        parseCallReaction(mockEvent(mood('$alice', value)), memberships),
      ).toEqual({ userId: ALICE, emoji: '⚡', mood: value });
    },
  );

  it.each(['jubilant', '', 3, null])(
    'reads an unknown mood (%j) as a plain emoji',
    (value) => {
      expect(
        parseCallReaction(mockEvent(mood('$alice', value)), memberships),
      ).toEqual({ userId: ALICE, emoji: '⚡', mood: null });
    },
  );

  it('rejects a mood on somebody else’s or a replaced membership', () => {
    for (const target of ['$bob', '$replaced']) {
      expect(
        parseCallReaction(mockEvent(mood(target, 'tension')), memberships),
      ).toBeNull();
    }
  });

  it('names the emojis Element Call knows and calls the rest generic', () => {
    expect(['👍', '🎉', '👏', '❤️'].map(callReactionName)).toEqual([
      'thumbsup',
      'party',
      'clapping',
      'generic',
    ]);
  });

  it('orders one hand per person on a current membership', () => {
    const entry = (
      userId: string,
      membershipEventId: string,
      raisedAt: number,
    ) => ({
      eventId: `$${raisedAt}`,
      membershipEventId,
      userId,
      deviceId: `${userId}-device`,
      raisedAt,
    });
    expect(
      orderCallRaisedHands(
        [
          entry(ALICE, '$alice', 300),
          entry(BOB, '$bob', 200),
          entry(ALICE, '$alice', 400),
          entry(BOB, '$bob-left', 100),
        ],
        memberships,
      ),
    ).toEqual([
      { userId: BOB, raisedAt: 200 },
      { userId: ALICE, raisedAt: 300 },
    ]);
  });

  it('keeps hiding the room notices older builds sent', () => {
    for (const marker of [
      CALL_SESSION_ANCHOR_TYPE,
      CALL_RAISE_HAND_NOTICE_TYPE,
    ]) {
      expect(
        isCallEphemeralRoomMessageEvent(
          mockEvent({ type: 'm.room.message', content: { [marker]: true } }),
        ),
      ).toBe(true);
    }
  });
});

describe('a hand sent again, and Away', () => {
  const resent = (raisedAt: unknown) => ({
    ...hand('$alice'),
    content: {
      ...hand('$alice').content,
      'io.hypha.call.raised_at': raisedAt,
    },
  });

  it.each([
    ['the original time', 400, 400],
    ['nothing', undefined, 1000],
    ['text', '400', 1000],
    ['zero', 0, 1000],
    ['not a number', Number.NaN, 1000],
    ['a time after the event', 5000, 1000],
  ])('takes %s as %s → raised at %s', (_, field, expected) => {
    expect(
      parseCallRaisedHand(mockEvent(resent(field)), memberships)?.raisedAt,
    ).toBe(expected);
  });

  it('reads Away on the sender’s own membership only, and not as a hand', () => {
    const away = mockEvent(hand('$alice', CALL_AWAY_KEY));
    expect(parseCallAway(away, memberships)).toEqual({
      eventId: '$event',
      membershipEventId: '$alice',
      userId: ALICE,
      deviceId: 'A',
    });
    expect(parseCallRaisedHand(away, memberships)).toBeNull();
    for (const event of [
      mockEvent(hand('$bob', CALL_AWAY_KEY)),
      mockEvent({ ...hand('$alice', CALL_AWAY_KEY), redacted: true }),
      mockEvent(hand('$alice')),
    ]) {
      expect(parseCallAway(event, memberships)).toBeNull();
    }
  });
});
