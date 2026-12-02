import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  UnknownBoardError,
  createSignalUnlessDuplicate,
  readSignalWorkflowConfig,
} from '../../data-access/signals';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import {
  findPersonMatrixAccount,
  findSignalRoom,
} from '../../data-access/signal-discussions';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
// The types the app offers when creating a signal (#2811); older types stay valid on existing
// signals but are not offered for new ones or for a type change.
import { COHERENCE_OVERVIEW_TYPES } from '../../coherence/coherence-types';
import type { OriginView } from '../../origin';
import {
  requireWriteClient,
  DUPLICATE_WINDOW_MS,
  contentFingerprint,
  normaliseForDuplicate,
  signalCreateRateKey,
  type WriteRateLimiter,
} from '../write-guards';
import {
  castVotesInSpace,
  type SignalVoteItem,
  type VoteSignalsDeps,
} from '../vote-signals';
import {
  ensureSignalRoom,
  type KeepAlive,
} from '../signal-discussion/ensure-room';

import { SIGNALS_WRITE_SCOPE } from './scope';

export { SIGNALS_WRITE_SCOPE };

/** Tags an AI client may set: fewer and shorter than the app allows, since models over-tag. */
export const CREATE_SIGNAL_TAGS_MAX = 10;
export const CREATE_SIGNAL_TAG_MAX_LENGTH = 40;

/** Kept out on purpose: attribution is the origin, which the server sets (a tag can be edited away). */
export const RESERVED_SIGNAL_TAG = 'ai signal';

/** The app's own limits for a signal's title and description. */
const createSignalSchema = z.object({
  spaceSlug: z.string().trim().min(1).max(120),
  type: z.enum(COHERENCE_OVERVIEW_TYPES),
  title: z.string().trim().min(1).max(50),
  description: z.string().trim().min(1).max(4000),
  tags: z
    .array(z.string().trim().min(1).max(CREATE_SIGNAL_TAG_MAX_LENGTH))
    .max(CREATE_SIGNAL_TAGS_MAX)
    .optional(),
  board: z.string().trim().min(1).max(120).optional(),
  initialVote: z.object({ share: z.number().int().min(1).max(100) }).optional(),
});

export type CreateSignalInput = z.input<typeof createSignalSchema>;

export type CreatedSignal = {
  id: number;
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  slug: string;
  spaceSlug: string;
  type: string;
  title: string;
  description: string;
  tags: string[];
  createdAt: string;
  /** True when this is the signal an identical earlier call created (nothing new was written). */
  duplicate: boolean;
  origin: OriginView;
  board: string | null;
  /**
   * `ready`: the signal has a discussion, so it can be commented on at once. `not_ready`: its
   * discussion could not be started now; the first comment (or opening it in Hypha) starts it.
   */
  discussion: 'ready' | 'not_ready';
  /**
   * True when this call also added the creator to the discussion (their chat was connected and
   * the join worked). False: they are not in it yet; their first comment adds them. Always false
   * for a `duplicate`, where nothing was done here.
   */
  participant: boolean;
  /** For the audit line only: this call created and linked the discussion room. */
  discussionStarted: boolean;
  /**
   * Absent when none was asked. `skipped_duplicate`: the signal already existed, so no vote was
   * cast again. Otherwise the vote's own outcome; a failed vote leaves the signal in place.
   */
  initialVote?:
    | { outcome: 'skipped_duplicate' }
    | {
        /** `voting_power_unavailable`: the voting power could not be read; voting later may work. */
        outcome: SignalVoteItem['outcome'] | 'not_attempted';
        share: number | null;
        upvotes: SignalVoteItem['upvotes'];
      };
};

