import type { DbConfig } from '../../common/server/types';
import { eq, sql, and, asc, desc, inArray, SQL } from 'drizzle-orm';

import {
  documents,
  Document as DbDocument,
  spaces,
  people,
  Space as DbSpace,
  tokenUpdates,
  tokens,
} from '@hypha-platform/storage-postgres';

import { DocumentState } from '../types';
import {
  DirectionType,
  type FilterParams,
  type Order,
  type PaginationParams,
} from '../../common/types';
import { Document } from '../types';
import { extractExchangeDepositEscrowId } from '../exchange-deposit-marker';
import { alias } from 'drizzle-orm/pg-core';
import {
  personColumns,
  type PublicProfileRow,
} from '../../people/server/queries';

type CreatorType = {
  id?: number;
  avatarUrl?: string;
  name?: string;
  surname?: string;
  type?: 'person' | 'space';
  address?: string;
};

type PersonCreatorFields = {
  id?: number;
  avatarUrl?: string | null;
  name?: string | null;
  surname?: string | null;
  address?: string | null;
};

export const mapToDocument = (
  dbDocument: DbDocument,
  personCreator?: PersonCreatorFields | null,
  spaceCreator?: DbSpace | null,
): Document & { creator?: CreatorType } => {
  let actualCreator: CreatorType | undefined;

  const isInviteSpace = dbDocument.title === 'Invite Space';

  if (isInviteSpace && spaceCreator) {
    actualCreator = {
      avatarUrl: spaceCreator.logoUrl || '',
      name: spaceCreator.title || '',
      surname: '',
      type: 'space',
      address: spaceCreator.address as string,
    };
  } else if (personCreator) {
    actualCreator = {
      id: personCreator.id,
      avatarUrl: personCreator.avatarUrl || '',
      name: personCreator.name || '',
      surname: personCreator.surname || '',
      type: 'person',
      address: personCreator.address as string,
    };
  } else if (spaceCreator) {
    actualCreator = {
      avatarUrl: spaceCreator.logoUrl || '',
      name: spaceCreator.title || '',
      surname: '',
      type: 'space',
      address: spaceCreator.address as string,
    };
  }

  return {
    id: dbDocument.id,
    creatorId: dbDocument.creatorId,
    title: dbDocument.title ?? '',
    description: dbDocument.description ?? undefined,
    slug: dbDocument.slug ?? '',
    state: dbDocument.state as DocumentState,
    leadImage: dbDocument.leadImage || '',
    videoUrl: dbDocument.videoUrl?.trim() || null,
    attachments: dbDocument.attachments || [],
    createdAt: dbDocument.createdAt,
    updatedAt: dbDocument.updatedAt,
    web3ProposalId: dbDocument.web3ProposalId,
    creator: actualCreator,
    label: dbDocument.label || '',
    chatRoomId: dbDocument.chatRoomId ?? null,
  };
};

export type FindDocumentByIdInput = {
  id: number;
};

export const findDocumentById = async (
  { id }: FindDocumentByIdInput,
  { db }: DbConfig,
) => {
  const spaceCreator = alias(spaces, 'space_creator');

  const result = await db
    .select({
      document: documents,
      personCreator: personColumns(),
      spaceCreator: spaceCreator,
    })
    .from(documents)
    .leftJoin(people, eq(documents.creatorId, people.id))
    .leftJoin(spaceCreator, eq(documents.creatorId, spaceCreator.id))
    .where(eq(documents.id, id))
    .limit(1);

  return result[0]
    ? mapToDocument(
        result[0].document,
        result[0].personCreator ?? undefined,
        result[0].spaceCreator ?? undefined,
      )
    : null;
};

export interface FindDocumentWithSpaceByIdInput {
  id: number;
}

export const findDocumentWithSpaceById = async (
  { id }: FindDocumentWithSpaceByIdInput,
  { db }: DbConfig,
) => {
  const spaceCreator = alias(spaces, 'space_creator');

  const result = await db
    .select({
      document: documents,
      space: spaces,
      personCreator: personColumns(),
      spaceCreator: spaceCreator,
    })
    .from(documents)
    .innerJoin(spaces, eq(documents.spaceId, spaces.id))
    .leftJoin(people, eq(documents.creatorId, people.id))
    .leftJoin(spaceCreator, eq(documents.creatorId, spaceCreator.id))
    .where(eq(documents.web3ProposalId, id))
    .limit(1);

  return result[0]
    ? mapToDocument(
        result[0].document,
        result[0].personCreator ?? undefined,
        result[0].spaceCreator ?? undefined,
      )
    : null;
};

