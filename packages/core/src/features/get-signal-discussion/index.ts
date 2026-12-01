import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import {
  openPersonMatrix,
  type RoomSession,
} from '../../data-access/person-matrix';
import {
  findSignalRoom,
  selectMatrixAccountNames,
} from '../../data-access/signal-discussions';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { readMemberAndDelegate } from '../../access/chain-reads';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import { isHyphaBotMatrixIdentity } from '../../matrix/matrix-member-display';
import {
  mentionedAccounts,
  projectDiscussion,
  withoutMatrixIds,
  type AttachmentCounts,
} from '../signal-discussion/messages';
import {
  botRoomAccess,
  checkRoomBinding,
  discussionUnavailable,
  personRoomAccess,
  type RoomAccess,
} from '../signal-discussion/room-access';

export const DISCUSSION_PAGE_MAX = 50;
/** At most this many room messages are read per call (edits and deleted ones included). */
export const DISCUSSION_READ_MAX = 1000;
const ROOM_PAGE = 250;
const ROOM_PAGES_MAX = 8;

export type GetSignalDiscussionInput = {
  spaceSlug: string;
  signalSlug: string;
  /** The id of the last message of the previous page. */
  after?: string;
  pageSize: number;
};

export type DiscussionItem = {
  id: string;
  /** Profile name; null when unknown. Never a Matrix id, a wallet or a person id. */
  authorName: string | null;
  authorKind: 'person' | 'hypha' | 'unknown';
  isMine: boolean;
  sentAt: Date;
  edited: boolean;
  replyTo: string | null;
  text: string;
  attachments: AttachmentCounts;
};

export type SignalDiscussion = {
  signalSlug: string;
  spaceSlug: string;
  archived: boolean;
  /** False until someone opens the discussion in Hypha. */
  hasDiscussion: boolean;
  /** True when the person takes part in it (reads as themselves); false for a preview. */
  participant: boolean;
  items: DiscussionItem[];
  /** Pass as `after` for the next (older) page; null on the last one. */
  nextAfter: string | null;
  /** True when older messages exist beyond what one read covers. */
  truncated: boolean;
  asOf: string;
};

export type GetSignalDiscussionDeps = {
  /** The Matrix environment of this deployment (`matrix_user_links.environment`). */
  environment: string | null;
  /** Test seam for the membership chain read. */
  readMembership?: typeof readMemberAndDelegate;
};

/** The room's messages, newest first, up to `DISCUSSION_READ_MAX`. */
async function readRoom(
  session: RoomSession,
  roomId: string,
): Promise<{ events: unknown[]; truncated: boolean }> {
  const events: unknown[] = [];
  const tokens = new Set<string>();
  let from: string | undefined;
  for (let page = 0; page < ROOM_PAGES_MAX; page += 1) {
    const batch = await session.messages(roomId, {
      limit: ROOM_PAGE,
      ...(from !== undefined ? { from } : {}),
    });
    events.push(...batch.chunk);
    if (!batch.end) {
      return {
        events: events.slice(0, DISCUSSION_READ_MAX),
        truncated: events.length > DISCUSSION_READ_MAX,
      };
    }
    if (tokens.has(batch.end) || events.length >= DISCUSSION_READ_MAX) break;
    tokens.add(batch.end);
    from = batch.end;
  }
  return { events: events.slice(0, DISCUSSION_READ_MAX), truncated: true };
}

/**
 * Feature function "read a signal's discussion" (#2610 batch 3). In order: the space and its read
 * rule (as `getSignal`), the signal in that space, the room's binding, then the room. A person who
 * takes part reads as themselves. A person who does not, and who is a member or delegate of the
 * space on chain, gets a read-only preview through Hypha's bot: reading never adds anyone to a
 * discussion. Every rule runs on every call and before any message is fetched.
 */
