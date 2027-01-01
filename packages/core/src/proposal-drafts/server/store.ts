import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { proposalDrafts, spaces } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { PROPOSAL_DRAFT_STORED_MAX_BYTES } from '../payload';
import { isProposalDraftTypeKey } from '../registry';
import type {
  ProposalDraftListItem,
  ProposalDraftRecord,
  ProposalDraftTypeKey,
} from '../types';

/**
 * The proposal drafts table. A draft belongs to the person who created it and to nobody else:
 * every function here takes that person's id and puts it in the WHERE clause, so a draft of
 * someone else is simply not found. Nothing in this file reads a draft without an author.
 */

/** At most this many drafts are returned by one list. */
export const PROPOSAL_DRAFT_LIST_MAX = 200;

const draftSelect = {
  id: proposalDrafts.id,
  spaceId: proposalDrafts.spaceId,
  spaceSlug: spaces.slug,
  spaceTitle: spaces.title,
  proposalType: proposalDrafts.proposalType,
  title: proposalDrafts.title,
  createdAt: proposalDrafts.createdAt,
  updatedAt: proposalDrafts.updatedAt,
};

type DraftRow = {
  id: number;
  spaceId: number;
  spaceSlug: string;
  spaceTitle: string;
  proposalType: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
};

function listItem(row: DraftRow): ProposalDraftListItem | null {
  // A type this version does not know (written by a newer one) is not offered.
  if (!isProposalDraftTypeKey(row.proposalType)) return null;
  return {
    id: row.id,
    spaceId: row.spaceId,
    spaceSlug: row.spaceSlug,
    spaceTitle: row.spaceTitle,
    proposalType: row.proposalType,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function record(
  row: DraftRow & { payload: Record<string, unknown> },
): ProposalDraftRecord | null {
  const item = listItem(row);
  return item ? { ...item, payload: row.payload ?? {} } : null;
}

const mine = (draftId: number, authorPersonId: number) =>
  and(
    eq(proposalDrafts.id, draftId),
    eq(proposalDrafts.authorPersonId, authorPersonId),
  );

/** One draft of this person, or null when there is none with this id that is theirs. */
export async function findProposalDraft(
  { draftId, authorPersonId }: { draftId: number; authorPersonId: number },
  { db }: DbConfig,
): Promise<ProposalDraftRecord | null> {
  const [row] = await db
    .select({ ...draftSelect, payload: proposalDrafts.payload })
    .from(proposalDrafts)
    .innerJoin(spaces, eq(spaces.id, proposalDrafts.spaceId))
    .where(mine(draftId, authorPersonId))
    .limit(1);
  return row ? record(row) : null;
}

export type FindProposalDraftsFilter = {
  authorPersonId: number;
  /** Only drafts in this space. */
  spaceId?: number;
  /** Only drafts in these spaces; an empty list matches nothing. */
  spaceIds?: readonly number[];
  /** Only drafts in the spaces with these slugs; an empty list matches nothing. */
  spaceSlugs?: readonly string[];
  proposalType?: ProposalDraftTypeKey;
  limit?: number;
};

/** This person's drafts, most recently edited first. Payloads are not read. */
export async function findProposalDrafts(
  {
    authorPersonId,
    spaceId,
    spaceIds,
    spaceSlugs,
    proposalType,
    limit = PROPOSAL_DRAFT_LIST_MAX,
  }: FindProposalDraftsFilter,
  { db }: DbConfig,
): Promise<ProposalDraftListItem[]> {
  if (spaceIds && spaceIds.length === 0) return [];
  if (spaceSlugs && spaceSlugs.length === 0) return [];
  const rows = await db
    .select(draftSelect)
    .from(proposalDrafts)
    .innerJoin(spaces, eq(spaces.id, proposalDrafts.spaceId))
    .where(
      and(
        eq(proposalDrafts.authorPersonId, authorPersonId),
        spaceId !== undefined ? eq(proposalDrafts.spaceId, spaceId) : undefined,
        spaceIds ? inArray(proposalDrafts.spaceId, [...spaceIds]) : undefined,
        spaceSlugs ? inArray(spaces.slug, [...spaceSlugs]) : undefined,
        proposalType
          ? eq(proposalDrafts.proposalType, proposalType)
          : undefined,
      ),
    )
    .orderBy(desc(proposalDrafts.updatedAt), desc(proposalDrafts.id))
    .limit(Math.max(1, Math.min(limit, PROPOSAL_DRAFT_LIST_MAX)));
  return rows.flatMap((row) => {
    const item = listItem(row);
    return item ? [item] : [];
  });
}

/** How many drafts this person holds in one space. */
export async function countProposalDrafts(
  { authorPersonId, spaceId }: { authorPersonId: number; spaceId: number },
  { db }: DbConfig,
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(proposalDrafts)
    .where(
      and(
        eq(proposalDrafts.authorPersonId, authorPersonId),
        eq(proposalDrafts.spaceId, spaceId),
      ),
    );
  return row?.n ?? 0;
}

/** Stores a new draft for this person and returns it. */
export async function insertProposalDraft(
  {
    spaceId,
    authorPersonId,
    proposalType,
    title,
    payload,
  }: {
    spaceId: number;
    authorPersonId: number;
    proposalType: ProposalDraftTypeKey;
    title: string;
    payload: Record<string, unknown>;
  },
  { db }: DbConfig,
): Promise<ProposalDraftRecord> {
  const now = new Date();
  // Values listed one by one: nothing a caller adds to the input reaches the insert.
  const [created] = await db
    .insert(proposalDrafts)
    .values({
      spaceId,
      authorPersonId,
      proposalType,
      title,
      payload,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!created) throw new Error('The new proposal draft was not stored');
  const stored = await findProposalDraft(
    { draftId: created.id, authorPersonId },
    { db },
  );
  if (!stored) throw new Error('The new proposal draft could not be read back');
  return stored;
}

/** Namespace of the advisory lock that serialises one person's draft creation in one space. */
const PROPOSAL_DRAFT_CREATE_LOCK_NAMESPACE = 3146;

export type NewProposalDraftRule = {
  /** A draft with the same content created this recently is returned instead of a new one. */
  windowSeconds: number;
  /** At most this many drafts per person and space; a new one past it is refused. */
  maxDrafts: number;
};

export type NewProposalDraftResult =
  | { kind: 'created'; id: number }
  | { kind: 'duplicate'; id: number }
  | { kind: 'limit' };

/** The value with object keys sorted at every level (`jsonb` does not keep their order). */
function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [
          key,
          sortedKeys((value as Record<string, unknown>)[key]),
        ]),
    );
  }
  return value;
}

