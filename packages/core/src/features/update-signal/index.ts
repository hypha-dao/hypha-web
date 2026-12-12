import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  UnknownBoardError,
  findSignalsInSpace,
  readSignalWorkflowConfig,
  updateSignalFields,
} from '../../data-access/signals';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
// The types the app offers when creating a signal (#2811); older types stay valid on existing
// signals but are not offered for new ones or for a type change.
import { COHERENCE_OVERVIEW_TYPES } from '../../coherence/coherence-types';
import type { SignalFieldsPatch } from '../../coherence/server/signal-write-store';
import {
  requireWriteClient,
  signalUpdateRateKey,
  type WriteRateLimiter,
} from '../write-guards';
import {
  CREATE_SIGNAL_TAGS_MAX,
  CREATE_SIGNAL_TAG_MAX_LENGTH,
  RESERVED_SIGNAL_TAG,
  cleanSignalTags,
} from '../create-signal';
import { SIGNALS_WRITE_SCOPE } from '../create-signal/scope';

/** The fields an AI client may change. Status, priority and the other hidden fields are not here. */
export const UPDATE_SIGNAL_FIELDS = [
  'title',
  'description',
  'tags',
  'type',
  'board',
  'archived',
] as const;
export type UpdateSignalField = (typeof UPDATE_SIGNAL_FIELDS)[number];

/**
 * Who may change each field (#2775, decided 2026-11-30). Every change first needs the write rule
 * (on-chain member or delegate); these fields also need the signal's creator. Archive is creator
 * only on purpose, whatever the app allows: an AI can archive many signals quickly.
 */
const CREATOR_ONLY = new Set<UpdateSignalField>([
  'title',
  'description',
  'tags',
  'type',
  'archived',
]);

const updateSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    signalSlug: z.string().trim().min(1).max(255),
    title: z.string().trim().min(1).max(50).optional(),
    description: z.string().trim().min(1).max(4000).optional(),
    tags: z
      .array(z.string().trim().min(1).max(CREATE_SIGNAL_TAG_MAX_LENGTH))
      .max(CREATE_SIGNAL_TAGS_MAX)
      .optional(),
    type: z.enum(COHERENCE_OVERVIEW_TYPES).optional(),
    board: z.string().trim().min(1).max(120).optional(),
    archived: z.boolean().optional(),
  })
  // Any other field (status, priority, ...) refuses the whole call instead of being dropped.
  .strict()
  .refine((v) => UPDATE_SIGNAL_FIELDS.some((f) => v[f] !== undefined), {
    path: ['fields'],
  });

export type UpdateSignalInput = z.input<typeof updateSchema>;

const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  signalSlug: 'The signal slug is required.',
  title: 'The title must be 1 to 50 characters.',
  description: 'The description must be 1 to 4000 characters.',
  tags: `At most ${CREATE_SIGNAL_TAGS_MAX} tags, each 1 to ${CREATE_SIGNAL_TAG_MAX_LENGTH} characters.`,
  type: `The type must be one of: ${COHERENCE_OVERVIEW_TYPES.join(', ')}.`,
  board: 'The board must be a board slug of the space.',
  archived: 'Archived must be true or false.',
  fields: `Give at least one field to change: ${UPDATE_SIGNAL_FIELDS.join(
    ', ',
  )}.`,
  unknown: `Only these fields can be changed: ${UPDATE_SIGNAL_FIELDS.join(
    ', ',
  )}. Nothing was changed.`,
};

export type UpdatedSignal = {
  /** For the audit line only; not shown to a client. */
  id: number;
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  slug: string;
  spaceSlug: string;
  /** The fields this call changed; empty when everything already was so. */
  changed: UpdateSignalField[];
  title: string;
  description: string;
  tags: string[];
  type: string;
  board: string | null;
  archived: boolean;
  /** Set when something changed. */
  updatedAt: string | null;
};

