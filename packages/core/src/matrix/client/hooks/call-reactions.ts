/**
 * In-call raise hand and reactions, in Element Call's event format
 * (element-hq/element-call `src/reactions/`): both point at the sender's own
 * `m.call.member` event, so everyone in the call resolves them the same way.
 */
import { EventType, RelationType } from 'matrix-js-sdk';
import type { MatrixEvent } from 'matrix-js-sdk';
import { isValidReactionKey } from '../../reactions';

/** A reaction floating on a tile; not a timeline message. */
export const CALL_REACTION_EVENT_TYPE = 'io.element.call.reaction';
/** `m.reaction` key of a raised hand (U+1F590 U+FE0F). */
export const CALL_RAISE_HAND_KEY = '\u{1F590}\u{FE0F}';

/** Room notices older builds sent; kept so history stays hidden. */
export const CALL_SESSION_ANCHOR_TYPE = 'io.hypha.call.session_anchor.v1';
export const CALL_RAISE_HAND_NOTICE_TYPE = 'io.hypha.call.raise_hand.v1';

/** How long a mood shows on its sender's tile. */
export const CALL_MOOD_MS = 5_000;
/** How long one emoji shows on its sender's tile, and how many stack there. */
export const CALL_EMOJI_REACTION_MS = 4_500;
export const CALL_EMOJI_REACTION_MAX = 5;

/** Top-level content field that makes a call reaction a mood. */
export const CALL_MOOD_CONTENT_KEY = 'io.hypha.call.mood';

export type CallMood = 'energized' | 'discouraged' | 'tension';

/**
 * The emoji each mood is sent with: the event type requires one, and it is
 * what Element shows.
 */
export const CALL_MOOD_EMOJI: Readonly<Record<CallMood, string>> = {
  energized: '\u{26A1}',
  discouraged: '\u{1F614}',
  tension: '\u{1F624}',
};

function parseCallMood(value: unknown): CallMood | null {
  return value === 'energized' || value === 'discouraged' || value === 'tension'
    ? value
    : null;
}

/** A current call membership: what reactions point at. */
export type CallMembershipRef = {
  eventId: string;
  userId: string;
  deviceId: string;
};

export type CallRaisedHandEntry = {
  userId: string;
  raisedAt: number;
};

export type CallHandReaction = CallRaisedHandEntry & {
  eventId: string;
  membershipEventId: string;
};

/** Element Call's names for the emojis it has a sound for; others are `generic`. */
const ELEMENT_REACTION_NAMES: Readonly<Record<string, string>> = {
  '👍': 'thumbsup',
  '🎉': 'party',
  '👏': 'clapping',
  '🐶': 'dog',
  '🐱': 'cat',
  '💡': 'lightbulb',
  '🦗': 'crickets',
  '👎': 'thumbsdown',
  '😵‍💫': 'dizzy',
  '👌': 'ok',
  '🥰': 'heart',
  '😄': 'laugh',
  '🦌': 'deer',
  '🤘': 'rock',
  '👋': 'wave',
  '🥁': 'drum',
  '🛎️': 'bell',
};

export function callReactionName(emoji: string): string {
  return ELEMENT_REACTION_NAMES[emoji] ?? 'generic';
}

/** Ephemeral in-call notices that must never appear in the human chat timeline. */
export function isCallEphemeralRoomMessageEvent(event: MatrixEvent): boolean {
  if (event.getType() !== EventType.RoomMessage) return false;
  const content = event.getContent() as Record<string, unknown>;
  return (
    content[CALL_SESSION_ANCHOR_TYPE] === true ||
    content[CALL_RAISE_HAND_NOTICE_TYPE] === true
  );
}

type Relation = { rel_type?: string; event_id?: string; key?: string };

/** The membership an event points at, only if it belongs to the event's sender. */
function ownMembershipTarget(
  event: MatrixEvent,
  relationType: RelationType,
  memberships: readonly CallMembershipRef[],
): CallMembershipRef | null {
  const relates = event.getContent()?.['m.relates_to'] as Relation | undefined;
  if (relates?.rel_type !== relationType) return null;
  const sender = event.getSender();
  return (
    memberships.find(
      (m) => m.eventId === relates.event_id && m.userId === sender,
    ) ?? null
  );
}

export function parseCallRaisedHand(
  event: MatrixEvent,
  memberships: readonly CallMembershipRef[],
): CallHandReaction | null {
  if (event.getType() !== EventType.Reaction || event.isRedacted()) return null;
  const relates = event.getContent()?.['m.relates_to'] as Relation | undefined;
  if (relates?.key !== CALL_RAISE_HAND_KEY) return null;
  const target = ownMembershipTarget(
    event,
    RelationType.Annotation,
    memberships,
  );
  const eventId = event.getId();
  if (!target || !eventId) return null;
  return {
    eventId,
    membershipEventId: target.eventId,
    userId: target.userId,
    raisedAt: event.getTs(),
  };
}

export function parseCallReaction(
  event: MatrixEvent,
  memberships: readonly CallMembershipRef[],
): { userId: string; emoji: string; mood: CallMood | null } | null {
  if (event.getType() !== CALL_REACTION_EVENT_TYPE || event.isRedacted()) {
    return null;
  }
  const target = ownMembershipTarget(
    event,
    RelationType.Reference,
    memberships,
  );
  const content = event.getContent() as Record<string, unknown>;
  const emoji = content.emoji;
  if (!target || typeof emoji !== 'string' || !isValidReactionKey(emoji)) {
    return null;
  }
  return {
    userId: target.userId,
    emoji,
    /** A mood this build does not know is shown as its emoji. */
    mood: parseCallMood(content[CALL_MOOD_CONTENT_KEY]),
  };
}

/**
 * Hands on current memberships, one per person, first raised first. A hand on
 * a replaced or departed membership is not raised any more.
 */
export function orderCallRaisedHands(
  hands: Iterable<CallHandReaction>,
  memberships: readonly CallMembershipRef[],
): CallRaisedHandEntry[] {
  const current = new Set(memberships.map((m) => m.eventId));
  const byUser = new Map<string, number>();
  for (const hand of hands) {
    if (!current.has(hand.membershipEventId)) continue;
    const earlier = byUser.get(hand.userId);
    if (earlier === undefined || hand.raisedAt < earlier) {
      byUser.set(hand.userId, hand.raisedAt);
    }
  }
  return [...byUser]
    .map(([userId, raisedAt]) => ({ userId, raisedAt }))
    .sort((a, b) => a.raisedAt - b.raisedAt);
}
