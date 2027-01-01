import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import {
  documents,
  spaceCoreContributorUpdates,
  spaceCoreContributors,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import {
  originToColumns,
  originViewFromColumns,
  type Origin,
} from '../../origin';
import { findPersonByWeb3Address } from '../../people/server/queries';
import { findSpaceById } from '../../space/server/queries';
import {
  addDuration,
  CORE_CONTRIBUTOR_DOCUMENT_LABEL,
  frequencyFromCompensationPeriod,
  isCoreContributorDurationUnit,
} from '../constants';
import type { CreateCoreContributorRoleInput } from '../validation';
import { schemaCreateCoreContributorRole } from '../validation';
import {
  getSpaceCoreContributorByDocumentId,
  listSpaceCoreContributors,
} from './queries';
import type {
  CoreContributorRecord,
  CoreContributorUpdateLink,
  CoreContributorUpdateRecord,
} from '../types';

export type CoreContributorWriteConfig = DbConfig & { origin: Origin };

export type ReadOnChainMemberAddresses = (
  web3SpaceId: number,
) => Promise<readonly string[]>;

export type CreateCoreContributorRoleResult =
  | { ok: true; contributor: CoreContributorRecord }
  | {
      ok: false;
      error:
        | 'not_found'
        | 'invalid_input'
        | 'not_a_member'
        | 'membership_unverified'
        | 'conflict'
        | 'wrong_label'
        | 'already_submitted';
    };

function sameAddress(left: string, right: string) {
  return left.toLowerCase() === right.toLowerCase();
}

export async function createCoreContributorRole(
  input: CreateCoreContributorRoleInput,
  {
    db,
    origin,
    readOnChainMemberAddresses,
  }: CoreContributorWriteConfig & {
    readOnChainMemberAddresses: ReadOnChainMemberAddresses;
  },
): Promise<CreateCoreContributorRoleResult> {
  const originColumns = originToColumns(origin);
  const parsed = schemaCreateCoreContributorRole.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid_input' };

  const data = parsed.data;
  const person = await findPersonByWeb3Address(
    { address: data.recipient },
    { db },
  );
  if (!person) return { ok: false, error: 'not_a_member' };

  const space = await findSpaceById({ id: data.spaceId }, { db });
  if (space?.web3SpaceId == null) {
    return { ok: false, error: 'membership_unverified' };
  }
  let onChainMembers: readonly string[];
  try {
    onChainMembers = await readOnChainMemberAddresses(space.web3SpaceId);
  } catch {
    return { ok: false, error: 'membership_unverified' };
  }
  if (!onChainMembers.some((address) => sameAddress(address, data.recipient))) {
    return { ok: false, error: 'not_a_member' };
  }

  const [document] = await db
    .select({
      id: documents.id,
      spaceId: documents.spaceId,
      label: documents.label,
      web3ProposalId: documents.web3ProposalId,
    })
    .from(documents)
    .where(eq(documents.id, data.documentId))
    .limit(1);
  if (!document || document.spaceId !== data.spaceId) {
    return { ok: false, error: 'not_found' };
  }
  if (document.label !== CORE_CONTRIBUTOR_DOCUMENT_LABEL) {
    return { ok: false, error: 'wrong_label' };
  }
  if (document.web3ProposalId != null) {
    return { ok: false, error: 'already_submitted' };
  }

  const existing = await getSpaceCoreContributorByDocumentId(
    { documentId: data.documentId },
    { db },
  );
  if (existing) return { ok: false, error: 'conflict' };

  const responsibilities = data.responsibilities.map((row) => row.text.trim());
  const payouts = data.payouts.map((row) => ({
    amount: String(row.amount),
    token: String(row.token),
  }));

  const [inserted] = await db
    .insert(spaceCoreContributors)
    .values({
      spaceId: data.spaceId,
      personId: person.id,
      documentId: data.documentId,
      roleTitle: data.roleTitle.trim(),
      durationValue: data.durationValue,
      durationUnit: data.durationUnit,
      timeCommitmentPercent: data.timeCommitmentPercent,
      frequency:
        data.frequency ??
        frequencyFromCompensationPeriod(data.compensationPeriod),
      compensationPeriod: data.compensationPeriod ?? null,
      payouts,
      responsibilities,
      status: 'proposed',
      creatorPersonId: data.creatorPersonId ?? null,
      ...originColumns,
    })
    .returning();

  if (!inserted) return { ok: false, error: 'invalid_input' };

  const record = await getSpaceCoreContributorByDocumentId(
    { documentId: inserted.documentId },
    { db },
  );
  if (!record) return { ok: false, error: 'not_found' };
  return { ok: true, contributor: record };
}

export async function activateCoreContributorByDocumentId(
  { documentId, at }: { documentId: number; at?: Date },
  { db }: DbConfig,
): Promise<number> {
  const [row] = await db
    .select()
    .from(spaceCoreContributors)
    .where(eq(spaceCoreContributors.documentId, documentId))
    .limit(1);
  if (!row || row.status === 'active') return 0;
  if (row.status === 'rejected' || row.status === 'expired') return 0;
  if (!isCoreContributorDurationUnit(row.durationUnit)) return 0;

  const startsAt = at ?? new Date();
  const endsAt = addDuration(startsAt, row.durationValue, row.durationUnit);
  const status = endsAt.getTime() <= Date.now() ? 'expired' : 'active';

  const updated = await db
    .update(spaceCoreContributors)
    .set({
      status,
      startsAt,
      endsAt,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(spaceCoreContributors.id, row.id),
        eq(spaceCoreContributors.status, 'proposed'),
      ),
    )
    .returning();

  return updated.length;
}

export async function rejectCoreContributorByDocumentId(
  { documentId }: { documentId: number },
  { db }: DbConfig,
): Promise<number> {
  const updated = await db
    .update(spaceCoreContributors)
    .set({
      status: 'rejected',
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(spaceCoreContributors.documentId, documentId),
        eq(spaceCoreContributors.status, 'proposed'),
      ),
    )
    .returning();
  return updated.length;
}

export async function expireEndedCoreContributors(
  { spaceSlug }: { spaceSlug: string },
  { db }: DbConfig,
): Promise<number> {
  const overview = await listSpaceCoreContributors({ spaceSlug }, { db });
  if (!overview) return 0;
  const expiredIds = overview.contributors
    .filter((row) => row.status === 'expired')
    .map((row) => row.id);
  if (expiredIds.length === 0) return 0;
  const updated = await db
    .update(spaceCoreContributors)
    .set({
      status: 'expired',
      updatedAt: new Date(),
    })
    .where(
      and(
        inArray(spaceCoreContributors.id, expiredIds),
        eq(spaceCoreContributors.status, 'active'),
      ),
    )
    .returning();
  return updated.length;
}

const DUPLICATE_WINDOW_MS = 10 * 60_000;

function normaliseUpdateText(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function mapStoredUpdate(
  row: typeof spaceCoreContributorUpdates.$inferSelect,
): CoreContributorUpdateRecord {
  const links = Array.isArray(row.links)
    ? row.links.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const link = item as Record<string, unknown>;
        const label = typeof link.label === 'string' ? link.label.trim() : '';
        const url = typeof link.url === 'string' ? link.url.trim() : '';
        if (!label || !url) return [];
        return [{ label, url }];
      })
    : [];
  const created =
    row.createdAt instanceof Date
      ? row.createdAt.toISOString()
      : new Date(row.createdAt).toISOString();
  return {
    id: row.id,
    spaceId: row.spaceId,
    personId: row.personId,
    authorPersonId: row.authorPersonId,
    authorName: row.authorName,
    authorAvatarUrl: row.authorAvatarUrl,
    text: row.text,
    links,
    createdAt: created,
    origin: originViewFromColumns(row),
  };
}