/** Two payloads hold the same content, whatever order their keys were written in. */
export function sameProposalDraftContent(a: unknown, b: unknown): boolean {
  return JSON.stringify(sortedKeys(a)) === JSON.stringify(sortedKeys(b));
}

/**
 * The create of an AI client: a repeated call with the same content returns the first draft (a
 * retry never makes a second one), and a person's drafts in one space are capped. Creations of
 * one person in one space are serialised by a transaction-scoped advisory lock, so two identical
 * calls that arrive together make one draft and the cap cannot be passed by racing.
 */
export async function insertProposalDraftUnlessDuplicate(
  draft: {
    spaceId: number;
    authorPersonId: number;
    proposalType: ProposalDraftTypeKey;
    title: string;
    payload: Record<string, unknown>;
  },
  rule: NewProposalDraftRule,
  { db }: DbConfig,
): Promise<NewProposalDraftResult> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${PROPOSAL_DRAFT_CREATE_LOCK_NAMESPACE}, hashtext(${`${draft.spaceId}:${draft.authorPersonId}`}))`,
    );
    const own = and(
      eq(proposalDrafts.spaceId, draft.spaceId),
      eq(proposalDrafts.authorPersonId, draft.authorPersonId),
    );
    const recent = await tx
      .select({ id: proposalDrafts.id, payload: proposalDrafts.payload })
      .from(proposalDrafts)
      .where(
        and(
          own,
          eq(proposalDrafts.proposalType, draft.proposalType),
          sql`${proposalDrafts.createdAt} >= ${new Date(
            Date.now() - rule.windowSeconds * 1000,
          ).toISOString()}::timestamp`,
        ),
      )
      // No row cap: the rate limit and the window keep the candidates few.
      .orderBy(desc(proposalDrafts.createdAt));
    const existing = recent.find((row) =>
      sameProposalDraftContent(row.payload, draft.payload),
    );
    if (existing) return { kind: 'duplicate', id: existing.id };

    const [held] = await tx
      .select({ n: count() })
      .from(proposalDrafts)
      .where(own);
    if ((held?.n ?? 0) >= rule.maxDrafts) return { kind: 'limit' };

    const now = new Date();
    // Values listed one by one: nothing a caller adds to the input reaches the insert.
    const [row] = await tx
      .insert(proposalDrafts)
      .values({
        spaceId: draft.spaceId,
        authorPersonId: draft.authorPersonId,
        proposalType: draft.proposalType,
        title: draft.title,
        payload: draft.payload,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error('The new proposal draft was not stored');
    return { kind: 'created', id: row.id };
  });
}

/** Later than now and later than the stored time, so two saves never share a timestamp. */
const nextUpdatedAt = (now: Date) =>
  sql`GREATEST(${now.toISOString()}::timestamp, ${
    proposalDrafts.updatedAt
  } + interval '1 millisecond')`;

export type ReplaceProposalDraftResult =
  | { ok: true; draft: ProposalDraftRecord }
  /** This person has no draft with this id in this space and of this type. */
  | { ok: false; error: 'not_found' }
  /** Saved since `expectedUpdatedAt`: nothing was written. `draft` is what is stored now. */
  | { ok: false; error: 'conflict'; draft: ProposalDraftRecord };

/**
 * Replaces a draft's whole payload (the app's autosave: the form's current values).
 *
 * With `expectedUpdatedAt`, the draft is replaced only if it was last saved at that moment. A
 * draft saved since then (another tab, an AI app) is left as it is and the answer is
 * `conflict`, so a form that holds older values never writes them over newer ones.
 */
export async function replaceProposalDraftPayload(
  {
    draftId,
    authorPersonId,
    spaceId,
    proposalType,
    title,
    payload,
    expectedUpdatedAt,
  }: {
    draftId: number;
    authorPersonId: number;
    /** The space and form the save comes from: a draft of another one is not found. */
    spaceId: number;
    proposalType: ProposalDraftTypeKey;
    title: string;
    payload: Record<string, unknown>;
    /** ISO 8601: the `updatedAt` of the draft as the form last loaded or saved it. */
    expectedUpdatedAt?: string;
  },
  { db }: DbConfig,
): Promise<ReplaceProposalDraftResult> {
  const expected =
    expectedUpdatedAt !== undefined ? new Date(expectedUpdatedAt) : undefined;
  // A time that cannot be read matches no save: nothing is written.
  const readable = !expected || !Number.isNaN(expected.getTime());
  const updated = readable
    ? await db
        .update(proposalDrafts)
        .set({ title, payload, updatedAt: nextUpdatedAt(new Date()) })
        .where(
          and(
            mine(draftId, authorPersonId),
            eq(proposalDrafts.spaceId, spaceId),
            eq(proposalDrafts.proposalType, proposalType),
            expected ? eq(proposalDrafts.updatedAt, expected) : undefined,
          ),
        )
        .returning()
    : [];
  if (updated.length === 0) {
    if (!expected) return { ok: false, error: 'not_found' };
    // Nothing was written: the draft is not this person's (or of another space or type), or
    // it was saved since. Read as this person, so someone else's draft stays not found.
    const current = await findProposalDraft(
      { draftId, authorPersonId },
      { db },
    );
    if (
      !current ||
      current.spaceId !== spaceId ||
      current.proposalType !== proposalType
    ) {
      return { ok: false, error: 'not_found' };
    }
    return new Date(current.updatedAt).getTime() !== expected.getTime()
      ? { ok: false, error: 'conflict', draft: current }
      : { ok: false, error: 'not_found' };
  }
  const draft = await findProposalDraft({ draftId, authorPersonId }, { db });
  return draft ? { ok: true, draft } : { ok: false, error: 'not_found' };
}

export type MergeProposalDraftResult =
  | { ok: true; draft: ProposalDraftRecord }
  | { ok: false; error: 'not_found' | 'conflict' | 'too_large' };

/**
 * Changes some fields of a draft and leaves the rest as stored: `fields` are set, `cleared` are
 * removed. One statement, so a save from the app that lands at the same moment is never half
 * overwritten. With `expectedUpdatedAt`, the draft is changed only if it was last saved at that
 * moment; otherwise the answer is `conflict` and nothing is written. A change that would make
 * the stored draft larger than `PROPOSAL_DRAFT_STORED_MAX_BYTES` is `too_large`, and nothing
 * is written either.
 */
export async function mergeProposalDraftFields(
  {
    draftId,
    authorPersonId,
    fields,
    cleared,
    expectedUpdatedAt,
  }: {
    draftId: number;
    authorPersonId: number;
    fields: Record<string, unknown>;
    cleared: readonly string[];
    expectedUpdatedAt?: string;
  },
  { db }: DbConfig,
): Promise<MergeProposalDraftResult> {
  const removed =
    cleared.length > 0
      ? sql`ARRAY[${sql.join(
          cleared.map((name) => sql`${name}`),
          sql`, `,
        )}]::text[]`
      : sql`ARRAY[]::text[]`;
  const merged = sql`(${
    proposalDrafts.payload
  } - ${removed}) || ${JSON.stringify(fields)}::jsonb`;
  const titleCleared = cleared.includes('title');
  const title =
    typeof fields.title === 'string'
      ? fields.title
      : titleCleared
      ? ''
      : undefined;
  const expected =
    expectedUpdatedAt !== undefined ? new Date(expectedUpdatedAt) : undefined;
  if (expected && Number.isNaN(expected.getTime())) {
    return { ok: false, error: 'conflict' };
  }
  const updated = await db
    .update(proposalDrafts)
    .set({
      payload: merged,
      ...(title !== undefined ? { title } : {}),
      updatedAt: nextUpdatedAt(new Date()),
    })
    .where(
      and(
        mine(draftId, authorPersonId),
        expected ? eq(proposalDrafts.updatedAt, expected) : undefined,
        sql`octet_length((${merged})::text) <= ${PROPOSAL_DRAFT_STORED_MAX_BYTES}`,
      ),
    )
    .returning();
  if (updated.length === 0) {
    // Nothing was written: the draft is not this person's, was changed since, or would be too large.
    const current = await findProposalDraft(
      { draftId, authorPersonId },
      { db },
    );
    if (!current) return { ok: false, error: 'not_found' };
    if (
      expected &&
      new Date(current.updatedAt).getTime() !== expected.getTime()
    ) {
      return { ok: false, error: 'conflict' };
    }
    return { ok: false, error: 'too_large' };
  }
  const draft = await findProposalDraft({ draftId, authorPersonId }, { db });
  return draft ? { ok: true, draft } : { ok: false, error: 'not_found' };
}

/**
 * Removes a draft of this person. True when a draft was removed; false when this person has no
 * draft with this id (someone else's draft is never removed, and is not told apart from none).
 * Publishing a proposal from a draft ends here too: the draft is gone once its proposal exists.
 */
export async function removeProposalDraft(
  { draftId, authorPersonId }: { draftId: number; authorPersonId: number },
  { db }: DbConfig,
): Promise<boolean> {
  const deleted = await db
    .delete(proposalDrafts)
    .where(mine(draftId, authorPersonId))
    .returning();
  return deleted.length > 0;
}
