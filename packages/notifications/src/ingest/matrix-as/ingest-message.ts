import { claimProcessedEvent } from './dedupe';
import { matrixIdsInText } from './parse-message-event';
import { resolveMaxEventAgeMs } from './duration';
import { resolveDirectRecipient } from './resolve-direct-room';
import { resolveRoomToSpace } from './resolve-room-to-space';
import type {
  ChatNotificationEvent,
  ParsedMessageEvent,
  ReceiverDeps,
} from './types';

/** `event_type` marker for a message whose room maps to no known space/signal. */
export const UNMAPPED_EVENT_TYPE = 'm.room.message#unmapped';
export const MESSAGE_EVENT_TYPE = 'm.room.message';

/** Clock skew tolerated between the homeserver's `origin_server_ts` and ours. */
const FUTURE_SKEW_TOLERANCE_MS = 10 * 60 * 1000;

export type IngestOutcome =
  | 'dispatched'
  | 'dispatch_failed'
  | 'duplicate'
  | 'ignored_bot'
  | 'ignored_stale'
  | 'ignored_unmapped';

type IngestDeps = Pick<
  ReceiverDeps,
  'db' | 'dispatch' | 'onSignalDiscussion' | 'onSignalRoomActivity'
> & {
  botUserIds: Set<string>;
  logger: Pick<typeof console, 'info' | 'warn' | 'error'>;
  /** Test seams; default `Date.now` and `resolveMaxEventAgeMs()`. */
  now?: () => number;
  maxEventAgeMs?: number;
};

async function syncSignalDiscussionCount(
  roomId: string,
  deps: IngestDeps,
): Promise<void> {
  if (!deps.onSignalDiscussion) return;
  try {
    await deps.onSignalDiscussion(roomId);
  } catch (error) {
    deps.logger.warn('[matrix-as] signal discussion count was not updated', {
      roomId,
      error,
    });
  }
}

/**
 * The attention maps (#2864), after the claim so a replayed event never brings back a mention the
 * person already answered. Mentioned = `m.mentions` (or pills) plus Matrix ids written in the body
 * (not in a reply's quote), without the bots. The sender stays in only when their own id is
 * written in the text (#2873): a person may flag a signal for themselves, and the store applies
 * their own response first, so the entry that remains is the one from this very message. Their id
 * in `m.mentions` or in a pill alone does not count: other clients put the author of the message
 * being replied to there, which for a reply to their own message is the sender. Never throws. The reconciler does not
 * pass the hook: it reads each room newest first, so a reply would be seen before its mention and
 * the answered mention would stay. A message only it recovers adds no attention entry.
 */
async function syncSignalRoomActivity(
  parsed: ParsedMessageEvent,
  deps: IngestDeps,
): Promise<void> {
  if (!deps.onSignalRoomActivity) return;
  const inText = matrixIdsInText(parsed.body);
  const mentioned = [
    ...new Set([...parsed.mentionedMatrixUserIds, ...inText]),
  ].filter(
    (id) =>
      !deps.botUserIds.has(id) &&
      (id !== parsed.senderMxid || inText.includes(id)),
  );
  try {
    await deps.onSignalRoomActivity({
      roomId: parsed.roomId,
      eventId: parsed.matrixEventId,
      senderMxid: parsed.senderMxid,
      mentionedMatrixUserIds: mentioned,
      occurredAt: parsed.occurredAt,
    });
  } catch (error) {
    deps.logger.warn('[matrix-as] attention was not updated', {
      roomId: parsed.roomId,
      error,
    });
  }
}

/**
 * Shared per-message pipeline used by both the live endpoint (`receiveTransaction`) and the
 * bounded reconciler. Resolve room→space (our DB only) → claim the event id
 * (insert-on-conflict-do-nothing) → hand a `ChatNotificationEvent` to `dispatch()`.
 *
 * Throws only on a durable-write failure (claim insert) — the caller turns that into a 5xx so
 * Dendrite retries. A `dispatch()` failure is swallowed (`'dispatch_failed'`): claim-before-
 * dispatch means the row is already committed and the event won't be retried (at-most-once).
 */
