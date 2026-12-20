'use client';

import { EventType, RelationType } from 'matrix-js-sdk';
import type { MatrixClient } from 'matrix-js-sdk';
import { isValidReactionKey } from '../../reactions';
import {
  CALL_AWAY_KEY,
  CALL_MOOD_CONTENT_KEY,
  CALL_MOOD_EMOJI,
  CALL_RAISE_HAND_KEY,
  CALL_RAISED_AT_CONTENT_KEY,
  CALL_REACTION_EVENT_TYPE,
  callReactionName,
  type CallMood,
} from './call-reactions';

export async function sendCallReaction(
  options: {
    client: MatrixClient;
    roomId: string;
    membershipEventId: string;
  } & ({ emoji: string; mood?: undefined } | { mood: CallMood }),
): Promise<void> {
  const emoji = options.mood ? CALL_MOOD_EMOJI[options.mood] : options.emoji;
  if (!isValidReactionKey(emoji)) {
    throw new Error('Invalid reaction key');
  }
  // Element Call's event type is not one matrix-js-sdk declares.
  const send = options.client.sendEvent.bind(options.client) as (
    roomId: string,
    type: string,
    content: Record<string, unknown>,
  ) => Promise<unknown>;
  await send(options.roomId, CALL_REACTION_EVENT_TYPE, {
    'm.relates_to': {
      rel_type: RelationType.Reference,
      event_id: options.membershipEventId,
    },
    emoji,
    name: options.mood ? 'generic' : callReactionName(emoji),
    ...(options.mood ? { [CALL_MOOD_CONTENT_KEY]: options.mood } : {}),
  });
}

async function annotateCallMembership(
  options: {
    client: MatrixClient;
    roomId: string;
    membershipEventId: string;
  },
  key: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const send = options.client.sendEvent.bind(options.client) as (
    roomId: string,
    type: string,
    content: Record<string, unknown>,
  ) => Promise<{ event_id: string }>;
  const response = await send(options.roomId, EventType.Reaction, {
    'm.relates_to': {
      rel_type: RelationType.Annotation,
      event_id: options.membershipEventId,
      key,
    },
    ...extra,
  });
  return response.event_id;
}

/**
 * Resolves to the reaction's event id, which lowering the hand redacts.
 * `raisedAt`: the server's time of the original raise, when sending it again.
 */
export function raiseCallHand(options: {
  client: MatrixClient;
  roomId: string;
  membershipEventId: string;
  raisedAt?: number;
}): Promise<string> {
  return annotateCallMembership(
    options,
    CALL_RAISE_HAND_KEY,
    options.raisedAt ? { [CALL_RAISED_AT_CONTENT_KEY]: options.raisedAt } : {},
  );
}

/** Resolves to the event id, which coming back redacts. */
export function sendCallAway(options: {
  client: MatrixClient;
  roomId: string;
  membershipEventId: string;
}): Promise<string> {
  return annotateCallMembership(options, CALL_AWAY_KEY);
}

export async function redactCallStatus(options: {
  client: MatrixClient;
  roomId: string;
  eventId: string;
}): Promise<void> {
  await options.client.redactEvent(options.roomId, options.eventId);
}
