import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import {
  documents,
  people,
  spaceContextAgentMemories,
  spaceContextSectionMessages,
  spaceContextSections,
  type SpaceContextSection,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { isUniqueViolation } from '../../common/server/unique-violation';
import { findSpaceShellBySlug } from '../../space/server/queries';
import {
  SPACE_CONTEXT_CUSTOM_KEY_PREFIX,
  specialistForSectionKey,
  type SpaceContextSectionKey,
} from '../constants';
import type { SpaceContextSectionRecord } from '../types';
import { listSpaceContextSections } from './queries';
import { mapSectionRow } from './map-row';
import { firstMarkdownParagraph, normalizeSectionTitle } from '../markdown';
import { isPersistedWeb3ProposalId } from '../../governance/web3-proposal-id';
import { storedChatRoomId } from '../discussion-room';
import { unifyCompassDiscussionRoomsForDocument } from './link-discussion-room';

async function requireSpaceId(spaceSlug: string, db: DbConfig['db']) {
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!space) return null;
  return space;
}

/** Why a Context write was refused; routes map it to an HTTP status. */
export type SpaceContextWriteError =
  | 'not_found'
  | 'on_voting'
  | 'removed'
  | 'invalid_title'
  | 'duplicate_title'
  | 'not_allowed';

export type SpaceContextWriteResult =
  | { ok: true; section: SpaceContextSectionRecord }
  | { ok: false; error: SpaceContextWriteError };

