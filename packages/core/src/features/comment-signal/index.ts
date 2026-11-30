import 'server-only';

import { createHash } from 'node:crypto';
import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  MatrixRequestError,
  joinPersonToRoom,
  openPersonMatrix,
  type RoomSession,
} from '../../data-access/person-matrix';
import { findSignalRoom } from '../../data-access/signal-discussions';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  DUPLICATE_WINDOW_MS,
  normaliseForDuplicate,
  requireWriteClient,
  signalCommentRateKey,
  type WriteRateLimiter,
} from '../write-guards';
import { SIGNALS_WRITE_SCOPE } from '../create-signal/scope';
import {
  isVisibleMessage,
  projectDiscussion,
  readRoomMessage,
} from '../signal-discussion/messages';
import {
  botRoomAccess,
  checkRoomBinding,
  discussionUnavailable,
  personRoomAccess,
} from '../signal-discussion/room-access';

export const COMMENT_MAX_LENGTH = 4000;
/** How many recent room messages the duplicate check looks at. */
const RECENT_MESSAGES = 100;

/** Neutral mark on the event that it came through an AI client; the app shows nothing for it. */
export const COMMENT_ORIGIN_FIELD = 'org.hypha.origin';

const commentSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    signalSlug: z.string().trim().min(1).max(255),
    text: z.string().trim().min(1).max(COMMENT_MAX_LENGTH),
    replyTo: z.string().trim().min(1).max(255).optional(),
  })
  .strict();

export type CommentSignalInput = z.input<typeof commentSchema>;

const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  signalSlug: 'The signal slug is required.',
  text: `The text must be 1 to ${COMMENT_MAX_LENGTH} characters.`,
  replyTo: 'The message to reply to must be a message of this discussion.',
};

export type CommentedSignal = {
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  /** For the audit line only; not shown to a client. */
  signalId: number;
  spaceSlug: string;
  signalSlug: string;
  messageId: string;
  /** True when nothing was sent: the person already wrote exactly this a moment ago. */
  duplicate: boolean;
  /** True when this call added the person to the discussion. */
  joined: boolean;
};

export type CommentSignalDeps = {
  rateLimiter: WriteRateLimiter;
  /** The Matrix environment of this deployment (`matrix_user_links.environment`). */
  environment: string | null;
  /** Test seam for the membership chain read. */
  readMembership?: WriteAccessDeps['readMembership'];
  now?: () => number;
};

/**
 * The same comment on the same state of the room gets the same id, so the homeserver answers two
 * parallel identical sends with one message. A later identical call finds the first message
 * instead (see the duplicate check).
 */
function transactionId(parts: {
  personId: number;
  signalId: number;
  text: string;
  replyTo: string | null;
  newest: string | null;
}): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        parts.personId,
        parts.signalId,
        parts.text,
        parts.replyTo,
        parts.newest,
      ]),
    )
    .digest('hex');
  return `hypha.mcp.${digest.slice(0, 40)}`;
}

async function isReplyable(
  session: RoomSession,
  roomId: string,
  recent: readonly unknown[],
  eventId: string,
): Promise<boolean> {
  const event =
    recent.find((e) => readRoomMessage(e)?.id === eventId) ??
    (await session.event(roomId, eventId));
  const message = readRoomMessage(event);
  return (
    message !== null && message.id === eventId && isVisibleMessage(message)
  );
}

/**
 * Feature function "comment on a signal" for a person acting through an AI client (#2610 batch 3):
 * one message in the signal's discussion, sent as the person with their own Matrix account. In
 * order: the client and origin, the input, the space, the write rule, the signal in that space (not
 * archived, with a discussion), the room, the reply target, one comment from the person's budget,
 * the duplicate check, then the join when the person is not in the discussion yet, and the send.
 * A refused call adds nobody to a room and sends nothing. The message carries no mentions, and
 * Hypha counts and notifies it as it does a comment made in the app.
 */