export type CreateSignalDeps = {
  rateLimiter: WriteRateLimiter;
  /** For `initialVote`: the vote budget, the on-chain mirror and the voting power read. */
  vote?: Omit<VoteSignalsDeps, 'readMembership'>;
  /** Test seam for the membership chain read. */
  readMembership?: WriteAccessDeps['readMembership'];
  /**
   * For the discussion room (#2610 batch 4a): the Matrix environment of this deployment
   * (`matrix_user_links.environment`). Absent: no room is created.
   */
  discussion?: { environment: string | null; keepAlive?: KeepAlive };
};

/** Which rule refused the input, without echoing the input itself. */
const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  type: `The type must be one of: ${COHERENCE_OVERVIEW_TYPES.join(', ')}.`,
  title: 'The title must be 1 to 50 characters.',
  description: 'The description must be 1 to 4000 characters.',
  tags: `At most ${CREATE_SIGNAL_TAGS_MAX} tags, each 1 to ${CREATE_SIGNAL_TAG_MAX_LENGTH} characters.`,
  board: 'The board must be a board slug of the space.',
  initialVote: 'The initial vote share must be a whole number from 1 to 100.',
};

/** Trimmed, without duplicates (case-insensitive, first spelling kept) and without the reserved tag. */
export function cleanSignalTags(tags: string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags ?? []) {
    const key = tag.toLowerCase();
    if (key === RESERVED_SIGNAL_TAG || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/**
 * Feature function "create a signal" for a person acting through an AI client (#2744). In order:
 * validate the input, find the space, apply the write rule (scope, grant, visibility, on-chain
 * member or delegate), take one write from the person's rate budget, then create the signal unless
 * an identical one was created in the duplicate window. The origin is built by the edge from the
 * verified token (client id and the client's self-declared name), never from the input, and must
 * match the actor: an AI client origin with the same client id as the token. Nobody is notified.
 */
export async function createSignal(
  input: CreateSignalInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership, vote, discussion }: CreateSignalDeps,
): Promise<{ ok: true; data: CreatedSignal } | Failure> {
  // The same first check as every AI write: a verified person, a token naming its client, and an
  // origin the edge built for that client.
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId, clientId } = who;

  const parsed = createSignalSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.');
  }
  const { spaceSlug, type, title, description } = parsed.data;
  const tags = cleanSignalTags(parsed.data.tags);

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: SIGNALS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  const board = parsed.data.board;
  if (board !== undefined) {
    const workflow = await readSignalWorkflowConfig(ctx, { spaceId: space.id });
    const active = workflow.boards.filter((b) => !b.archived);
    if (!active.some((b) => b.slug === board)) {
      return failure(
        'invalid_input',
        `The board must be one of this space's boards: ${active
          .map((b) => b.slug)
          .join(', ')}.`,
        { field: 'board' },
      );
    }
  }

  // After the access checks, so a refused call spends nothing; a duplicate still counts.
  const slot = await rateLimiter.take(signalCreateRateKey(personId));
  if (!slot.ok) {
    return failure('rate_limited', 'Too many signals created.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const fingerprint = contentFingerprint({
    personId: personId,
    spaceId: space.id,
    clientId,
    title,
    description,
  });
  const wantedTitle = normaliseForDuplicate(title);
  const wantedDescription = normaliseForDuplicate(description);

  let created: Awaited<ReturnType<typeof createSignalUnlessDuplicate>>;
  try {
    created = await createSignalUnlessDuplicate(
      ctx,
      {
        spaceId: space.id,
        creatorId: personId,
        type,
        title,
        description,
        tags,
        ...(board !== undefined ? { board } : {}),
      },
      {
        fingerprint,
        windowSeconds: DUPLICATE_WINDOW_MS / 1000,
        sameContent: (row) =>
          normaliseForDuplicate(row.title) === wantedTitle &&
          normaliseForDuplicate(row.description) === wantedDescription,
      },
    );
  } catch (error) {
    // The board was archived between the check and the insert.
    if (error instanceof UnknownBoardError) {
      return failure('invalid_input', FIELD_RULES.board, { field: 'board' });
    }
    throw error;
  }

  const { signal } = created;

  const castInitialVote = async (): Promise<CreatedSignal['initialVote']> => {
    let initialVote: CreatedSignal['initialVote'];
    const share = parsed.data.initialVote?.share;
    if (share !== undefined) {
      if (created.duplicate) {
        initialVote = { outcome: 'skipped_duplicate' };
      } else if (
        !vote ||
        !who.address ||
        typeof space.web3SpaceId !== 'number'
      ) {
        initialVote = { outcome: 'not_attempted', share: null, upvotes: null };
      } else {
        // The same path as "vote on signals"; the write rule already ran for this space and person.
        try {
          const voted = await castVotesInSpace(
            ctx,
            {
              space: {
                id: space.id,
                slug: space.slug,
                web3SpaceId: space.web3SpaceId,
              },
              personId: personId,
              address: who.address,
              votes: [{ signalSlug: signal.slug, vote: 'up', share }],
            },
            vote,
          );
          const item = voted.items[0];
          initialVote = item
            ? {
                outcome: item.outcome,
                share: item.share,
                upvotes: item.upvotes,
              }
            : { outcome: 'failed', share: null, upvotes: null };
        } catch (error) {
          console.error('[features] initial signal vote failed', {
            spaceId: space.id,
            signalId: signal.id,
            error: error instanceof Error ? error.name : 'unknown',
          });
          initialVote = { outcome: 'failed', share: null, upvotes: null };
        }
      }
    }

    return initialVote;
  };

  const openDiscussion = async (): Promise<{
    state: CreatedSignal['discussion'];
    started: boolean;
    /** Read when the response is built: a join that ends before then still counts. */
    participant: () => boolean;
  }> => {
    if (created.duplicate) {
      // The earlier signal is returned as it is: no room is created for it here.
      const existing = await findSignalRoom(ctx, {
        spaceId: space.id,
        slug: signal.slug,
      });
      return {
        state: existing?.roomId ? 'ready' : 'not_ready',
        started: false,
        participant: () => false,
      };
    }
    if (!discussion) {
      return { state: 'not_ready', started: false, participant: () => false };
    }
    // The creator gets full rights and joins, as in the app, when their Hypha chat account is
    // linked; otherwise they join on their first comment. The stored link is enough: a session
    // that fails right now must not cost them their rights. Inside the room step's deadline; a
    // lookup that fails starts no room. Lookup by the account id until #2809.
    const creator = findPersonMatrixAccount(ctx, {
      personId,
      environment: discussion.environment,
    });
    const room = await ensureSignalRoom(ctx, {
      signal: { id: signal.id, title: signal.title },
      spaceId: space.id,
      admin: creator,
      joinAdmin: true,
      ...(discussion.keepAlive ? { keepAlive: discussion.keepAlive } : {}),
    });
    return {
      state: room.kind,
      started: room.kind === 'ready' && room.bot !== null,
      // The room object is updated when the join ends, which may be after the room step's deadline.
      participant: () => room.kind === 'ready' && room.joinedAdmin === true,
    };
  };

  // The room and the vote are independent; neither can fail the create.
  const [initialVote, room] = await Promise.all([
    castInitialVote(),
    openDiscussion().catch(() => ({
      state: 'not_ready' as const,
      started: false,
      participant: () => false,
    })),
  ]);

  return {
    ok: true,
    data: {
      id: signal.id,
      spaceId: space.id,
      slug: signal.slug,
      spaceSlug: space.slug,
      type: signal.type,
      title: signal.title,
      description: signal.description,
      tags: signal.tags,
      createdAt: signal.createdAt.toISOString(),
      duplicate: created.duplicate,
      origin: signal.origin,
      board: signal.board,
      discussion: room.state,
      participant: room.participant(),
      discussionStarted: room.started,
      ...(initialVote ? { initialVote } : {}),
    },
  };
}
