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
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import {
  getSpaceContextSection,
  setSpaceContextSectionChatRoom,
  syncSpaceContextProposalStatuses,
} from '../../data-access/space-context';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  DUPLICATE_WINDOW_MS,
  compassCommentRateKey,
  normaliseForDuplicate,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import { COMMENT_MAX_LENGTH, COMMENT_ORIGIN_FIELD } from '../comment-signal';
import { projectDiscussion } from '../signal-discussion/messages';
import { discussionUnavailable } from '../signal-discussion/room-access';
import { COMPASS_WRITE_SCOPE } from '../create-compass-section/scope';
import { spaceContextSectionKeySchema } from '../../space-context/validation';
import type { KeepAlive } from '../signal-discussion/ensure-room';
import { ensureContextSectionRoom } from './ensure-room';
import {
  botContextRoomAccess,
  checkContextRoomBinding,
  personContextRoomAccess,
} from './room-access';

const RECENT_MESSAGES = 100;
const OWN_MESSAGES = 500;
const OWN_PAGES_MAX = 3;

const commentSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    sectionKey: spaceContextSectionKeySchema,
    text: z.string().trim().min(1).max(COMMENT_MAX_LENGTH),
  })
  .strict();

export type CommentCompassSectionInput = z.input<typeof commentSchema>;

export type CommentedCompassSection = {
  spaceId: number;
  sectionId: number;
  spaceSlug: string;
  sectionKey: string;
  messageId: string;
  duplicate: boolean;
  joined: boolean;
  started: boolean;
};

export type CompassCommentFailure = Failure & {
  startedDiscussion?: { spaceId: number; sectionId: number };
};

export type CommentCompassSectionDeps = {
  rateLimiter: WriteRateLimiter;
  environment: string | null;
  keepAlive?: KeepAlive;
  readMembership?: WriteAccessDeps['readMembership'];
  now?: () => number;
};

function transactionId(parts: {
  personId: number;
  sectionId: number;
  text: string;
  newest: string | null;
}): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        parts.personId,
        parts.sectionId,
        parts.text,
        parts.newest,
      ]),
    )
    .digest('hex');
  return `hypha.mcp.compass.${digest.slice(0, 40)}`;
}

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

/**
 * Feature function "comment on a Compass section" for a person acting through an AI client:
 * one message in the section's discussion, sent as the person with their own Matrix account.
 * A section without a discussion yet gets one. Same membership rule as the Compass UI.
 */
export async function commentCompassSection(
  input: CommentCompassSectionInput,
  ctx: WriteCtx,
  deps: CommentCompassSectionDeps,
): Promise<
  { ok: true; data: CommentedCompassSection } | CompassCommentFailure
> {
  const progress: { started: { spaceId: number; sectionId: number } | null } = {
    started: null,
  };
  const result = await postComment(input, ctx, deps, progress);
  return result.ok || !progress.started
    ? result
    : { ...result, startedDiscussion: progress.started };
}

