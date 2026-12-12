import 'server-only';

import { createHash } from 'node:crypto';
import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  MatrixRequestError,
  joinPersonToRoom,
  openPersonMatrix,
  type PersonMatrix,
  type RoomSession,
} from '../../data-access/person-matrix';
import {
  findPersonMatrixAccount,
  findSignalRoom,
} from '../../data-access/signal-discussions';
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
import {
  buildRichReplyPlainBody,
  truncateForPreview,
} from '../../matrix/rich-reply';
import { SIGNALS_WRITE_SCOPE } from '../create-signal/scope';
import {
  MENTION_RULE,
  addPeopleToRoom,
  mentionLine,
  mentionSchema,
  mentionsField,
  resolveMentionTargets,
  splitMentionLine,
  type MentionOutcome,
  type MentionTarget,
} from '../mention-people';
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
import {
  ensureSignalRoom,
  type KeepAlive,
} from '../signal-discussion/ensure-room';

export const COMMENT_MAX_LENGTH = 4000;
/** Recent messages read for the reply target and the state of the room. */
const RECENT_MESSAGES = 100;
/** The person's own messages, for the duplicate check: page size asked for, and requests at most. */
const OWN_MESSAGES = 500;
const OWN_PAGES_MAX = 3;

/** Neutral mark on the event that it came through an AI client; the app shows nothing for it. */
export const COMMENT_ORIGIN_FIELD = 'org.hypha.origin';

const commentSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    signalSlug: z.string().trim().min(1).max(255),
    text: z.string().trim().min(1).max(COMMENT_MAX_LENGTH),
    replyTo: z.string().trim().min(1).max(255).optional(),
    mention: mentionSchema,
  })
  .strict();

export type CommentSignalInput = z.input<typeof commentSchema>;

const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  signalSlug: 'The signal slug is required.',
  text: `The text must be 1 to ${COMMENT_MAX_LENGTH} characters.`,
  replyTo: 'The message to reply to must be a message of this discussion.',
  mention: MENTION_RULE,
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
  /** True when this call started the discussion (the signal had none). */
  started: boolean;
  /** Absent when no one was named. Who the comment mentions and who it could not (names only). */
  mention?: MentionOutcome;
};

/** A refused or failed comment; a discussion it already started is named for the audit line. */
export type CommentFailure = Failure & {
  /** For the audit line only; not shown to a client. */
  startedDiscussion?: { spaceId: number; signalId: number };
};