export async function storeCoreContributorUpdate(
  {
    spaceId,
    personId,
    text,
    links,
    actor,
  }: {
    spaceId: number;
    personId: number;
    text: string;
    links: CoreContributorUpdateLink[];
    actor: {
      id: number;
      name: string;
      avatarUrl: string | null;
    };
  },
  { db, origin }: CoreContributorWriteConfig,
): Promise<{
  ok: true;
  update: CoreContributorUpdateRecord;
  duplicate: boolean;
}> {
  const originColumns = originToColumns(origin);
  const trimmed = text.trim();
  const fingerprint = normaliseUpdateText(trimmed);
  const since = new Date(Date.now() - DUPLICATE_WINDOW_MS);
  const recent = await db
    .select()
    .from(spaceCoreContributorUpdates)
    .where(
      and(
        eq(spaceCoreContributorUpdates.spaceId, spaceId),
        eq(spaceCoreContributorUpdates.personId, personId),
        eq(spaceCoreContributorUpdates.authorPersonId, actor.id),
        gte(spaceCoreContributorUpdates.createdAt, since),
      ),
    )
    .orderBy(desc(spaceCoreContributorUpdates.createdAt))
    .limit(20);
  const existing = recent.find(
    (row) => normaliseUpdateText(row.text) === fingerprint,
  );
  if (existing) {
    return { ok: true, update: mapStoredUpdate(existing), duplicate: true };
  }

  const [inserted] = await db
    .insert(spaceCoreContributorUpdates)
    .values({
      spaceId,
      personId,
      authorPersonId: actor.id,
      authorName: actor.name,
      authorAvatarUrl: actor.avatarUrl,
      text: trimmed,
      links,
      ...originColumns,
    })
    .returning();
  if (!inserted) {
    throw new Error('core contributor update insert returned no row');
  }
  return { ok: true, update: mapStoredUpdate(inserted), duplicate: false };
}
