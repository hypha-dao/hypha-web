import { and, desc, eq, gte, inArray, lte, max, sql } from 'drizzle-orm';
import {
  documents,
  people,
  spaceCoreContributors,
  spaceCoreContributorUpdates,
  spaces,
  type SpaceCoreContributor,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { originViewFromColumns } from '../../origin';
import { findSpaceShellBySlug } from '../../space/server/queries';
import {
  isCoreContributorCompensationPeriod,
  isCoreContributorDurationUnit,
  isCoreContributorFrequency,
  isCoreContributorStatus,
  isCoreContributorTimeCommitmentPercent,
  type CoreContributorStatus,
} from '../constants';
import type {
  CoreContributorPerson,
  CoreContributorPayout,
  CoreContributorRecord,
  CoreContributorUpdateLink,
  CoreContributorUpdateRecord,
  SpaceCoreContributorsOverview,
} from '../types';

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function parsePayouts(value: unknown): CoreContributorPayout[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const amount = typeof row.amount === 'string' ? row.amount.trim() : '';
    const token = typeof row.token === 'string' ? row.token.trim() : '';
    if (!amount || !token) return [];
    return [{ amount, token }];
  });
}

function parseResponsibilities(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== 'string') return [];
    const text = item.trim();
    return text ? [text] : [];
  });
}

function parseLinks(value: unknown): CoreContributorUpdateLink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const label = typeof row.label === 'string' ? row.label.trim() : '';
    const url = typeof row.url === 'string' ? row.url.trim() : '';
    if (!label || !url) return [];
    return [{ label, url }];
  });
}

function mapUpdate(
  row: typeof spaceCoreContributorUpdates.$inferSelect,
): CoreContributorUpdateRecord {
  return {
    id: row.id,
    spaceId: row.spaceId,
    personId: row.personId,
    authorPersonId: row.authorPersonId,
    authorName: row.authorName,
    authorAvatarUrl: row.authorAvatarUrl,
    text: row.text,
    links: parseLinks(row.links),
    createdAt: toIso(row.createdAt) ?? new Date(0).toISOString(),
    origin: originViewFromColumns(row),
  };
}

function mapPerson(row: {
  id: number;
  slug: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  address: string | null;
}): CoreContributorPerson {
  return {
    id: row.id,
    slug: row.slug ?? String(row.id),
    name: row.name ?? '',
    surname: row.surname ?? '',
    nickname: row.nickname,
    avatarUrl: row.avatarUrl,
    address: row.address,
  };
}

function effectiveStatus(
  row: SpaceCoreContributor,
  now: Date,
): CoreContributorStatus {
  const stored = isCoreContributorStatus(row.status) ? row.status : 'proposed';
  if (stored !== 'active') return stored;
  const endsAt = row.endsAt ? new Date(row.endsAt) : null;
  if (
    endsAt &&
    !Number.isNaN(endsAt.getTime()) &&
    endsAt.getTime() <= now.getTime()
  ) {
    return 'expired';
  }
  return 'active';
}

function mapRow(
  row: SpaceCoreContributor,
  extras: {
    spaceSlug: string;
    documentSlug: string | null;
    person: CoreContributorPerson;
  },
  now: Date,
): CoreContributorRecord | null {
  if (!isCoreContributorDurationUnit(row.durationUnit)) return null;
  // The period is optional: a role without one is listed, with none.
  const compensationPeriod = row.compensationPeriod ?? null;
  if (
    compensationPeriod !== null &&
    !isCoreContributorCompensationPeriod(compensationPeriod)
  ) {
    return null;
  }
  return {
    id: row.id,
    spaceId: row.spaceId,
    spaceSlug: extras.spaceSlug,
    documentId: row.documentId,
    documentSlug: extras.documentSlug,
    person: extras.person,
    roleTitle: row.roleTitle,
    durationValue: row.durationValue,
    durationUnit: row.durationUnit,
    timeCommitmentPercent: isCoreContributorTimeCommitmentPercent(
      row.timeCommitmentPercent,
    )
      ? row.timeCommitmentPercent
      : null,
    frequency: isCoreContributorFrequency(row.frequency)
      ? row.frequency
      : 'monthly',
    compensationPeriod,
    payouts: parsePayouts(row.payouts),
    responsibilities: parseResponsibilities(row.responsibilities),
    status: effectiveStatus(row, now),
    startsAt: toIso(row.startsAt),
    endsAt: toIso(row.endsAt),
    creatorPersonId: row.creatorPersonId,
    createdAt: toIso(row.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIso(row.updatedAt) ?? new Date(0).toISOString(),
    origin: originViewFromColumns(row),
  };
}

export async function listSpaceCoreContributors(
  { spaceSlug }: { spaceSlug: string },
  { db }: DbConfig,
): Promise<SpaceCoreContributorsOverview | null> {
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!space) return null;

  const rows = await db
    .select()
    .from(spaceCoreContributors)
    .where(eq(spaceCoreContributors.spaceId, space.id))
    .orderBy(desc(spaceCoreContributors.createdAt));

  if (rows.length === 0) {
    return { spaceSlug, contributors: [] };
  }

  const personIds = [...new Set(rows.map((row) => row.personId))];
  const documentIds = [...new Set(rows.map((row) => row.documentId))];
  const [personRows, documentRows] = await Promise.all([
    db
      .select({
        id: people.id,
        slug: people.slug,
        name: people.name,
        surname: people.surname,
        nickname: people.nickname,
        avatarUrl: people.avatarUrl,
        address: people.address,
      })
      .from(people)
      .where(inArray(people.id, personIds)),
    db
      .select({
        id: documents.id,
        slug: documents.slug,
      })
      .from(documents)
      .where(inArray(documents.id, documentIds)),
  ]);

  const personById = new Map(personRows.map((row) => [row.id, row]));
  const documentById = new Map(documentRows.map((row) => [row.id, row]));
  const now = new Date();

  const contributors = rows.flatMap((row) => {
    const personRow = personById.get(row.personId);
    if (!personRow) return [];
    const mapped = mapRow(
      row,
      {
        spaceSlug,
        documentSlug: documentById.get(row.documentId)?.slug ?? null,
        person: mapPerson(personRow),
      },
      now,
    );
    return mapped ? [mapped] : [];
  });

  return { spaceSlug, contributors };
}