export const findDocumentWithSpaceByIdRaw = async (
  { id }: FindDocumentWithSpaceByIdInput,
  { db }: DbConfig,
) => {
  const spaceCreator = alias(spaces, 'space_creator');

  const result = await db
    .select({
      document: documents,
      space: spaces,
      personCreator: personColumns(),
      spaceCreator: spaceCreator,
    })
    .from(documents)
    .innerJoin(spaces, eq(documents.spaceId, spaces.id))
    .leftJoin(people, eq(documents.creatorId, people.id))
    .leftJoin(spaceCreator, eq(documents.creatorId, spaceCreator.id))
    .where(eq(documents.web3ProposalId, id))
    .limit(1);

  return result[0] ?? null;
};

export type FindDocumentBySlugInput = {
  slug: string;
};

export const findDocumentBySlug = async (
  { slug }: FindDocumentBySlugInput,
  { db }: DbConfig,
) => {
  const spaceCreator = alias(spaces, 'space_creator');

  const result = await db
    .select({
      document: documents,
      personCreator: personColumns(),
      spaceCreator: spaceCreator,
    })
    .from(documents)
    .leftJoin(people, eq(documents.creatorId, people.id))
    .leftJoin(spaceCreator, eq(documents.creatorId, spaceCreator.id))
    .where(eq(documents.slug, slug))
    .limit(1);

  return result[0]
    ? mapToDocument(
        result[0].document,
        result[0].personCreator ?? undefined,
        result[0].spaceCreator ?? undefined,
      )
    : null;
};

export const findAllDocuments = async ({ db }: DbConfig) => {
  const spaceCreator = alias(spaces, 'space_creator');

  const results = await db
    .select({
      document: documents,
      personCreator: personColumns(),
      spaceCreator: spaceCreator,
    })
    .from(documents)
    .leftJoin(people, eq(documents.creatorId, people.id))
    .leftJoin(spaceCreator, eq(documents.creatorId, spaceCreator.id));

  return results.map((row) =>
    mapToDocument(
      row.document,
      row.personCreator ?? undefined,
      row.spaceCreator ?? undefined,
    ),
  );
};

export type FindAllDocumentsBySpaceSlugConfig = {
  pagination: PaginationParams<Document>;
  filter: FilterParams<Document>;
  searchTerm?: string;
} & DbConfig;

export type FindAllDocumentsBySpaceSlugInput = {
  spaceSlug: string;
};

const getDocumentColumnByFieldName = (fieldName: string) => {
  for (const [key, value] of Object.entries(documents)) {
    if (key === fieldName) {
      return value;
    }
  }
  return null;
};

const getOrderBy = (order: Order<Document>) => {
  const orderBy: Array<SQL> = [];
  order.forEach((field) => {
    const column = getDocumentColumnByFieldName(field.name);
    if (!column) {
      return;
    }
    switch (field.dir) {
      case DirectionType.ASC:
        orderBy.push(asc(column));
        break;
      case DirectionType.DESC:
        orderBy.push(desc(column));
        break;
      default:
        break;
    }
  });
  return orderBy;
};