async function findSectionRow(
  spaceId: number,
  sectionKey: SpaceContextSectionKey,
  db: DbConfig['db'],
) {
  const [row] = await db
    .select()
    .from(spaceContextSections)
    .where(
      and(
        eq(spaceContextSections.spaceId, spaceId),
        eq(spaceContextSections.sectionKey, sectionKey),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function editorName(
  personId: number | null,
  db: DbConfig['db'],
): Promise<string | null> {
  if (personId == null) return null;
  try {
    const [editor] = await db
      .select({
        name: sql<
          string | null
        >`trim(concat_ws(' ', ${people.name}, ${people.surname}))`,
      })
      .from(people)
      .where(eq(people.id, personId))
      .limit(1);
    return editor?.name?.trim() || null;
  } catch {
    return null;
  }
}

async function linkedDocumentExtras(
  row: SpaceContextSection,
  db: DbConfig['db'],
) {
  const proposalId = row.proposalDocumentId;
  const ratifiedId = row.ratifiedDocumentId;
  const ids = [proposalId, ratifiedId].filter((id): id is number => id != null);
  if (ids.length === 0) {
    return {
      proposalTitle: null,
      proposalSlug: null,
      proposalWeb3Id: null,
      ratifiedTitle: null,
      ratifiedSlug: null,
      ratifiedWeb3Id: null,
    };
  }
  const docs = await db
    .select({
      id: documents.id,
      title: documents.title,
      slug: documents.slug,
      web3ProposalId: documents.web3ProposalId,
    })
    .from(documents)
    .where(inArray(documents.id, ids));
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const proposal = proposalId != null ? byId.get(proposalId) : undefined;
  const ratified = ratifiedId != null ? byId.get(ratifiedId) : undefined;
  return {
    proposalTitle: proposal?.title ?? null,
    proposalSlug: proposal?.slug ?? null,
    proposalWeb3Id: proposal?.web3ProposalId ?? null,
    ratifiedTitle: ratified?.title ?? null,
    ratifiedSlug: ratified?.slug ?? null,
    ratifiedWeb3Id: ratified?.web3ProposalId ?? null,
  };
}

async function contributorCountForSection(
  sectionId: number,
  db: DbConfig['db'],
): Promise<number> {
  const [countRow] = await db
    .select({
      count: sql<number>`count(distinct ${spaceContextSectionMessages.personId})::int`,
    })
    .from(spaceContextSectionMessages)
    .where(
      and(
        eq(spaceContextSectionMessages.sectionId, sectionId),
        sql`${spaceContextSectionMessages.personId} is not null`,
      ),
    );
  return Number(countRow?.count) || 0;
}

async function toWriteResult(
  row: SpaceContextSection | undefined,
  db: DbConfig['db'],
): Promise<SpaceContextWriteResult> {
  if (!row) return { ok: false, error: 'not_found' };
  const [lastEditorName, documentExtras, contributorCount] = await Promise.all([
    editorName(row.updatedByPersonId, db),
    linkedDocumentExtras(row, db),
    contributorCountForSection(row.id, db),
  ]);
  const section = mapSectionRow(row, {
    lastEditorName,
    ...documentExtras,
    contributorCount,
  });
  return section ? { ok: true, section } : { ok: false, error: 'not_found' };
}

/**
 * Write the working draft. The ratified text is untouched: it only changes
 * when a proposal passes. Drafts cannot change while the section is on voting.
 */
export async function saveSpaceContextSectionDraft(
  {
    spaceSlug,
    sectionKey,
    markdown,
    personId,
  }: {
    spaceSlug: string;
    sectionKey: SpaceContextSectionKey;
    markdown: string;
    personId?: number | null;
  },
  { db }: DbConfig,
): Promise<SpaceContextWriteResult> {
  const space = await requireSpaceId(spaceSlug, db);
  if (!space) return { ok: false, error: 'not_found' };

  await listSpaceContextSections({ spaceSlug }, { db });

  let existing = await findSectionRow(space.id, sectionKey, db);
  if (!existing) return { ok: false, error: 'not_found' };
  if (existing.status === 'proposed' && existing.proposalDocumentId == null) {
    await restoreOrphanProposedSpaceContextSections(
      { spaceId: space.id },
      { db },
    );
    existing = (await findSectionRow(space.id, sectionKey, db)) ?? existing;
  }
  if (existing.status === 'proposed') return { ok: false, error: 'on_voting' };
  if (existing.removedAt != null && existing.pendingChange !== 'add') {
    return { ok: false, error: 'removed' };
  }

  const hasText = markdown.trim().length > 0;
  // Status and version come from the row being updated, and the guards are
  // repeated here: a proposal can link the section after the read above.
  const [updated] = await db
    .update(spaceContextSections)
    .set({
      markdown,
      status: hasText
        ? sql`case when ${spaceContextSections.status} = 'not_started' then 'draft' else ${spaceContextSections.status} end`
        : sql`case when ${spaceContextSections.status} = 'draft' then 'not_started' else ${spaceContextSections.status} end`,
      version: sql`${spaceContextSections.version} + 1`,
      updatedByPersonId: personId ?? existing.updatedByPersonId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(spaceContextSections.id, existing.id),
        ne(spaceContextSections.status, 'proposed'),
        or(
          isNull(spaceContextSections.removedAt),
          eq(spaceContextSections.pendingChange, 'add'),
        ),
      ),
    )
    .returning();

  if (!updated) {
    const current = await findSectionRow(space.id, sectionKey, db);
    if (!current) return { ok: false, error: 'not_found' };
    if (current.status === 'proposed') return { ok: false, error: 'on_voting' };
    return { ok: false, error: 'removed' };
  }
  return toWriteResult(updated, db);
}

function newCustomSectionKey(): SpaceContextSectionKey {
  const id = globalThis.crypto
    .randomUUID()
    .replace(/-/g, '')
    .slice(0, 12)
    .toLowerCase();
  return `${SPACE_CONTEXT_CUSTOM_KEY_PREFIX}${id}`;
}

/**
 * Suggest a new section, or restoring one a passed proposal removed. The
 * suggestion is a draft; it joins the official Context when its proposal passes.
 */
export async function suggestSpaceContextSection(
  input:
    | {
        spaceSlug: string;
        title: string;
        markdown?: string;
        personId?: number | null;
      }
    | {
        spaceSlug: string;
        restoreSectionKey: SpaceContextSectionKey;
        personId?: number | null;
      },
  { db }: DbConfig,
): Promise<SpaceContextWriteResult> {
  const space = await requireSpaceId(input.spaceSlug, db);
  if (!space) return { ok: false, error: 'not_found' };
  const overview = await listSpaceContextSections(
    { spaceSlug: input.spaceSlug },
    { db },
  );
  if (!overview) return { ok: false, error: 'not_found' };

  if ('restoreSectionKey' in input) {
    const row = await findSectionRow(space.id, input.restoreSectionKey, db);
    if (!row) return { ok: false, error: 'not_found' };
    if (row.removedAt == null || row.pendingChange != null) {
      return { ok: false, error: 'not_allowed' };
    }
    const [updated] = await db
      .update(spaceContextSections)
      .set({
        pendingChange: 'add',
        status: row.markdown.trim() ? 'draft' : 'not_started',
        updatedByPersonId: input.personId ?? row.updatedByPersonId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(spaceContextSections.id, row.id),
          isNotNull(spaceContextSections.removedAt),
          isNull(spaceContextSections.pendingChange),
          ne(spaceContextSections.status, 'proposed'),
        ),
      )
      .returning();
    if (!updated) return { ok: false, error: 'not_allowed' };
    return toWriteResult(updated, db);
  }

  const title = normalizeSectionTitle(input.title);
  if (!title) return { ok: false, error: 'invalid_title' };
  const taken = new Set(
    [
      ...overview.sections.map((section) => section.title),
      ...overview.removedSections.map((section) => section.title),
    ].map((value) => value.trim().toLowerCase()),
  );
  if (taken.has(title.toLowerCase())) {
    return { ok: false, error: 'duplicate_title' };
  }

  const markdown = input.markdown?.trim() ?? '';
  try {
    const [created] = await db
      .insert(spaceContextSections)
      .values({
        spaceId: space.id,
        sectionKey: newCustomSectionKey(),
        title,
        markdown,
        status: markdown ? 'draft' : 'not_started',
        pendingChange: 'add',
        updatedByPersonId: input.personId ?? null,
      })
      .returning();
    return toWriteResult(created, db);
  } catch (error) {
    if (isUniqueViolation(error, 'space_context_sections_space_title_unique')) {
      return { ok: false, error: 'duplicate_title' };
    }
    throw error;
  }
}

/** Suggest removing a section from the official Context, or withdraw that suggestion. */
export async function setSpaceContextSectionRemovalSuggested(
  {
    spaceSlug,
    sectionKey,
    suggested,
    personId,
  }: {
    spaceSlug: string;
    sectionKey: SpaceContextSectionKey;
    suggested: boolean;
    personId?: number | null;
  },
  { db }: DbConfig,
): Promise<SpaceContextWriteResult> {
  const space = await requireSpaceId(spaceSlug, db);
  if (!space) return { ok: false, error: 'not_found' };
  const row = await findSectionRow(space.id, sectionKey, db);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.status === 'proposed') return { ok: false, error: 'on_voting' };
  if (row.removedAt != null || row.pendingChange === 'add') {
    return { ok: false, error: 'not_allowed' };
  }
  const [updated] = await db
    .update(spaceContextSections)
    .set({
      pendingChange: suggested ? 'remove' : null,
      updatedByPersonId: personId ?? row.updatedByPersonId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(spaceContextSections.id, row.id),
        ne(spaceContextSections.status, 'proposed'),
        isNull(spaceContextSections.removedAt),
        or(
          isNull(spaceContextSections.pendingChange),
          ne(spaceContextSections.pendingChange, 'add'),
        ),
      ),
    )
    .returning();
  if (!updated) return { ok: false, error: 'on_voting' };
  return toWriteResult(updated, db);
}

class SpaceContextWriteRefusal extends Error {
  readonly result: Extract<SpaceContextWriteResult, { ok: false }>;
  constructor(result: Extract<SpaceContextWriteResult, { ok: false }>) {
    super(result.error);
    this.name = 'SpaceContextWriteRefusal';
    this.result = result;
  }
}

/**
 * Write the working draft and/or the removal flag. When both are given they
 * run in one transaction (same pattern as ratification at 570), so a refused
 * removal does not leave a draft change behind.
 */
export async function updateSpaceContextSection(
  {
    spaceSlug,
    sectionKey,
    markdown,
    pendingChange,
    personId,
  }: {
    spaceSlug: string;
    sectionKey: SpaceContextSectionKey;
    markdown?: string;
    pendingChange?: 'remove' | null;
    personId?: number | null;
  },
  { db }: DbConfig,
): Promise<SpaceContextWriteResult> {
  const apply = async (
    tx: DbConfig['db'],
  ): Promise<SpaceContextWriteResult> => {
    let result: SpaceContextWriteResult | null = null;
    if (markdown !== undefined) {
      result = await saveSpaceContextSectionDraft(
        { spaceSlug, sectionKey, markdown, personId },
        { db: tx },
      );
      if (!result.ok) return result;
    }
    if (pendingChange !== undefined) {
      result = await setSpaceContextSectionRemovalSuggested(
        {
          spaceSlug,
          sectionKey,
          suggested: pendingChange === 'remove',
          personId,
        },
        { db: tx },
      );
    }
    return result ?? { ok: false, error: 'not_found' };
  };

  const both = markdown !== undefined && pendingChange !== undefined;
  const transactional = db as DbConfig['db'] & {
    transaction?: (
      fn: (tx: DbConfig['db']) => Promise<SpaceContextWriteResult>,
    ) => Promise<SpaceContextWriteResult>;
  };
  if (both && typeof transactional.transaction === 'function') {
    try {
      return await transactional.transaction(async (tx) => {
        const result = await apply(tx);
        if (!result.ok) throw new SpaceContextWriteRefusal(result);
        return result;
      });
    } catch (error) {
      if (error instanceof SpaceContextWriteRefusal) return error.result;
      throw error;
    }
  }
  return apply(db);
}

/**
 * Withdraw a suggested addition. A new section that was never ratified is
 * deleted; a suggested restore leaves the section removed.
 */
export async function discardSpaceContextSectionSuggestion(
  {
    spaceSlug,
    sectionKey,
  }: { spaceSlug: string; sectionKey: SpaceContextSectionKey },
  { db }: DbConfig,
): Promise<{ ok: true } | { ok: false; error: SpaceContextWriteError }> {
  const space = await requireSpaceId(spaceSlug, db);
  if (!space) return { ok: false, error: 'not_found' };
  const row = await findSectionRow(space.id, sectionKey, db);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.pendingChange !== 'add') return { ok: false, error: 'not_allowed' };
  if (row.status === 'proposed') return { ok: false, error: 'on_voting' };

  if (row.removedAt == null && row.ratifiedDocumentId == null) {
    const deleted = await db
      .delete(spaceContextSections)
      .where(
        and(
          eq(spaceContextSections.id, row.id),
          eq(spaceContextSections.pendingChange, 'add'),
          ne(spaceContextSections.status, 'proposed'),
        ),
      )
      .returning();
    if (deleted.length === 0) return { ok: false, error: 'on_voting' };
    return { ok: true };
  }
  const [updated] = await db
    .update(spaceContextSections)
    .set({ pendingChange: null, updatedAt: new Date() })
    .where(
      and(
        eq(spaceContextSections.id, row.id),
        eq(spaceContextSections.pendingChange, 'add'),
        ne(spaceContextSections.status, 'proposed'),
      ),
    )
    .returning();
  if (!updated) return { ok: false, error: 'on_voting' };
  return { ok: true };
}

/**
 * Keep the first discussion room stored for a section. When two members open
 * the section at once, the later room loses and both land in the stored one.
 */
export async function setSpaceContextSectionChatRoom(
  {
    spaceSlug,
    sectionKey,
    chatRoomId,
  }: {
    spaceSlug: string;
    sectionKey: SpaceContextSectionKey;
    chatRoomId: string;
  },
  { db }: DbConfig,
): Promise<string | null> {
  const space = await requireSpaceId(spaceSlug, db);
  if (!space) return null;

  await listSpaceContextSections({ spaceSlug }, { db });

  const sectionWhere = and(
    eq(spaceContextSections.spaceId, space.id),
    eq(spaceContextSections.sectionKey, sectionKey),
  );
  const [claimed] = await db
    .update(spaceContextSections)
    .set({ chatRoomId })
    .where(and(sectionWhere, isNull(spaceContextSections.chatRoomId)))
    .returning();

  const [existing] = claimed
    ? [claimed]
    : await db
        .select({
          chatRoomId: spaceContextSections.chatRoomId,
          proposalDocumentId: spaceContextSections.proposalDocumentId,
          ratifiedDocumentId: spaceContextSections.ratifiedDocumentId,
        })
        .from(spaceContextSections)
        .where(sectionWhere)
        .limit(1);
  const kept =
    storedChatRoomId(existing?.chatRoomId) ?? storedChatRoomId(chatRoomId);
  if (kept && existing) {
    const documentIds = [
      existing.proposalDocumentId,
      existing.ratifiedDocumentId,
    ].filter((id): id is number => typeof id === 'number');
    for (const documentId of [...new Set(documentIds)]) {
      await unifyCompassDiscussionRoomsForDocument({ documentId }, { db });
    }
  }
  return kept;
}

export async function saveSpaceContextAgentMemory(
  {
    spaceSlug,
    sectionKey,
    memoryMarkdown,
  }: {
    spaceSlug: string;
    sectionKey: SpaceContextSectionKey;
    memoryMarkdown: string;
  },
  { db }: DbConfig,
): Promise<boolean> {
  const space = await requireSpaceId(spaceSlug, db);
  if (!space) return false;
  const agentKey = specialistForSectionKey(sectionKey).agentKey;

  await db
    .insert(spaceContextAgentMemories)
    .values({
      spaceId: space.id,
      sectionKey,
      agentKey,
      memoryMarkdown,
    })
    .onConflictDoUpdate({
      target: [
        spaceContextAgentMemories.spaceId,
        spaceContextAgentMemories.sectionKey,
        spaceContextAgentMemories.agentKey,
      ],
      set: {
        memoryMarkdown,
        updatedAt: new Date(),
      },
    });
  return true;
}

export async function markSpaceContextSectionsProposed(
  {
    spaceSlug,
    sectionKeys,
    documentId,
    personId,
  }: {
    spaceSlug: string;
    sectionKeys: SpaceContextSectionKey[];
    documentId: number;
    personId?: number | null;
  },
  { db }: DbConfig,
): Promise<SpaceContextSectionRecord[]> {
  const space = await requireSpaceId(spaceSlug, db);
  if (!space) return [];

  const [document] = await db
    .select({
      id: documents.id,
      spaceId: documents.spaceId,
      web3ProposalId: documents.web3ProposalId,
    })
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);
  if (!document || document.spaceId !== space.id) return [];
  // Compass On voting is the same list as Agreements: a documents row
  // without web3ProposalId never appears there, so do not flip the card.
  if (!isPersistedWeb3ProposalId(document.web3ProposalId)) return [];

  const candidates = await db
    .select()
    .from(spaceContextSections)
    .where(
      and(
        eq(spaceContextSections.spaceId, space.id),
        inArray(spaceContextSections.sectionKey, sectionKeys),
      ),
    );
  const ids = candidates
    .filter(
      (row) =>
        (row.removedAt == null || row.pendingChange === 'add') &&
        (row.status !== 'proposed' || row.proposalDocumentId === documentId),
    )
    .map((row) => row.id);
  if (ids.length === 0) return [];

  const updated = await db
    .update(spaceContextSections)
    .set({
      status: 'proposed',
      proposalDocumentId: documentId,
      updatedByPersonId: personId ?? null,
      updatedAt: new Date(),
    })
    .where(inArray(spaceContextSections.id, ids))
    .returning();

  await unifyCompassDiscussionRoomsForDocument({ documentId }, { db });

  return updated
    .map((row) => mapSectionRow(row))
    .filter((row): row is SpaceContextSectionRecord => row != null);
}