export async function listActiveSpaceCoreContributors(
  { spaceSlug }: { spaceSlug: string },
  { db }: DbConfig,
): Promise<SpaceCoreContributorsOverview | null> {
  const overview = await listSpaceCoreContributors({ spaceSlug }, { db });
  if (!overview) return null;
  return {
    spaceSlug: overview.spaceSlug,
    contributors: overview.contributors.filter(
      (row) => row.status === 'active',
    ),
  };
}

export async function getSpaceCoreContributorByPersonSlug(
  {
    spaceSlug,
    personSlug,
  }: {
    spaceSlug: string;
    personSlug: string;
  },
  { db }: DbConfig,
): Promise<{
  spaceSlug: string;
  person: CoreContributorPerson;
  roles: CoreContributorRecord[];
  updates: CoreContributorUpdateRecord[];
} | null> {
  const overview = await listSpaceCoreContributors({ spaceSlug }, { db });
  if (!overview) return null;
  const roles = overview.contributors.filter(
    (row) => row.person.slug === personSlug,
  );
  const person = roles[0]?.person;
  if (!person) return null;
  const updates = await listSpaceCoreContributorUpdates(
    { spaceId: roles[0]!.spaceId, personId: person.id },
    { db },
  );
  return { spaceSlug, person, roles, updates: updates.items };
}

export async function listSpaceCoreContributorUpdates(
  {
    spaceId,
    personId,
    since,
    until,
    offset = 0,
    limit = 100,
  }: {
    spaceId: number;
    personId: number;
    since?: Date;
    until?: Date;
    offset?: number;
    limit?: number;
  },
  { db }: DbConfig,
): Promise<{ items: CoreContributorUpdateRecord[]; total: number }> {
  const filters = [
    eq(spaceCoreContributorUpdates.spaceId, spaceId),
    eq(spaceCoreContributorUpdates.personId, personId),
  ];
  if (since) filters.push(gte(spaceCoreContributorUpdates.createdAt, since));
  if (until) filters.push(lte(spaceCoreContributorUpdates.createdAt, until));
  const where = and(...filters);

  const [countRow] = await db
    .select({
      count: sql<number>`cast(count(*) as int)`,
    })
    .from(spaceCoreContributorUpdates)
    .where(where);
  const total = countRow?.count ?? 0;

  const rows = await db
    .select()
    .from(spaceCoreContributorUpdates)
    .where(where)
    .orderBy(desc(spaceCoreContributorUpdates.createdAt))
    .offset(Math.max(offset, 0))
    .limit(Math.max(limit, 1));

  return { items: rows.map(mapUpdate), total };
}

/**
 * When each person last posted an activity update in a space (ISO time), keyed
 * by person id. One grouped read for the whole space, so a caller never reads
 * updates person by person. A person with no update has no entry.
 */
export async function listSpaceCoreContributorLatestUpdateTimes(
  { spaceId }: { spaceId: number },
  { db }: DbConfig,
): Promise<Record<number, string>> {
  const rows = await db
    .select({
      personId: spaceCoreContributorUpdates.personId,
      latestUpdateAt: max(spaceCoreContributorUpdates.createdAt),
    })
    .from(spaceCoreContributorUpdates)
    .where(eq(spaceCoreContributorUpdates.spaceId, spaceId))
    .groupBy(spaceCoreContributorUpdates.personId);

  const latestUpdateAtByPersonId: Record<number, string> = {};
  for (const row of rows) {
    const latestUpdateAt = row.latestUpdateAt
      ? new Date(row.latestUpdateAt)
      : null;
    if (!latestUpdateAt || Number.isNaN(latestUpdateAt.getTime())) continue;
    latestUpdateAtByPersonId[row.personId] = latestUpdateAt.toISOString();
  }
  return latestUpdateAtByPersonId;
}

export async function getSpaceCoreContributorByDocumentId(
  { documentId }: { documentId: number },
  { db }: DbConfig,
): Promise<CoreContributorRecord | null> {
  const [row] = await db
    .select()
    .from(spaceCoreContributors)
    .where(eq(spaceCoreContributors.documentId, documentId))
    .limit(1);
  if (!row) return null;

  const [space, personRow, document] = await Promise.all([
    db
      .select({ slug: spaces.slug })
      .from(spaces)
      .where(eq(spaces.id, row.spaceId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({
        id: people.id,
        slug: people.slug,
        name: people.name,
        surname: people.surname,
        nickname: people.nickname,
        avatarUrl: people.avatarUrl,
        address: people.address,
      })
      .from(people)
      .where(eq(people.id, row.personId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({ slug: documents.slug })
      .from(documents)
      .where(eq(documents.id, row.documentId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (!space || !personRow) return null;
  return mapRow(
    row,
    {
      spaceSlug: space.slug,
      documentSlug: document?.slug ?? null,
      person: mapPerson(personRow),
    },
    new Date(),
  );
}
