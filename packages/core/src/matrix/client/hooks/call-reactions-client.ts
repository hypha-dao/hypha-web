'use client';

import { EventType, RelationType } from 'matrix-js-sdk';
import type { MatrixClient } from 'matrix-js-sdk';
import { isValidReactionKey } from '../../reactions';
import {
  CALL_MOOD_CONTENT_KEY,
  CALL_MOOD_EMOJI,
  CALL_RAISE_HAND_KEY,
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

/** Resolves to the reaction's event id, which lowering the hand redacts. */
export async function raiseCallHand(options: {
  client: MatrixClient;
  roomId: string;
  membershipEventId: string;
}): Promise<string> {
  const response = await options.client.sendEvent(
    options.roomId,
    EventType.Reaction,
    {
      'm.relates_to': {
        rel_type: RelationType.Annotation,
        event_id: options.membershipEventId,
        key: CALL_RAISE_HAND_KEY,
      },
    },
  );
  return response.event_id;
}

export async function lowerCallHand(options: {
  client: MatrixClient;
  roomId: string;
  eventId: string;
}): Promise<void> {
  await options.client.redactEvent(options.roomId, options.eventId);
}