export async function ratifySpaceContextSectionsByDocumentId(
  {
    documentId,
    web3ProposalId,
  }: { documentId?: number; web3ProposalId?: number },
  { db }: DbConfig,
): Promise<number> {
  let ids: number[] = [];
  if (documentId != null) {
    const rows = await db
      .select({ id: spaceContextSections.id })
      .from(spaceContextSections)
      .where(eq(spaceContextSections.proposalDocumentId, documentId));
    ids = rows.map((row) => row.id);
  } else if (web3ProposalId != null) {
    const rows = await db
      .select({ id: spaceContextSections.id })
      .from(spaceContextSections)
      .innerJoin(
        documents,
        eq(documents.id, spaceContextSections.proposalDocumentId),
      )
      .where(eq(documents.web3ProposalId, web3ProposalId));
    ids = rows.map((row) => row.id);
  }
  if (ids.length === 0) return 0;

  const [document] = documentId
    ? await db
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.id, documentId))
        .limit(1)
    : await db
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.web3ProposalId, web3ProposalId ?? -1))
        .limit(1);

  const changes = await db
    .select({
      id: spaceContextSections.id,
      pendingChange: spaceContextSections.pendingChange,
    })
    .from(spaceContextSections)
    .where(inArray(spaceContextSections.id, ids));
  const removalIds = changes
    .filter((row) => row.pendingChange === 'remove')
    .map((row) => row.id);
  const ratifyIds = changes
    .filter((row) => row.pendingChange !== 'remove')
    .map((row) => row.id);
  const now = new Date();

  const apply = async (tx: DbConfig['db']) => {
    if (ratifyIds.length > 0) {
      await tx
        .update(spaceContextSections)
        .set({
          status: 'ratified',
          ratifiedDocumentId: document?.id ?? null,
          ratifiedAt: now,
          ratifiedMarkdown: sql`${spaceContextSections.markdown}`,
          proposalDocumentId: null,
          pendingChange: null,
          removedAt: null,
          updatedAt: now,
        })
        .where(inArray(spaceContextSections.id, ratifyIds));
    }

    if (removalIds.length > 0) {
      await tx
        .update(spaceContextSections)
        .set({
          removedAt: now,
          pendingChange: null,
          status: sql`case
          when ${spaceContextSections.ratifiedDocumentId} is not null then 'ratified'
          when trim(coalesce(${spaceContextSections.markdown}, '')) = '' then 'not_started'
          else 'draft'
        end`,
          proposalDocumentId: null,
          updatedAt: now,
        })
        .where(inArray(spaceContextSections.id, removalIds));
    }
  };

  // neon-http has no transaction; the serverless pool used in the app does.
  const transactional = db as DbConfig['db'] & {
    transaction?: (fn: (tx: DbConfig['db']) => Promise<void>) => Promise<void>;
  };
  if (typeof transactional.transaction === 'function') {
    await transactional.transaction(apply);
  } else {
    await apply(db);
  }

  if (document?.id != null) {
    await unifyCompassDiscussionRoomsForDocument(
      { documentId: document.id },
      { db },
    );
  }

  return ids.length;
}