export type UpdateSignalDeps = {
  rateLimiter: WriteRateLimiter;
  /** Test seam for the membership chain read. */
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Feature function "update a signal" for a person acting through an AI client (#2775). In order:
 * the client and origin, the input, the space, the write rule, the signal in that space, each
 * field's own rule (creator-only fields, a board of the space, an archived signal only unarchived),
 * one write from the person's edit budget, then a write of only the given fields. A call with any
 * field the person may not change is refused as a whole, naming the field. Nobody is notified.
 */
export async function updateSignal(
  input: UpdateSignalInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: UpdateSignalDeps,
): Promise<{ ok: true; data: UpdatedSignal } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;

  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field =
      issue?.code === 'unrecognized_keys'
        ? 'unknown'
        : String(issue?.path[0] ?? '');
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.', {
      field,
    });
  }
  const { spaceSlug, signalSlug, ...fields } = parsed.data;
  const given = UPDATE_SIGNAL_FIELDS.filter((f) => fields[f] !== undefined);

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: SIGNALS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  const [signal] = await findSignalsInSpace(ctx, {
    spaceId: space.id,
    slugs: [signalSlug],
  });
  if (!signal || signal.slug !== signalSlug) {
    return failure('not_found', 'Signal not found');
  }

  const isCreator = signal.creatorId === who.personId;
  const denied = given.find((f) => CREATOR_ONLY.has(f) && !isCreator);
  if (denied) {
    return failure(
      'creator_only',
      `Only the creator of a signal can change its ${denied}.`,
      { field: denied },
    );
  }
  // An archived signal is read-only until its creator unarchives it, in a call of its own.
  if (signal.archived && given.some((f) => f !== 'archived')) {
    return failure(
      'archived',
      'This signal is archived. Unarchive it first (archived: false, on its own), then change it.',
    );
  }

  const patch: SignalFieldsPatch = {};
  if (fields.title !== undefined) patch.title = fields.title;
  if (fields.description !== undefined) patch.description = fields.description;
  if (fields.type !== undefined) patch.type = fields.type;
  if (fields.archived !== undefined) patch.archived = fields.archived;
  if (fields.tags !== undefined) {
    // The reserved tag is never added, and kept when the signal already has it.
    const kept = signal.tags.filter(
      (t) => t.trim().toLowerCase() === RESERVED_SIGNAL_TAG,
    );
    patch.tags = [...cleanSignalTags(fields.tags), ...kept];
  }
  if (fields.board !== undefined) {
    const workflow = await readSignalWorkflowConfig(ctx, {
      spaceId: space.id,
    });
    const active = workflow.boards.filter((b) => !b.archived);
    if (!active.some((b) => b.slug === fields.board)) {
      return failure(
        'invalid_input',
        `The board must be one of this space's boards: ${active
          .map((b) => b.slug)
          .join(', ')}.`,
        { field: 'board' },
      );
    }
    patch.board = fields.board;
  }

  // After the access checks, so a refused call spends nothing; an unchanged edit still counts.
  const slot = await rateLimiter.take(
    signalUpdateRateKey(ctx.channelId, who.personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many signal edits.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  let written: Awaited<ReturnType<typeof updateSignalFields>>;
  try {
    written = await updateSignalFields(ctx, {
      signalId: signal.id,
      spaceId: space.id,
      expectArchived: signal.archived,
      patch,
    });
  } catch (error) {
    // The board was archived between the check above and the write.
    if (error instanceof UnknownBoardError) {
      return failure('invalid_input', FIELD_RULES.board, { field: 'board' });
    }
    throw error;
  }
  if (written.outcome === 'conflict') {
    return failure(
      'conflict',
      'The signal changed meanwhile. Read it again, then retry.',
    );
  }

  // The row as the write transaction left it, so a field changed by someone else meanwhile is
  // reported as stored, not as it was read before the write.
  const stored = written.signal;
  return {
    ok: true,
    data: {
      id: signal.id,
      spaceId: space.id,
      slug: signal.slug,
      spaceSlug: space.slug,
      changed: written.outcome === 'updated' ? written.changed : [],
      title: stored.title,
      description: stored.description,
      tags: stored.tags,
      type: stored.type,
      board: stored.board,
      archived: stored.archived,
      updatedAt:
        written.outcome === 'updated' ? stored.updatedAt.toISOString() : null,
    },
  };
}