export async function getSignalDiscussion(
  input: GetSignalDiscussionInput,
  ctx: ReadCtx,
  {
    environment,
    readMembership = readMemberAndDelegate,
  }: GetSignalDiscussionDeps,
): Promise<{ ok: true; data: SignalDiscussion } | Failure> {
  const caller = ctx.actor;
  if (caller.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  try {
    const space = await findSpaceHostFieldsBySlug(ctx, {
      slug: input.spaceSlug,
    });
    if (!space) return failure('not_found', 'Space not found');
    const decision = await decideSpaceAccess(space, ctx);
    if (decision.outcome === 'none') {
      return decision.failure.code === 'access_check_failed'
        ? decision.failure
        : failure('not_found', 'Space not found');
    }

    const signal = await findSignalRoom(ctx, {
      spaceId: space.id,
      slug: input.signalSlug,
    });
    if (!signal || signal.slug !== input.signalSlug) {
      return failure('not_found', 'Signal not found');
    }

    const base = {
      signalSlug: signal.slug,
      spaceSlug: space.slug,
      archived: signal.archived,
    };
    const roomId = signal.roomId;
    if (!roomId) {
      return {
        ok: true,
        data: {
          ...base,
          hasDiscussion: false,
          participant: false,
          items: [],
          nextAfter: null,
          truncated: false,
          asOf: new Date().toISOString(),
        },
      };
    }

    const bound = await checkRoomBinding(ctx, {
      roomId,
      signalId: signal.id,
    });
    if (!bound.ok) return bound;

    // Lookup by the account id until #2809.
    const person = await openPersonMatrix(ctx, {
      sub: caller.person.sub,
      environment,
    });
    let access: RoomAccess;
    const own = await personRoomAccess(person, roomId);
    if (own && 'ok' in own) return own;
    if (own) {
      access = own;
    } else {
      if (typeof space.web3SpaceId !== 'number' || !caller.address) {
        return discussionUnavailable('members_only');
      }
      const membership = await readMembership(
        space.web3SpaceId,
        caller.address,
      );
      if (!membership.isMember && !membership.isDelegate) {
        return discussionUnavailable('members_only');
      }
      const preview = await botRoomAccess(person, roomId);
      if ('ok' in preview) return preview;
      access = preview;
    }

    const { events, truncated } = await readRoom(access.session, roomId);
    const { messages, order } = projectDiscussion(events);

    let start = 0;
    if (input.after !== undefined) {
      const at = order.indexOf(input.after);
      if (at === -1 && !truncated) {
        return failure('invalid_input', 'Unknown cursor.', { field: 'cursor' });
      }
      // In a truncated read, a message that moved beyond what is read has only messages beyond it
      // after it: the page is empty and `truncated` says why.
      const older = new Set(at === -1 ? [] : order.slice(at + 1));
      start = messages.findIndex((m) => older.has(m.id));
      if (start === -1) start = messages.length;
    }
    const pageSize = Math.max(1, Math.min(DISCUSSION_PAGE_MAX, input.pageSize));
    const page = messages.slice(start, start + pageSize);

    const names = await selectMatrixAccountNames(ctx, {
      matrixUserIds: [
        ...new Set(
          page.flatMap((m) => [m.sender, ...mentionedAccounts(m.body)]),
        ),
      ],
    });
    const mine = new Set(person.matrixUserIds);
    const nameOf = (id: string) =>
      isHyphaBotMatrixIdentity(id) ? 'Hypha' : names.get(id) ?? null;

    return {
      ok: true,
      data: {
        ...base,
        hasDiscussion: true,
        participant: access.as === 'person',
        items: page.map((m) => {
          const isBot = isHyphaBotMatrixIdentity(m.sender);
          return {
            id: m.id,
            authorName: isBot ? null : names.get(m.sender) ?? null,
            authorKind: isBot
              ? ('hypha' as const)
              : names.has(m.sender)
              ? ('person' as const)
              : ('unknown' as const),
            isMine: mine.has(m.sender),
            sentAt: m.sentAt,
            edited: m.edited,
            replyTo: m.replyTo,
            text: withoutMatrixIds(m.body, nameOf),
            attachments: m.attachments,
          };
        }),
        nextAfter:
          start + page.length < messages.length
            ? page[page.length - 1]?.id ?? null
            : null,
        truncated,
        asOf: new Date().toISOString(),
      },
    };
  } catch (error) {
    // The name only: an error here may carry ids or text.
    console.error('[features] get signal discussion failed', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return failure(
      'access_check_failed',
      'The discussion could not be read right now.',
    );
  }
}