export async function revertSpaceContextSectionsByDocumentId(
  { documentId }: { documentId: number },
  { db }: DbConfig,
): Promise<number> {
  const result = await db
    .update(spaceContextSections)
    .set({
      markdown: sql`case
        when ${spaceContextSections.ratifiedDocumentId} is not null
          and ${spaceContextSections.ratifiedMarkdown} is not null
          then ${spaceContextSections.ratifiedMarkdown}
        else ${spaceContextSections.markdown}
      end`,
      status: sql`case
        when ${spaceContextSections.ratifiedDocumentId} is not null
          and ${spaceContextSections.ratifiedMarkdown} is not null
          then 'ratified'
        when ${spaceContextSections.ratifiedDocumentId} is not null
          and coalesce(${
            spaceContextSections.markdown
          }, '') ~ ${'^\\s*$'} then 'not_started'
        when ${spaceContextSections.ratifiedDocumentId} is not null then 'draft'
        else 'rejected'
      end`,
      proposalDocumentId: sql`case
        when ${spaceContextSections.ratifiedDocumentId} is not null then null
        else ${spaceContextSections.proposalDocumentId}
      end`,
      updatedAt: new Date(),
    })
    .where(eq(spaceContextSections.proposalDocumentId, documentId))
    .returning();
  return result.length;
}