export type CommentSignalDeps = {
  rateLimiter: WriteRateLimiter;
  /** The Matrix environment of this deployment (`matrix_user_links.environment`). */
  environment: string | null;
  /** Lets the rights of a room this comment starts be set after the response. */
  keepAlive?: KeepAlive;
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

/**
 * The person's own recent messages. The homeserver may give fewer than asked for, even none, with
 * more to follow, so `end` is followed within a fixed number of requests. What lies beyond them is
 * not looked at and never refuses a comment.
 */
async function readOwnMessages(
  session: RoomSession,
  roomId: string,
  sender: string,
): Promise<unknown[]> {
  const events: unknown[] = [];
  let from: string | undefined;
  for (let page = 0; page < OWN_PAGES_MAX; page += 1) {
    const batch = await session.messages(roomId, {
      limit: OWN_MESSAGES,
      senders: [sender],
      ...(from !== undefined ? { from } : {}),
    });
    events.push(...batch.chunk);
    if (!batch.end || batch.end === from) break;
    from = batch.end;
  }
  return events;
}

/** The message to reply to; null when it is not one of this discussion any more. */
async function findReplyTarget(
  session: RoomSession,
  roomId: string,
  recent: readonly unknown[],
  eventId: string,
): Promise<{ sender: string; body: string } | null> {
  const event =
    recent.find((e) => readRoomMessage(e)?.id === eventId) ??
    (await session.event(roomId, eventId));
  const message = readRoomMessage(event);
  if (!message || message.id !== eventId || !isVisibleMessage(message)) {
    return null;
  }
  // With its edits, when they are among the recent messages.
  const shown = projectDiscussion([...recent, event]).messages.find(
    (m) => m.id === eventId,
  );
  return { sender: message.sender, body: shown?.body ?? '' };
}

/**
 * Feature function "comment on a signal" for a person acting through an AI client (#2610 batch 3):
 * one message in the signal's discussion, sent as the person with their own Matrix account. In
 * order: the client and origin, the input, the space, the write rule, the signal in that space (not
 * archived, with a discussion), the room, the reply target, one comment from the person's budget,
 * the duplicate check, then the join when the person is not in the discussion yet, and the send.
 * A call refused before the join adds nobody to a room; one the homeserver refuses after it leaves
 * the person in the discussion with nothing sent (`send_refused`). People named in `mention` (checked
 * before anything is done) are added to the discussion and mentioned as the app's composer does: their
 * Matrix ids open the text and `m.mentions` names them. Hypha counts and notifies the comment as it does
 * one made in the app.
 */
export async function commentSignal(
  input: CommentSignalInput,
  ctx: WriteCtx,
  deps: CommentSignalDeps,
): Promise<{ ok: true; data: CommentedSignal } | CommentFailure> {
  const progress: CommentProgress = { started: null };
  const result = await postComment(input, ctx, deps, progress);
  return result.ok || !progress.started
    ? result
    : { ...result, startedDiscussion: progress.started };
}

/** What a call did so far that outlives its failure. */
type CommentProgress = {
  started: { spaceId: number; signalId: number } | null;
};

async function postComment(
  input: CommentSignalInput,
  ctx: WriteCtx,
  {
    rateLimiter,
    environment,
    keepAlive,
    readMembership,
    now = Date.now,
  }: CommentSignalDeps,
  progress: CommentProgress,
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
  // A signal without a discussion yet gets one below; there is nothing to reply to in it.
  if (!signal.roomId && replyTo !== null) {
    return failure('invalid_input', FIELD_RULES.replyTo, { field: 'replyTo' });
  }

  // The named people are checked before anything is done, so a wrong handle refuses the whole call.
  let targets: MentionTarget[] = [];
  if (parsed.data.mention && parsed.data.mention.length > 0) {
    const resolved = await resolveMentionTargets(ctx, {
      web3SpaceId: space.web3SpaceId,
      slugs: parsed.data.mention,
      environment,
    });
    if (!resolved.ok) return resolved;
    targets = resolved.targets;
  }
  // The text as it would be written for everyone who has a chat account: for the duplicate check.
  const intendedIds = targets.flatMap((t) =>
    t.matrixUserId ? [t.matrixUserId] : [],
  );
  const withIds = (ids: readonly string[]) =>
    ids.length > 0 ? `${mentionLine(ids)}\n\n${text}` : text;
  let mention: MentionOutcome | undefined;

  let started = false;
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
      started,
      ...(mention ? { mention } : {}),
    },
  });

  let sending = false;
  let slotTaken = false;
  const takeSlot = async (): Promise<Failure | null> => {
    if (slotTaken) return null;
    const slot = await rateLimiter.take(
      signalCommentRateKey(ctx.channelId, who.personId),
    );
    if (!slot.ok) {
      return failure('rate_limited', 'Too many comments.', {
        retryAfterSeconds: slot.retryAfterSeconds,
      });
    }
    slotTaken = true;
    return null;
  };
  try {
    let roomId = signal.roomId;
    // Set when this call starts the discussion: the bot of the new, still empty room.
    let newRoomBot: RoomSession | null = null;
    let person: PersonMatrix | null = null;
    if (!roomId) {
      // The first comment starts the discussion (#2610 batch 4a), after every check and the
      // rate limit, so a refused comment starts nothing. The person must be able to send.
      person = await openPersonMatrix(ctx, {
        personId: who.personId,
        environment,
      });
      if (person.session.kind !== 'ok') {
        return discussionUnavailable('not_linked', person.session.why);
      }
      const limited = await takeSlot();
      if (limited) return limited;
      // Full rights for the signal's creator, whoever starts the discussion, as in the app
      // (#2837). A lookup that fails starts no room.
      const creatorId = signal.creatorId;
      const admin =
        creatorId === who.personId
          ? person.session.matrixUserId
          : creatorId === null
          ? null
          : findPersonMatrixAccount(ctx, {
              personId: creatorId,
              environment,
            });
      const room = await ensureSignalRoom(ctx, {
        signal: { id: signal.id, title: signal.title },
        spaceId: space.id,
        admin,
        ...(keepAlive ? { keepAlive } : {}),
      });
      if (room.kind !== 'ready') {
        return discussionUnavailable('not_started', 'not_started');
      }
      roomId = room.roomId;
      newRoomBot = room.bot;
      started = newRoomBot !== null;
      if (started) {
        progress.started = { spaceId: space.id, signalId: signal.id };
      }
    }

    const bound = await checkRoomBinding(ctx, {
      roomId,
      signalId: signal.id,
    });
    if (!bound.ok) return bound;

    person ??= await openPersonMatrix(ctx, {
      personId: who.personId,
      environment,
    });
    if (person.session.kind !== 'ok') {
      return discussionUnavailable('not_linked', person.session.why);
    }
    const me = person.session;

    // A room this call created holds nobody and no message: nothing to check or read in it.
    let bot: RoomSession | null = newRoomBot;
    let recent: unknown[] = [];
    let ownMessages: unknown[] = [];
    if (!newRoomBot) {
      const own = await personRoomAccess(person, roomId);
      if (own && 'ok' in own) return own;
      if (!own) {
        const access = await botRoomAccess(person, roomId);
        if ('ok' in access) return access;
        bot = access.session;
      }
      // Before the join the person cannot read the room; the bot looks for them.
      const reader = bot ?? me.session;

      // The person's own messages come from a filtered read, so a busy discussion does not hide
      // them. If the homeserver ignored the filter, the sender check below still holds.
      const [page, mine] = await Promise.all([
        reader.messages(roomId, { limit: RECENT_MESSAGES }),
        readOwnMessages(reader, roomId, me.matrixUserId),
      ]);
      recent = page.chunk;
      ownMessages = mine;
    }
    let quoted: { sender: string; body: string } | null = null;
    if (replyTo !== null) {
      quoted = await findReplyTarget(
        bot ?? me.session,
        roomId,
        recent,
        replyTo,
      );
      if (!quoted) {
        return failure('invalid_input', FIELD_RULES.replyTo, {
          field: 'replyTo',
        });
      }
    }

    // After the checks above, so a call they refuse spends nothing. From here a slot is spent, also
    // for a duplicate and when the join or the send fails. A call that started the discussion
    // already took its slot.
    const limited = await takeSlot();
    if (limited) return limited;

    const { order } = projectDiscussion(recent);
    const { messages } = projectDiscussion([...recent, ...ownMessages]);
    const wanted = normaliseForDuplicate(text);
    // The same text counts as sent before when the earlier message mentioned some of the people
    // named now, in any order (a person who could not be added was left out of it), and nobody
    // else; with nobody named, only a message that mentioned nobody. Other people: a new comment.
    const sameMention = (body: string) => {
      // Nobody named: the text is compared as written, even when it starts with an id of its own.
      if (intendedIds.length === 0) {
        return normaliseForDuplicate(body) === wanted;
      }
      const sent = splitMentionLine(body);
      return (
        normaliseForDuplicate(sent.text) === wanted &&
        sent.ids.every((id) => intendedIds.includes(id)) &&
        (intendedIds.length === 0) === (sent.ids.length === 0)
      );
    };
    const earlier = messages.find(
      (m) =>
        m.sender === me.matrixUserId &&
        m.replyTo === replyTo &&
        now() - m.sentAt.getTime() < DUPLICATE_WINDOW_MS &&
        sameMention(m.body),
    );
    if (earlier) {
      if (targets.length > 0) {
        // Nothing was sent now: the earlier message stands as it was, so only the people it
        // named count as mentioned; a person with an account it left out was not tagged.
        const sentIds = splitMentionLine(earlier.body).ids;
        mention = {
          mentioned: targets
            .filter((t) => t.matrixUserId && sentIds.includes(t.matrixUserId))
            .map((t) => t.name),
          notMentioned: targets
            .filter((t) => !t.matrixUserId || !sentIds.includes(t.matrixUserId))
            .map((t) => ({
              name: t.name,
              reason: t.matrixUserId
                ? ('not_added' as const)
                : ('no_chat_account' as const),
            })),
        };
      }
      return done(earlier.id, { duplicate: true, joined: false });
    }

    if (bot) {
      const joined = await joinPersonToRoom({
        roomId,
        matrixUserId: me.matrixUserId,
        bot,
      });
      if (!joined) return discussionUnavailable('not_joined', 'join_failed');
    }

    // The named people join the discussion first, as in the app's composer, so they can see the
    // comment; one that cannot be added is left out of the mentions and named in the answer, and
    // the comment still goes.
    const notMentioned: MentionOutcome['notMentioned'] = [];
    const mentioned: MentionTarget[] = [];
    if (targets.length > 0) {
      for (const t of targets) {
        if (!t.matrixUserId) {
          notMentioned.push({ name: t.name, reason: 'no_chat_account' });
        }
      }
      const withAccount = targets.filter((t) => t.matrixUserId);
      const others = withAccount.filter(
        (t) => t.matrixUserId !== me.matrixUserId,
      );
      const { added } = await addPeopleToRoom({
        roomId,
        matrixUserIds: others.map((t) => t.matrixUserId as string),
        bot,
      });
      for (const t of withAccount) {
        if (
          t.matrixUserId === me.matrixUserId ||
          added.includes(t.matrixUserId ?? '')
        ) {
          mentioned.push(t);
        } else {
          notMentioned.push({ name: t.name, reason: 'not_added' });
        }
      }
    }
    const mentionedIds = mentioned.map((t) => t.matrixUserId as string);
    const wireText = withIds(mentionedIds);

    sending = true;
    const messageId = await me.session.send(
      roomId,
      transactionId({
        personId: who.personId,
        signalId: signal.id,
        text: wireText,
        replyTo,
        newest: order[0] ?? null,
      }),
      {
        msgtype: 'm.text',
        // A reply carries the quote the app's own replies carry: the app drops that block and shows
        // the rest, so a quote the person wrote stays.
        body: quoted
          ? buildRichReplyPlainBody(
              quoted.sender,
              truncateForPreview(quoted.body),
              wireText,
            )
          : wireText,
        // The people named, and nobody else, whatever else the text contains.
        ...mentionsField(mentionedIds),
        ...(replyTo !== null
          ? { 'm.relates_to': { 'm.in_reply_to': { event_id: replyTo } } }
          : {}),
        [COMMENT_ORIGIN_FIELD]: { kind: 'mcp_client' },
      },
    );
    if (targets.length > 0) {
      mention = { mentioned: mentioned.map((t) => t.name), notMentioned };
    }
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
      if (status === 401) {
        return discussionUnavailable('not_linked', 'session_failed');
      }
      if (status === 403) {
        return discussionUnavailable('send_refused', 'send_refused');
      }
      // No clear refusal: the homeserver may have stored the message.
      return discussionUnavailable('send_unknown', 'send_unknown');
    }
    return failure(
      'access_check_failed',
      'The discussion could not be reached right now.',
    );
  }
}
