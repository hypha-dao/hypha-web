import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import {
  openPersonMatrix,
  type RoomSession,
} from '../../data-access/person-matrix';
import { selectMatrixAccountNames } from '../../data-access/signal-discussions';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { getSpaceContextSection } from '../../data-access/space-context';
import { readMemberAndDelegate } from '../../access/chain-reads';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import { isHyphaBotMatrixIdentity } from '../../matrix/matrix-member-display';
import { spaceContextSectionKeySchema } from '../../space-context/validation';
import {
  mentionedAccounts,
  projectDiscussion,
  withoutMatrixIds,
} from '../signal-discussion/messages';
import {
  discussionUnavailable,
  type RoomAccess,
} from '../signal-discussion/room-access';
import {
  botContextRoomAccess,
  checkContextRoomBinding,
  personContextRoomAccess,
} from '../comment-compass-section/room-access';
import {
  DISCUSSION_PAGE_MAX,
  DISCUSSION_READ_MAX,
  type DiscussionItem,
} from '../get-signal-discussion';

const ROOM_PAGE = 250;
const ROOM_PAGES_MAX = 8;

const getSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    sectionKey: spaceContextSectionKeySchema,
  })
  .strict();

export type GetCompassSectionDiscussionInput = {
  spaceSlug: string;
  sectionKey: string;
  /** The id of the last message of the previous page. */
  after?: string;
  pageSize: number;
};

export type CompassSectionDiscussion = {
  sectionKey: string;
  spaceSlug: string;
  /** True when this section was removed by a passed proposal. */
  removed: boolean;
  /** False until someone opens the discussion in Hypha or comments on it. */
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

export type GetCompassSectionDiscussionDeps = {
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
 * Feature function "read a Compass section's discussion". In order: the space and its read
 * rule (as `getCompassSection`), the section in that space, the room's binding, then the room.
 * A person who takes part reads as themselves. A person who does not, and who is a member or
 * delegate of the space on chain, gets a read-only preview through Hypha's bot: reading never
 * adds anyone to a discussion. Every rule runs on every call and before any message is fetched.
 */
export async function getCompassSectionDiscussion(
  input: GetCompassSectionDiscussionInput,
  ctx: ReadCtx,
  {
    environment,
    readMembership = readMemberAndDelegate,
  }: GetCompassSectionDiscussionDeps,
): Promise<{ ok: true; data: CompassSectionDiscussion } | Failure> {
  const caller = ctx.actor;
  if (caller.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }

  const parsed = getSchema.safeParse({
    spaceSlug: input.spaceSlug,
    sectionKey: input.sectionKey,
  });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure(
      'invalid_input',
      field === 'sectionKey'
        ? 'Unknown section.'
        : 'The space slug is required.',
      { field },
    );
  }
  const { spaceSlug, sectionKey } = parsed.data;

  try {
    const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
    if (!space) return failure('not_found', 'Space not found');
    const decision = await decideSpaceAccess(space, ctx);
    if (decision.outcome === 'none') {
      return decision.failure.code === 'access_check_failed'
        ? decision.failure
        : failure('not_found', 'Space not found');
    }

    const detail = await getSpaceContextSection(ctx, { spaceSlug, sectionKey });
    if (!detail) return failure('not_found', 'Not found');
    const section = detail.section;

    const removed =
      section.removedAt != null && section.pendingChange !== 'add';
    const base = {
      sectionKey: section.sectionKey,
      spaceSlug: space.slug,
      removed,
    };
    const roomId = section.chatRoomId;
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

    const bound = await checkContextRoomBinding(ctx, {
      roomId,
      sectionId: section.id,
      proposalDocumentId: section.proposalDocumentId,
      ratifiedDocumentId: section.ratifiedDocumentId,
    });
    if (!bound.ok) return bound;

    const person = await openPersonMatrix(ctx, {
      personId: caller.person.id,
      environment,
    });
    let access: RoomAccess;
    const own = await personContextRoomAccess(person, roomId);
    if (own && 'ok' in own) return own;
    if (own) {
      access = own;
    } else {
      if (typeof space.web3SpaceId !== 'number' || !caller.address) {
        return discussionUnavailable('members_only', 'members_only');
      }
      const membership = await readMembership(
        space.web3SpaceId,
        caller.address,
      );
      if (!membership.isMember && !membership.isDelegate) {
        return discussionUnavailable('members_only', 'members_only');
      }
      const preview = await botContextRoomAccess(person, roomId);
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
    console.error('[features] get Compass section discussion failed', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return failure(
      'access_check_failed',
      'The discussion could not be read right now.',
    );
  }
}