export async function commentSignal(
  input: CommentSignalInput,
  ctx: WriteCtx,
  {
    rateLimiter,
    environment,
    readMembership,
    now = Date.now,
  }: CommentSignalDeps,
): Promise<{ ok: true; data: CommentedSignal } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const caller = ctx.actor;
  if (caller.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }

  const parsed = commentSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.', {
      field,
    });
  }
  const { spaceSlug, signalSlug, text } = parsed.data;
  const replyTo = parsed.data.replyTo ?? null;

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!space) return failure('not_found', 'Space not found');
  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: SIGNALS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  const signal = await findSignalRoom(ctx, {
    spaceId: space.id,
    slug: signalSlug,
  });
  if (!signal || signal.slug !== signalSlug) {
    return failure('not_found', 'Signal not found');
  }
  if (signal.archived) {
    return failure('archived', 'This signal is archived.');
  }
  if (!signal.roomId) return discussionUnavailable('no_room');
  const roomId = signal.roomId;

  const done = (
    messageId: string,
    flags: { duplicate: boolean; joined: boolean },
  ): { ok: true; data: CommentedSignal } => ({
    ok: true,
    data: {
      spaceId: space.id,
      signalId: signal.id,
      spaceSlug: space.slug,
      signalSlug: signal.slug,
      messageId,
      ...flags,
    },
  });

  let sending = false;
  try {
    const bound = await checkRoomBinding(ctx, roomId);
    if (!bound.ok) return bound;

    // Lookup by the account id until #2809.
    const person = await openPersonMatrix(ctx, {
      sub: caller.person.sub,
      environment,
    });
    if (person.session.kind !== 'ok') {
      return discussionUnavailable('not_linked');
    }
    const me = person.session;

    const own = await personRoomAccess(person, roomId);
    if (own && 'ok' in own) return own;
    let bot: RoomSession | null = null;
    if (!own) {
      const access = await botRoomAccess(person, roomId);
      if ('ok' in access) return access;
      bot = access.session;
    }
    // Before the join the person cannot read the room; the bot looks for them.
    const reader = bot ?? me.session;

    const recent = await reader.messages(roomId, { limit: RECENT_MESSAGES });
    if (
      replyTo !== null &&
      !(await isReplyable(reader, roomId, recent.chunk, replyTo))
    ) {
      return failure('invalid_input', FIELD_RULES.replyTo, {
        field: 'replyTo',
      });
    }

    // After the access checks, so a refused call spends nothing; a duplicate still counts.
    const slot = await rateLimiter.take(signalCommentRateKey(who.personId));
    if (!slot.ok) {
      return failure('rate_limited', 'Too many comments.', {
        retryAfterSeconds: slot.retryAfterSeconds,
      });
    }

    const { messages, order } = projectDiscussion(recent.chunk);
    const wanted = normaliseForDuplicate(text);
    const earlier = messages.find(
      (m) =>
        m.sender === me.matrixUserId &&
        m.replyTo === replyTo &&
        now() - m.sentAt.getTime() < DUPLICATE_WINDOW_MS &&
        normaliseForDuplicate(m.body) === wanted,
    );
    if (earlier) return done(earlier.id, { duplicate: true, joined: false });

    if (bot) {
      const joined = await joinPersonToRoom({
        roomId,
        matrixUserId: me.matrixUserId,
        bot,
      });
      if (!joined) return discussionUnavailable('not_joined');
    }

    sending = true;
    const messageId = await me.session.send(
      roomId,
      transactionId({
        personId: who.personId,
        signalId: signal.id,
        text,
        replyTo,
        newest: order[0] ?? null,
      }),
      {
        msgtype: 'm.text',
        body: text,
        // Says that the message mentions nobody, whatever the text contains.
        'm.mentions': {},
        ...(replyTo !== null
          ? { 'm.relates_to': { 'm.in_reply_to': { event_id: replyTo } } }
          : {}),
        [COMMENT_ORIGIN_FIELD]: { kind: 'mcp_client' },
      },
    );
    return done(messageId, { duplicate: false, joined: bot !== null });
  } catch (error) {
    // The name and status only: an error here may carry ids or text.
    const status = error instanceof MatrixRequestError ? error.status : null;
    console.error('[features] comment signal failed', {
      spaceId: space.id,
      signalId: signal.id,
      error: error instanceof Error ? error.name : 'unknown',
      status,
      sending,
    });
    if (error instanceof MatrixRequestError && error.status === 429) {
      return failure('rate_limited', 'Too many comments.', {
        ...(error.retryAfterMs !== null
          ? {
              retryAfterSeconds: Math.max(
                1,
                Math.ceil(error.retryAfterMs / 1000),
              ),
            }
          : {}),
      });
    }
    if (sending) {
      if (status === 401) return discussionUnavailable('not_linked');
      if (status === 403) return discussionUnavailable('not_joined');
      // No clear refusal: the homeserver may have stored the message.
      return discussionUnavailable('send_unknown');
    }
    return failure(
      'access_check_failed',
      'The discussion could not be reached right now.',
    );
  }
}