/** Restore the pre-proposal card after Withdraw. Not rejected: Agreements omit withdrawn rows. */
function withdrawnProposalRestoreSet() {
  return {
    status: sql`case
      when ${spaceContextSections.ratifiedDocumentId} is not null
        and ${spaceContextSections.ratifiedMarkdown} is not null
        then 'ratified'
      when coalesce(${
        spaceContextSections.markdown
      }, '') ~ ${'^\\s*$'} then 'not_started'
      else 'draft'
    end`,
    proposalDocumentId: null,
    updatedAt: new Date(),
  };
}

/**
 * Must run before the documents row is deleted (`ON DELETE SET NULL`).
 * Quests delete the proposed quest in the same moment.
 */
export async function restoreSpaceContextSectionsAfterWithdrawnProposal(
  { documentId }: { documentId: number },
  { db }: DbConfig,
): Promise<number> {
  const result = await db
    .update(spaceContextSections)
    .set(withdrawnProposalRestoreSet())
    .where(
      and(
        eq(spaceContextSections.proposalDocumentId, documentId),
        eq(spaceContextSections.status, 'proposed'),
      ),
    )
    .returning();
  return result.length;
}

/** Heal cards whose proposal row is already gone (Withdraw after SET NULL). */
export async function restoreOrphanProposedSpaceContextSections(
  { spaceId }: { spaceId: number },
  { db }: DbConfig,
): Promise<number> {
  const result = await db
    .update(spaceContextSections)
    .set(withdrawnProposalRestoreSet())
    .where(
      and(
        eq(spaceContextSections.spaceId, spaceId),
        eq(spaceContextSections.status, 'proposed'),
        isNull(spaceContextSections.proposalDocumentId),
      ),
    )
    .returning();
  return result.length;
}

export function leadFromSectionMarkdown(markdown: string): string {
  return firstMarkdownParagraph(markdown);
}