export const findAllDocumentsBySpaceSlug = async (
  { spaceSlug }: FindAllDocumentsBySpaceSlugInput,
  { db, searchTerm, ...config }: FindAllDocumentsBySpaceSlugConfig,
) => {
  const spaceCreator = alias(spaces, 'space_creator');

  const {
    pagination: { page = 1, pageSize = 10, order = [] },
    filter = {},
  } = config;

  const offset = (page - 1) * pageSize;

  const conditions = [eq(spaces.slug, spaceSlug)];

  if (filter.state) {
    conditions.push(
      eq(
        documents.state,
        filter.state as 'discussion' | 'proposal' | 'agreement',
      ),
    );
  }
  if (searchTerm) {
    conditions.push(
      sql`(
            setweight(to_tsvector('english', ${documents.title}), 'A') ||
            setweight(to_tsvector('english', ${documents.description}), 'B')
          ) @@ plainto_tsquery('english', ${searchTerm})`,
    );
  }

  const orderBy = getOrderBy(order);

  const base = db
    .select({
      document: documents,
      personCreator: personColumns(),
      spaceCreator: spaceCreator,
      total: sql<number>`cast(count(*) over() as integer)`,
    })
    .from(documents)
    .innerJoin(spaces, eq(documents.spaceId, spaces.id))
    .leftJoin(people, eq(documents.creatorId, people.id))
    .leftJoin(spaceCreator, eq(documents.creatorId, spaceCreator.id))
    .where(and(...conditions));

  const results = await (orderBy.length > 0 ? base.orderBy(...orderBy) : base)
    .limit(pageSize)
    .offset(offset);

  const total = results.length > 0 ? results[0]?.total ?? 0 : 0;
  const totalPages = Math.ceil(total / pageSize);

  return {
    data: results.map((result) =>
      mapToDocument(
        result.document,
        result.personCreator ?? undefined,
        result.spaceCreator ?? undefined,
      ),
    ),
    pagination: {
      total,
      page,
      pageSize,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

export const findMostRecentDocuments = async ({ db }: DbConfig) => {
  const spaceCreator = alias(spaces, 'space_creator');

  const results = await db
    .select({
      document: documents,
      personCreator: personColumns(),
      spaceCreator: spaceCreator,
    })
    .from(documents)
    .leftJoin(people, eq(documents.creatorId, people.id))
    .leftJoin(spaceCreator, eq(documents.creatorId, spaceCreator.id))
    .orderBy(desc(documents.createdAt))
    .limit(1);

  const firstResult = results[0];
  return firstResult
    ? mapToDocument(
        firstResult.document,
        firstResult.personCreator ?? undefined,
        firstResult.spaceCreator ?? undefined,
      )
    : null;
};

export type FindAllDocumentsBySpaceSlugWithoutPaginationInput = {
  spaceSlug: string;
  filter?: FilterParams<Document>;
  searchTerm?: string;
  order?: Order<Document>;
};

export const findAllDocumentsBySpaceSlugWithoutPagination = async (
  {
    spaceSlug,
    filter = {},
    searchTerm,
    order = [],
  }: FindAllDocumentsBySpaceSlugWithoutPaginationInput,
  { db }: DbConfig,
) => {
  const spaceCreator = alias(spaces, 'space_creator');

  const conditions = [eq(spaces.slug, spaceSlug)];

  if (filter.state) {
    conditions.push(
      eq(
        documents.state,
        filter.state as 'discussion' | 'proposal' | 'agreement',
      ),
    );
  }

  if (searchTerm) {
    conditions.push(
      sql`(
        setweight(to_tsvector('english', ${documents.title}), 'A') ||
        setweight(to_tsvector('english', ${documents.description}), 'B')
      ) @@ plainto_tsquery('english', ${searchTerm})`,
    );
  }

  const orderBy = getOrderBy(order);

  const base = db
    .select({
      document: documents,
      personCreator: personColumns(),
      spaceCreator: spaceCreator,
    })
    .from(documents)
    .innerJoin(spaces, eq(documents.spaceId, spaces.id))
    .leftJoin(people, eq(documents.creatorId, people.id))
    .leftJoin(spaceCreator, eq(documents.creatorId, spaceCreator.id))
    .where(and(...conditions));

  const results = await (orderBy.length > 0 ? base.orderBy(...orderBy) : base);

  return results.map((result) =>
    mapToDocument(
      result.document,
      result.personCreator ?? undefined,
      result.spaceCreator ?? undefined,
    ),
  );
};

/**
 * Find the single token row linked to an on-chain proposal id
 * (`agreementWeb3Id`). Used by the server-side token-linking webhook to
 * backfill `tokens.address` after a deploy proposal executes — independent of
 * any browser being open.
 */
export const findTokenByAgreementWeb3Id = async (
  { agreementWeb3Id }: { agreementWeb3Id: number },
  { db }: DbConfig,
) => {
  const matches = await db
    .select()
    .from(tokens)
    .where(eq(tokens.agreementWeb3Id, agreementWeb3Id))
    .limit(2);

  if (matches.length === 0) {
    return null;
  }
  if (matches.length > 1) {
    throw new Error(
      `Multiple tokens found with agreementWeb3Id: ${agreementWeb3Id}; refusing ambiguous lookup`,
    );
  }

  return matches[0] ?? null;
};

export const findTokenUpdateByDocumentId = async (
  documentId: number,
  { db }: DbConfig,
) => {
  const [tokenUpdate] = await db
    .select()
    .from(tokenUpdates)
    .where(eq(tokenUpdates.documentId, documentId))
    .limit(1);
  return tokenUpdate || null;
};

export const findTokenUpdateByAddress = async (
  tokenAddress: string,
  { db }: DbConfig,
) => {
  const normalized = tokenAddress.trim().toLowerCase();
  const [tokenUpdate] = await db
    .select()
    .from(tokenUpdates)
    .where(sql`lower(${tokenUpdates.tokenAddress}) = ${normalized}`)
    .limit(1);
  return tokenUpdate || null;
};

/**
 * Return escrow ids that already have an open "Exchange-Deposit" agreement
 * linked to a given space. Used by the space-page escrow deposit banner to
 * avoid showing (and allowing) a duplicate proposal for the same escrow.
 *
 * Only reads the description's structured marker, so stale agreements with a
 * malformed description are ignored.
 */
export const findExchangeDepositEscrowIdsBySpaceId = async (
  spaceId: number,
  { db }: DbConfig,
): Promise<string[]> => {
  const rows = await db
    .select({ description: documents.description })
    .from(documents)
    .where(
      and(
        eq(documents.spaceId, spaceId),
        eq(documents.label, 'Exchange-Deposit'),
      ),
    );

  const escrowIds = new Set<string>();
  for (const row of rows) {
    const id = extractExchangeDepositEscrowId(row.description);
    if (id) escrowIds.add(id);
  }
  return Array.from(escrowIds);
};

/** Pending token update for a space + contract (avoids wrong row when same address exists elsewhere). */
export const findTokenUpdateForSpaceTokenAddress = async (
  spaceId: number,
  tokenAddress: string,
  { db }: DbConfig,
) => {
  const normalized = tokenAddress.trim().toLowerCase();
  const [row] = await db
    .select({ tokenUpdate: tokenUpdates })
    .from(tokenUpdates)
    .innerJoin(
      tokens,
      and(
        eq(tokens.spaceId, spaceId),
        sql`lower(${tokens.address}) = lower(${tokenUpdates.tokenAddress})`,
      ),
    )
    .where(sql`lower(${tokenUpdates.tokenAddress}) = ${normalized}`)
    .limit(1);
  return row?.tokenUpdate ?? null;
};

export type FindProposalDocumentsPageInput = {
  spaceId: number;
  /** `discussion` and `memory` rows are not proposals; callers pass proposal and/or agreement. */
  states: ('proposal' | 'agreement')[];
  searchTerm?: string;
  /** Direction of `createdAt`; ties are broken by id in the same direction. */
  direction: 'asc' | 'desc';
  offset: number;
  limit: number;
};

/**
 * One page of the proposals and agreements of a space, with a total over the same filter.
 * Unlike `findAllDocumentsBySpaceSlug` it takes an offset (a cursor keeps its meaning when the
 * page size changes), more than one state, and always has a total order, which offset paging needs.
 *
 * `author` is the row of `people` in this database that the document names, for the server only:
 * outside the Hypha channel it holds just the subject (`findAuthorProfiles` in `data-access`).
 */
export const findProposalDocumentsPage = async (
  {
    spaceId,
    states,
    searchTerm,
    direction,
    offset,
    limit,
  }: FindProposalDocumentsPageInput,
  { db }: DbConfig,
) => {
  const spaceCreator = alias(spaces, 'space_creator');
  const conditions = [
    eq(documents.spaceId, spaceId),
    inArray(documents.state, states),
  ];
  if (searchTerm) {
    conditions.push(
      // coalesce: a null title or description must not null the whole vector
      sql`(
        setweight(to_tsvector('english', coalesce(${documents.title}, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(${documents.description}, '')), 'B')
      ) @@ plainto_tsquery('english', ${searchTerm})`,
    );
  }
  const dir = direction === 'asc' ? asc : desc;

  const results = await db
    .select({
      document: documents,
      personCreator: personColumns(),
      spaceCreator: spaceCreator,
      total: sql<number>`cast(count(*) over() as integer)`,
    })
    .from(documents)
    .leftJoin(people, eq(documents.creatorId, people.id))
    .leftJoin(spaceCreator, eq(documents.creatorId, spaceCreator.id))
    .where(and(...conditions))
    .orderBy(dir(documents.createdAt), dir(documents.id))
    .limit(limit)
    .offset(offset);

  let total = results[0]?.total ?? 0;
  if (results.length === 0 && offset > 0) {
    // A page past the end has no rows to carry the window count; ask for it.
    const [counted] = await db
      .select({ total: sql<number>`cast(count(*) as integer)` })
      .from(documents)
      .where(and(...conditions));
    total = counted?.total ?? 0;
  }

  return {
    data: results.map((row) => ({
      ...mapToDocument(
        row.document,
        row.personCreator ?? undefined,
        row.spaceCreator ?? undefined,
      ),
      author: publicProfileOf(row.personCreator),
    })),
    total,
  };
};

const publicProfileOf = (
  person: PublicProfileRow | null,
): PublicProfileRow | null =>
  person && {
    sub: person.sub,
    slug: person.slug,
    name: person.name,
    surname: person.surname,
    nickname: person.nickname,
    avatarUrl: person.avatarUrl,
  };

/**
 * The few fields a vote read needs about one proposal or agreement of ONE space. Scoping by
 * space in the query means a slug of another space is simply not found.
 */
export const findProposalVoteRefBySlug = async (
  { spaceId, slug }: { spaceId: number; slug: string },
  { db }: DbConfig,
) => {
  const [row] = await db
    .select({
      web3ProposalId: documents.web3ProposalId,
      state: documents.state,
    })
    .from(documents)
    .where(
      and(
        eq(documents.spaceId, spaceId),
        eq(documents.slug, slug),
        inArray(documents.state, ['proposal', 'agreement']),
      ),
    )
    .limit(1);
  return row ?? null;
};
