import 'server-only';

import { z } from 'zod';

import type { ReadCtx, WriteCtx } from '../../data-access/types';
import {
  createProposalDraftUnlessDuplicate,
  findOwnProposalDraft,
  findOwnProposalDrafts,
  mergeOwnProposalDraftFields,
  removeOwnProposalDraft,
} from '../../data-access/proposal-drafts';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess, isSpaceChosen } from '../../access/policy';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  checkProposalDraftFields,
  describeProposalDraftFields,
  proposalDraftOpenIssues,
  proposalDraftTitle,
  type ProposalDraftIssue,
  type ProposalFieldSpec,
} from '../../proposal-drafts/payload';
import {
  PROPOSAL_DRAFT_TYPE_LIST,
  getProposalDraftType,
  isProposalDraftTypeKey,
} from '../../proposal-drafts/registry';
import type {
  ProposalDraftRecord,
  ProposalDraftTypeGroup,
  ProposalDraftTypeKey,
} from '../../proposal-drafts/types';
import {
  DUPLICATE_WINDOW_MS,
  proposalDraftRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import { PROPOSALS_WRITE_SCOPE } from './scope';

export { PROPOSALS_WRITE_SCOPE };

/**
 * Proposal drafts for a person acting through an AI client. A draft is the create form of one
 * proposal type, saved for the person who made it and visible to nobody else. Nothing here
 * submits a proposal: there is no path from these functions to the chain or to a document.
 * Submitting is what the person does in the app, on the draft's page.
 */

/** At most this many drafts per person and space through this path. */
export const PROPOSAL_DRAFTS_PER_SPACE_MAX = 25;

export type ProposalDraftDeps = {
  rateLimiter: WriteRateLimiter;
  /** Test seam for the membership chain read. */
  readMembership?: WriteAccessDeps['readMembership'];
};

const spaceSlugInput = z.string().trim().min(1).max(120);
const draftIdInput = z.number().int().positive();

/** A refusal that also lists what is wrong with each field, for a channel that can show it. */
export type ProposalDraftFailure = Failure & { issues?: ProposalDraftIssue[] };

/** Field problems as one refusal. The issues name fields and rules, never the values sent. */
function invalidFields(issues: ProposalDraftIssue[]): ProposalDraftFailure {
  return {
    ...failure('invalid_input', 'Some fields are not valid.', {
      field: issues[0]?.path || 'fields',
    }),
    issues: issues.slice(0, 20),
  };
}

const unknownType = (): Failure =>
  failure('invalid_input', 'Unknown proposal type.', { field: 'proposalType' });

/* ------------------------------------------------------------------ types */

export type ProposalDraftTypeInfo = {
  /** What a draft names as its `proposalType`. */
  key: ProposalDraftTypeKey;
  label: string;
  description: string;
  group: ProposalDraftTypeGroup;
  /** Every field the type's create form holds, nested shapes included. */
  fields: ProposalFieldSpec[];
};

const listTypesSchema = z
  .object({ proposalType: z.string().trim().min(1).max(64).optional() })
  .strict();

export type ListProposalDraftTypesInput = z.input<typeof listTypesSchema>;
export type ListProposalDraftTypesData = { items: ProposalDraftTypeInfo[] };

/**
 * Feature function "list proposal types": every proposal type the app has a create form for,
 * with the form's fields read from the form's own schema (so this never drifts from the app).
 * With `proposalType`, that one type only. Reads no data and writes nothing.
 */
export async function listProposalDraftTypes(
  input: ListProposalDraftTypesInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListProposalDraftTypesData } | Failure> {
  const parsed = listTypesSchema.safeParse(input ?? {});
  if (!parsed.success) return unknownType();
  if (ctx.actor.kind !== 'user') {
    return failure('unauthenticated', 'This needs a signed-in user.');
  }
  const wanted = parsed.data.proposalType;
  if (wanted !== undefined && !isProposalDraftTypeKey(wanted)) {
    return unknownType();
  }
  const types = PROPOSAL_DRAFT_TYPE_LIST.filter(
    (type) => wanted === undefined || type.key === wanted,
  );
  return {
    ok: true,
    data: {
      items: types.map((type) => ({
        key: type.key,
        label: type.label,
        description: type.description,
        group: type.group,
        fields: describeProposalDraftFields(type.key),
      })),
    },
  };
}

/* ----------------------------------------------------------------- create */

const createSchema = z
  .object({
    spaceSlug: spaceSlugInput,
    proposalType: z.string().trim().min(1).max(64),
    fields: z.record(z.unknown()),
  })
  .strict();

export type CreateProposalDraftInput = z.input<typeof createSchema>;

export type CreatedProposalDraft = {
  id: number;
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  spaceSlug: string;
  proposalType: ProposalDraftTypeKey;
  /** True when this is the draft an identical earlier call created (nothing new was written). */
  duplicate: boolean;
  /** What the create form would still ask for before the person could submit. */
  openIssues: ProposalDraftIssue[];
};

/**
 * Feature function "create a proposal draft". In order: validate, find the space, apply the
 * write rule (scope, grant, visibility, on-chain member or delegate), check every given field
 * with the form's schema, take one write from the person's budget, then store the draft unless
 * an identical one was made in the duplicate window or the person already holds the most drafts
 * allowed in the space. The draft belongs to the caller. Nothing is submitted and nobody is
 * notified.
 */
export async function createProposalDraft(
  input: CreateProposalDraftInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: ProposalDraftDeps,
): Promise<{ ok: true; data: CreatedProposalDraft } | ProposalDraftFailure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;

  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? 'fields');
    return failure('invalid_input', 'Invalid input.', { field });
  }
  const { spaceSlug, proposalType, fields } = parsed.data;
  if (!isProposalDraftTypeKey(proposalType)) return unknownType();

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: PROPOSALS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  // Checked before the budget is taken: a refused call spends nothing.
  const checked = checkProposalDraftFields(proposalType, fields);
  if (!checked.ok) return invalidFields(checked.issues);
  const payload = checked.fields;

  const slot = await rateLimiter.take(
    proposalDraftRateKey(ctx.channelId, personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many proposal drafts written.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const stored = await createProposalDraftUnlessDuplicate(
    ctx,
    {
      spaceId: space.id,
      authorPersonId: personId,
      proposalType,
      title: proposalDraftTitle(payload),
      payload,
    },
    {
      windowSeconds: DUPLICATE_WINDOW_MS / 1000,
      maxDrafts: PROPOSAL_DRAFTS_PER_SPACE_MAX,
    },
  );
  if (stored.kind === 'limit') {
    return failure(
      'limit_reached',
      `At most ${PROPOSAL_DRAFTS_PER_SPACE_MAX} proposal drafts per space.`,
    );
  }
  return {
    ok: true,
    data: {
      id: stored.id,
      spaceId: space.id,
      spaceSlug: space.slug,
      proposalType,
      duplicate: stored.kind === 'duplicate',
      openIssues: proposalDraftOpenIssues(proposalType, payload),
    },
  };
}

/* ------------------------------------------------------------ list and get */

export type ProposalDraftSummary = {
  id: number;
  spaceSlug: string;
  spaceTitle: string;
  proposalType: ProposalDraftTypeKey;
  proposalTypeLabel: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type ProposalDraftDetail = ProposalDraftSummary & {
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  /** The draft's fields, as the create form holds them. */
  fields: Record<string, unknown>;
  /** What the create form would still ask for before the person could submit. */
  openIssues: ProposalDraftIssue[];
};

function summary(row: {
  id: number;
  spaceSlug: string;
  spaceTitle: string;
  proposalType: ProposalDraftTypeKey;
  title: string;
  createdAt: string;
  updatedAt: string;
}): ProposalDraftSummary {
  return {
    id: row.id,
    spaceSlug: row.spaceSlug,
    spaceTitle: row.spaceTitle,
    proposalType: row.proposalType,
    proposalTypeLabel: getProposalDraftType(row.proposalType).label,
    title: row.title,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function detail(record: ProposalDraftRecord): ProposalDraftDetail {
  return {
    ...summary(record),
    spaceId: record.spaceId,
    fields: record.payload,
    openIssues: proposalDraftOpenIssues(record.proposalType, record.payload),
  };
}

const listSchema = z
  .object({
    spaceSlug: spaceSlugInput.optional(),
    proposalType: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

export type ListProposalDraftsInput = z.input<typeof listSchema>;
export type ListProposalDraftsData = {
  items: ProposalDraftSummary[];
  asOf: string;
};

/**
 * Feature function "list my proposal drafts": the caller's own drafts, newest first, in one
 * space or in every space they chose for this client. Only the caller's drafts are ever read;
 * there is no way to name another person. A space the person did not choose is `not_found`, and
 * drafts in such spaces are left out of the list across spaces. Nothing is written.
 */
export async function listProposalDrafts(
  input: ListProposalDraftsInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListProposalDraftsData } | Failure> {
  try {
    const parsed = listSchema.safeParse(input ?? {});
    if (!parsed.success) return failure('invalid_input', 'Invalid input.');
    if (ctx.actor.kind !== 'user') {
      return failure('unauthenticated', 'This needs a signed-in user.');
    }
    const caller = ctx.actor;
    const personId = caller.person.id;
    const { spaceSlug, proposalType } = parsed.data;
    if (proposalType !== undefined && !isProposalDraftTypeKey(proposalType)) {
      return unknownType();
    }

    let spaceId: number | undefined;
    if (spaceSlug !== undefined) {
      const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
      if (!space) return failure('not_found', 'Space not found');
      const decision = await decideSpaceAccess(space, ctx);
      if (decision.outcome === 'none') {
        return decision.failure.code === 'access_check_failed'
          ? decision.failure
          : failure('not_found', 'Space not found');
      }
      spaceId = space.id;
    }

    const rows = await findOwnProposalDrafts(ctx, {
      authorPersonId: personId,
      spaceId,
      proposalType,
    });
    return {
      ok: true,
      data: {
        items: rows
          .filter((row) => isSpaceChosen(caller, row.spaceId))
          .map(summary),
        asOf: new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error('[features] list proposal drafts failed', error);
    return failure(
      'access_check_failed',
      'Proposal drafts could not be listed right now.',
    );
  }
}

const getSchema = z.object({ draftId: draftIdInput }).strict();

export type GetProposalDraftInput = z.input<typeof getSchema>;

/**
 * Feature function "get proposal draft": one of the caller's own drafts with its fields.
 * Someone else's draft, and a draft in a space the person did not choose for this client, is
 * `not_found`. Nothing is written.
 */
export async function getProposalDraft(
  input: GetProposalDraftInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ProposalDraftDetail } | Failure> {
  try {
    const parsed = getSchema.safeParse(input);
    if (!parsed.success) {
      return failure('invalid_input', 'The draft id is required.');
    }
    if (ctx.actor.kind !== 'user') {
      return failure('unauthenticated', 'This needs a signed-in user.');
    }
    const record = await findOwnProposalDraft(ctx, {
      draftId: parsed.data.draftId,
      authorPersonId: ctx.actor.person.id,
    });
    if (!record || !isSpaceChosen(ctx.actor, record.spaceId)) {
      return failure('not_found', 'Draft not found');
    }
    return { ok: true, data: detail(record) };
  } catch (error) {
    console.error('[features] get proposal draft failed', error);
    return failure(
      'access_check_failed',
      'The proposal draft could not be read right now.',
    );
  }
}

/* ------------------------------------------------------ update and delete */

/**
 * The caller's own draft and the write rule of its space, for a change to that draft. Someone
 * else's draft is `not_found`, exactly as a draft that does not exist.
 */
async function ownDraftForWrite(
  draftId: number,
  personId: number,
  ctx: WriteCtx,
  readMembership: WriteAccessDeps['readMembership'],
): Promise<{ ok: true; record: ProposalDraftRecord } | Failure> {
  const record = await findOwnProposalDraft(ctx, {
    draftId,
    authorPersonId: personId,
  });
  if (!record) return failure('not_found', 'Draft not found');
  const space = await findSpaceHostFieldsBySlug(ctx, {
    slug: record.spaceSlug,
  });
  if (!space) return failure('not_found', 'Draft not found');
  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: PROPOSALS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) {
    // An unseen or unchosen space must not reveal that the draft exists.
    return allowed.code === 'not_found'
      ? failure('not_found', 'Draft not found')
      : allowed;
  }
  return { ok: true, record };
}

const updateSchema = z
  .object({
    draftId: draftIdInput,
    fields: z.record(z.unknown()),
    expectedUpdatedAt: z.string().trim().min(1).max(40).optional(),
  })
  .strict();

export type UpdateProposalDraftInput = z.input<typeof updateSchema>;

export type UpdatedProposalDraft = {
  id: number;
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  spaceSlug: string;
  proposalType: ProposalDraftTypeKey;
  updatedAt: string;
  /** Names of the fields that were set or cleared (never their values). */
  changed: string[];
  /** What the create form would still ask for before the person could submit. */
  openIssues: ProposalDraftIssue[];
};

/**
 * Feature function "update a proposal draft": sets the given fields of the caller's own draft
 * (a field given as `null` is cleared) and leaves the others as they are. Each given field is
 * checked with the form's schema for the draft's type. With `expectedUpdatedAt` the change is
 * made only if the draft was last saved at that moment, else `conflict`. The proposal type and
 * the space of a draft cannot be changed. Nothing is submitted.
 */
export async function updateProposalDraft(
  input: UpdateProposalDraftInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: ProposalDraftDeps,
): Promise<{ ok: true; data: UpdatedProposalDraft } | ProposalDraftFailure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;

  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? 'fields');
    return failure('invalid_input', 'Invalid input.', { field });
  }
  const { draftId, fields, expectedUpdatedAt } = parsed.data;

  const own = await ownDraftForWrite(draftId, personId, ctx, readMembership);
  if (!own.ok) return own;
  const { record } = own;

  const checked = checkProposalDraftFields(record.proposalType, fields);
  if (!checked.ok) return invalidFields(checked.issues);
  const changed = [...Object.keys(checked.fields), ...checked.cleared];
  if (changed.length === 0) {
    return failure('invalid_input', 'Give at least one field to change.', {
      field: 'fields',
    });
  }

  const slot = await rateLimiter.take(
    proposalDraftRateKey(ctx.channelId, personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many proposal drafts written.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const merged = await mergeOwnProposalDraftFields(ctx, {
    draftId,
    authorPersonId: personId,
    fields: checked.fields,
    cleared: checked.cleared,
    expectedUpdatedAt,
  });
  if (!merged.ok) {
    if (merged.error === 'too_large') {
      return invalidFields([{ path: '', message: 'The draft is too large.' }]);
    }
    return merged.error === 'conflict'
      ? failure(
          'conflict',
          'The draft was changed since it was read. Nothing was written.',
        )
      : failure('not_found', 'Draft not found');
  }
  return {
    ok: true,
    data: {
      id: merged.draft.id,
      spaceId: merged.draft.spaceId,
      spaceSlug: merged.draft.spaceSlug,
      proposalType: merged.draft.proposalType,
      updatedAt: merged.draft.updatedAt,
      changed,
      openIssues: proposalDraftOpenIssues(
        merged.draft.proposalType,
        merged.draft.payload,
      ),
    },
  };
}

const deleteSchema = z.object({ draftId: draftIdInput }).strict();

export type DeleteProposalDraftInput = z.input<typeof deleteSchema>;

export type DeletedProposalDraft = {
  draftId: number;
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  spaceSlug: string;
};

/**
 * Feature function "delete a proposal draft": removes the caller's own draft. Someone else's
 * draft is `not_found` and is never removed.
 */
export async function deleteProposalDraft(
  input: DeleteProposalDraftInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: ProposalDraftDeps,
): Promise<{ ok: true; data: DeletedProposalDraft } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;

  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) {
    return failure('invalid_input', 'The draft id is required.', {
      field: 'draftId',
    });
  }
  const { draftId } = parsed.data;

  const own = await ownDraftForWrite(draftId, personId, ctx, readMembership);
  if (!own.ok) return own;

  const slot = await rateLimiter.take(
    proposalDraftRateKey(ctx.channelId, personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many proposal drafts written.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const removed = await removeOwnProposalDraft(ctx, {
    draftId,
    authorPersonId: personId,
  });
  if (!removed) return failure('not_found', 'Draft not found');
  return {
    ok: true,
    data: {
      draftId,
      spaceId: own.record.spaceId,
      spaceSlug: own.record.spaceSlug,
    },
  };
}