export async function ingestParsedMessage(
  parsed: ParsedMessageEvent,
  source: { txnId?: string },
  deps: IngestDeps,
): Promise<IngestOutcome> {
  const { db, dispatch, botUserIds, logger } = deps;

  if (botUserIds.has(parsed.senderMxid)) return 'ignored_bot';

  // Age guard, before any DB work and without recording the event: a stale event is never notified
  // (an outage replay would otherwise push hours-old messages all at once), and because the ledger
  // is pruned only well past this age, an already-recorded event whose row was pruned can never
  // slip through as a duplicate either.
  // A timestamp meaningfully in the future has a negative age and would pass a plain "too old"
  // check, then stay claimable until it aged into the window after its ledger row was pruned; only a
  // small clock skew is tolerated.
  const ageMs = (deps.now ?? Date.now)() - parsed.occurredAt;
  if (
    ageMs > (deps.maxEventAgeMs ?? resolveMaxEventAgeMs()) ||
    ageMs < -FUTURE_SKEW_TOLERANCE_MS
  ) {
    logger.info('[matrix-as] skipped stale or future-dated event', {
      matrixEventId: parsed.matrixEventId,
      ageHours: Math.round(ageMs / 3_600_000),
    });
    return 'ignored_stale';
  }

  let context = await resolveRoomToSpace(parsed.roomId, db);
  let directRecipient: string | null = null;

  if (!context) {
    // A 1:1 that is not a space or signal room is a private message. The other
    // person is treated as mentioned so the @mentions preference sends email and
    // desktop push. Larger unmapped rooms stay silent.
    directRecipient = await resolveDirectRecipient(
      parsed.roomId,
      parsed.senderMxid,
      botUserIds,
    );
    if (!directRecipient) {
      await claimProcessedEvent(
        {
          matrixEventId: parsed.matrixEventId,
          roomId: parsed.roomId,
          eventType: UNMAPPED_EVENT_TYPE,
          txnId: source.txnId ?? null,
        },
        db,
      );
      return 'ignored_unmapped';
    }
    context = { kind: 'direct' };
  }

  // Before the claim. A timeout after the ledger insert used to make the
  // retry a duplicate, and the duplicate path never repaired the count.
  // Recount is idempotent and a failure here is logged, not fatal: the
  // homeserver must still get its ACK, and the next signal event tries again.
  if (context.kind === 'signal') {
    await syncSignalDiscussionCount(parsed.roomId, deps);
  }

  const claimed = await claimProcessedEvent(
    {
      matrixEventId: parsed.matrixEventId,
      roomId: parsed.roomId,
      eventType: MESSAGE_EVENT_TYPE,
      txnId: source.txnId ?? null,
    },
    db,
  );
  if (!claimed) return 'duplicate';

  const mentionsForOthers = parsed.mentionedMatrixUserIds.filter(
    (id) => id !== parsed.senderMxid,
  );
  if (context.kind === 'signal') {
    await syncSignalRoomActivity(parsed, deps);
  }
  if (directRecipient && !mentionsForOthers.includes(directRecipient)) {
    mentionsForOthers.push(directRecipient);
  }

  const event: ChatNotificationEvent = {
    type:
      context.kind === 'direct' || mentionsForOthers.length > 0
        ? 'chat.mention'
        : 'chat.message',
    source: { kind: 'matrix', externalEventId: parsed.matrixEventId },
    roomId: parsed.roomId,
    actor: { externalUserId: parsed.senderMxid },
    context,
    payload: {
      body: parsed.body,
      mentionedMatrixUserIds: mentionsForOthers,
      occurredAt: parsed.occurredAt,
    },
  };

  try {
    await dispatch(event);
    return 'dispatched';
  } catch (error) {
    logger.error('[matrix-as] dispatch() failed for a claimed event', {
      matrixEventId: parsed.matrixEventId,
      roomId: parsed.roomId,
      error,
    });
    return 'dispatch_failed';
  }
}