async function postComment(
  input: CommentCompassSectionInput,
  ctx: WriteCtx,
  {
    rateLimiter,
    environment,
    keepAlive,
    readMembership,
    now = Date.now,
  }: CommentCompassSectionDeps,
  progress: { started: { spaceId: number; sectionId: number } | null },
): Promise<{ ok: true; data: CommentedCompassSection } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const caller = ctx.actor;
  if (caller.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }

  const parsed = commentSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure(
      'invalid_input',
      field === 'text'
        ? `The text must be 1 to ${COMMENT_MAX_LENGTH} characters.`
        : field === 'sectionKey'
        ? 'Unknown section.'
        : 'Invalid input.',
      { field },
    );
  }
  const { spaceSlug, sectionKey, text } = parsed.data;

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!space) return failure('not_found', 'Space not found');
  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: COMPASS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  await syncSpaceContextProposalStatuses(ctx, { spaceSlug });
  const detail = await getSpaceContextSection(ctx, { spaceSlug, sectionKey });
  if (!detail) return failure('not_found', 'Not found');
  const section = detail.section;

  let started = false;
  const done = (
    messageId: string,
    flags: { duplicate: boolean; joined: boolean },
  ): { ok: true; data: CommentedCompassSection } => ({
    ok: true,
    data: {
      spaceId: space.id,
      sectionId: section.id,
      spaceSlug: space.slug,
      sectionKey: section.sectionKey,
      messageId,
      ...flags,
      started,
    },
  });

  let sending = false;
  let slotTaken = false;
  const takeSlot = async (): Promise<Failure | null> => {
    if (slotTaken) return null;
    const slot = await rateLimiter.take(
      compassCommentRateKey(ctx.channelId, who.personId),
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
    let roomId = section.chatRoomId;
    let newRoomBot: RoomSession | null = null;
    let person: PersonMatrix | null = null;
    if (!roomId) {
      person = await openPersonMatrix(ctx, {
        personId: who.personId,
        environment,
      });
      if (person.session.kind !== 'ok') {
        return discussionUnavailable('not_linked', person.session.why);
      }
      const limited = await takeSlot();
      if (limited) return limited;
      const room = await ensureContextSectionRoom(ctx, {
        spaceSlug,
        sectionKey: section.sectionKey,
        title: section.title,
        admin: person.session.matrixUserId,
        ...(keepAlive ? { keepAlive } : {}),
      });
      if (room.kind !== 'ready') {
        return discussionUnavailable('not_started', 'not_started');
      }
      roomId = room.roomId;
      newRoomBot = room.bot;
      started = newRoomBot !== null;
      if (started) {
        progress.started = { spaceId: space.id, sectionId: section.id };
      }
    }

    const bound = await checkContextRoomBinding(ctx, {
      roomId,
      sectionId: section.id,
      proposalDocumentId: section.proposalDocumentId,
      ratifiedDocumentId: section.ratifiedDocumentId,
    });
    if (!bound.ok) return bound;

    if (!started) {
      const kept = await setSpaceContextSectionChatRoom(ctx, {
        spaceSlug,
        sectionKey: section.sectionKey,
        chatRoomId: roomId,
      });
      if (kept) roomId = kept;
    }

    person ??= await openPersonMatrix(ctx, {
      personId: who.personId,
      environment,
    });
    if (person.session.kind !== 'ok') {
      return discussionUnavailable('not_linked', person.session.why);
    }
    const me = person.session;

    let bot: RoomSession | null = newRoomBot;
    let recent: unknown[] = [];
    let ownMessages: unknown[] = [];
    if (!newRoomBot) {
      const own = await personContextRoomAccess(person, roomId);
      if (own && 'ok' in own) return own;
      if (!own) {
        const access = await botContextRoomAccess(person, roomId);
        if ('ok' in access) return access;
        bot = access.session;
      }
      const reader = bot ?? me.session;
      const [page, mine] = await Promise.all([
        reader.messages(roomId, { limit: RECENT_MESSAGES }),
        readOwnMessages(reader, roomId, me.matrixUserId),
      ]);
      recent = page.chunk;
      ownMessages = mine;
    }

    const limited = await takeSlot();
    if (limited) return limited;

    const { order } = projectDiscussion(recent);
    const { messages } = projectDiscussion([...recent, ...ownMessages]);
    const wanted = normaliseForDuplicate(text);
    const earlier = messages.find(
      (m) =>
        m.sender === me.matrixUserId &&
        now() - m.sentAt.getTime() < DUPLICATE_WINDOW_MS &&
        normaliseForDuplicate(m.body) === wanted,
    );
    if (earlier) {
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

    sending = true;
    const messageId = await me.session.send(
      roomId,
      transactionId({
        personId: who.personId,
        sectionId: section.id,
        text,
        newest: order[0] ?? null,
      }),
      {
        msgtype: 'm.text',
        body: text,
        [COMMENT_ORIGIN_FIELD]: { kind: 'mcp_client' },
      },
    );
    return done(messageId, { duplicate: false, joined: bot !== null });
  } catch (error) {
    const status = error instanceof MatrixRequestError ? error.status : null;
    console.error('[features] comment Compass section failed', {
      spaceId: space.id,
      sectionId: section.id,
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
      return discussionUnavailable('send_unknown', 'send_unknown');
    }
    return failure(
      'access_check_failed',
      'The discussion could not be reached right now.',
    );
  }
}
