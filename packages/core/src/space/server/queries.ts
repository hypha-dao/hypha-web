import {
  asc,
  eq,
  inArray,
  sql,
  and,
  isNull,
  not,
  getTableColumns,
} from 'drizzle-orm';
import {
  memberships,
  Space as DbSpace,
  spaces,
} from '@hypha-platform/storage-postgres';
import { DbConfig } from '@hypha-platform/core/server';
import type { PaginatedResponse, PaginationParams } from '../../common/types';
import type { Space } from '../types';
import { mapDbSpaceToSpace } from './map-db-space';

type FindAllSpacesProps = {
  search?: string;
  parentOnly?: boolean;
  omitSandbox?: boolean;
  omitArchived?: boolean;
};

export const findAllSpaces = async (
  { db }: DbConfig,
  {
    search,
    parentOnly = true,
    omitSandbox = false,
    omitArchived = false,
  }: FindAllSpacesProps,
) => {
  const results = await db
    .select({
      id: spaces.id,
      logoUrl: spaces.logoUrl,
      ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
      ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
      leadImage: spaces.leadImage,
      title: spaces.title,
      description: spaces.description,
      slug: spaces.slug,
      web3SpaceId: spaces.web3SpaceId,
      links: spaces.links,
      categories: spaces.categories,
      parentId: spaces.parentId,
      createdAt: spaces.createdAt,
      updatedAt: spaces.updatedAt,
      address: spaces.address,
      flags: spaces.flags,
      chatRoomId: spaces.chatRoomId,
      pipelineEnabled: spaces.pipelineEnabled,
      taskBoardEnabled: spaces.taskBoardEnabled,
      screenLayout: spaces.screenLayout,
      theme: spaces.theme,
      latitude: spaces.latitude,
      longitude: spaces.longitude,
      locationLabel: spaces.locationLabel,
      locationSource: spaces.locationSource,
      locatedAt: spaces.locatedAt,
    })
    .from(spaces)
    .where(
      and(
        eq(spaces.isArchived, false),
        parentOnly ? isNull(spaces.parentId) : undefined,
        omitSandbox
          ? not(sql`${spaces.flags} @> '["sandbox"]'::jsonb`)
          : undefined,
        omitArchived
          ? not(sql`${spaces.flags} @> '["archived"]'::jsonb`)
          : undefined,
        search
          ? sql`(
              -- Full-text search for exact word matches (highest priority)
              (setweight(to_tsvector('english', ${spaces.title}), 'A') ||
               setweight(to_tsvector('english', ${spaces.description}), 'B')
              ) @@ plainto_tsquery('english', ${search})
              OR
              -- Partial word matching with ILIKE (case-insensitive)
              ${spaces.title} ILIKE ${'%' + search + '%'}
              OR
              ${spaces.description} ILIKE ${'%' + search + '%'}
            )`
          : undefined,
      ),
    )
    .orderBy(asc(spaces.title));

  return results;
};

export const findSpaceById = async (
  { id }: { id: number },
  { db }: DbConfig,
) => {
  const [space] = await db.select().from(spaces).where(eq(spaces.id, id));
  return space ? space : null;
};

export const findSpaceByAddress = async (
  { address }: { address: string },
  { db }: DbConfig,
) => {
  const [space] = await db
    .select()
    .from(spaces)
    .where(eq(sql`upper(${spaces.address})`, address.toUpperCase()));
  return space ? space : null;
};

export const findSpaceByWeb3Id = async (
  { id }: { id: number },
  { db }: DbConfig,
): Promise<Space | null> => {
  const [space] = await db
    .select()
    .from(spaces)
    .where(eq(spaces.web3SpaceId, id));
  return space ? mapDbSpaceToSpace(space) : null;
};

export const findParentSpaceById = async (
  { id }: { id?: number | null },
  { db }: DbConfig,
) => {
  if (!id) return null;
  return await findSpaceById({ id }, { db });
};

type FindSpaceBySlugInput = { slug: string };

/** Minimal space row for access checks and slug-scoped tools (avoids loading relations). */
export const findSpaceHostFieldsBySlug = async (
  { slug }: FindSpaceBySlugInput,
  { db }: DbConfig,
) => {
  const row = await db.query.spaces.findFirst({
    columns: {
      id: true,
      slug: true,
      title: true,
      parentId: true,
      web3SpaceId: true,
      chatRoomId: true,
      pipelineEnabled: true,
    },
    where: (spaces, { eq }) => eq(spaces.slug, slug),
  });
  return row ?? null;
};

/** Reverse-lookup: which space owns this Matrix room (its general chat room). */
export const findSpaceHostFieldsByChatRoomId = async (
  { roomId }: { roomId: string },
  { db }: DbConfig,
) => {
  const trimmed = roomId.trim();
  if (!trimmed) return null;

  const row = await db.query.spaces.findFirst({
    columns: {
      id: true,
      slug: true,
      title: true,
      parentId: true,
      web3SpaceId: true,
      chatRoomId: true,
    },
    where: (spaces, { eq }) => eq(spaces.chatRoomId, trimmed),
  });
  return row ?? null;
};

export const findSpaceBySlug = async (
  { slug }: FindSpaceBySlugInput,
  { db }: DbConfig,
): Promise<(Space & { subspaces: Space[] }) | null> => {
  const response = await db.query.spaces.findFirst({
    where: (spaces, { eq }) => eq(spaces.slug, slug),
    with: {
      subspaces: true,
      members: true,
      documents: true,
    },
  });

  if (!response) return null;

  const { subspaces, members, documents, ...spaceRow } = response;

  return {
    ...mapDbSpaceToSpace(spaceRow),
    subspaces: (subspaces ?? []).map(mapDbSpaceToSpace),
    members,
    documents,
  } as Space & { subspaces: Space[] };
};

/**
 * Space row only. Screen changes and the space layout need the shell
 * (title, banner, screen layout), not every member and document.
 */
export const findSpaceShellBySlug = async (
  { slug }: FindSpaceBySlugInput,
  { db }: DbConfig,
): Promise<Space | null> => {
  const response = await db.query.spaces.findFirst({
    where: (spaces, { eq }) => eq(spaces.slug, slug),
  });
  if (!response) return null;
  return mapDbSpaceToSpace(response);
};

type CheckSpaceSlugExistsInput = { slug: string };

export const checkSpaceSlugExists = async (
  { slug }: CheckSpaceSlugExistsInput,
  { db }: DbConfig,
): Promise<{ exists: boolean; spaceId?: number }> => {
  const response = await db.query.spaces.findFirst({
    where: (spaces, { eq }) => eq(spaces.slug, slug),
  });

  const exists = !!response;
  const spaceId = response?.id;
  return { exists, spaceId };
};

type FindAllSpacesByMemberIdInput = {
  memberId: number;
  parentOnly?: boolean;
};
export const findAllSpacesByMemberId = async (
  { memberId, parentOnly = true }: FindAllSpacesByMemberIdInput,
  { db }: DbConfig,
) => {
  const results = await db
    .select()
    .from(spaces)
    .innerJoin(memberships, eq(memberships.spaceId, spaces.id))
    .where(
      and(
        eq(memberships.personId, memberId),
        eq(spaces.isArchived, false),
        parentOnly ? isNull(spaces.parentId) : undefined,
      ),
    )
    .orderBy(asc(spaces.title));

  return results.map((row) => row.spaces);
};

type FindAllSpacesByWeb3SpaceIdsInput = {
  web3SpaceIds: number[];
  parentOnly?: boolean;
};
export const findAllSpacesByWeb3SpaceIds = async (
  { web3SpaceIds, parentOnly = true }: FindAllSpacesByWeb3SpaceIdsInput,
  { db }: DbConfig,
) => {
  const results = await db
    .select()
    .from(spaces)
    .where(
      and(
        inArray(spaces.web3SpaceId, web3SpaceIds),
        eq(spaces.isArchived, false),
        parentOnly ? isNull(spaces.parentId) : undefined,
      ),
    )
    .orderBy(asc(spaces.title));

  return results;
};

type FindAllSpacesBySlugsInput = {
  slugs: string[];
  parentOnly?: boolean;
};
export const findAllSpacesBySlugs = async (
  { slugs, parentOnly = true }: FindAllSpacesBySlugsInput,
  { db }: DbConfig,
) => {
  if (slugs.length === 0) {
    return [];
  }

  const results = await db
    .select()
    .from(spaces)
    .where(
      and(
        inArray(spaces.slug, slugs),
        eq(spaces.isArchived, false),
        parentOnly ? isNull(spaces.parentId) : undefined,
      ),
    )
    .orderBy(asc(spaces.title));

  return results;
};

/** Which of the slugs have a Space row, archived ones included. */
export const findExistingSlugs = async (
  slugs: readonly string[],
  { db }: DbConfig,
): Promise<Set<string>> => {
  if (slugs.length === 0) return new Set();
  const rows = await db
    .select({ slug: spaces.slug })
    .from(spaces)
    .where(inArray(spaces.slug, [...slugs]));
  return new Set(rows.map((row) => row.slug));
};

type FindAllOrganizationSpacesForNodeByIdInput = {
  id?: number | null;
};
export const findAllOrganizationSpacesForNodeById = async (
  { id }: FindAllOrganizationSpacesForNodeByIdInput,
  { db }: DbConfig,
) => {
  if (!id) return [];

  const columns = getTableColumns(spaces);
  const columnEntires = Object.entries(columns);
  const recordNames = columnEntires.map(([_, v]) => v.name);

  const columnsSql = sql.raw(recordNames.join(', '));
  const columnsWithAliasSql = sql.raw(
    recordNames.map((name) => `i.${name}`).join(', '),
  );
  const query = sql`
WITH RECURSIVE upward_tree AS (
  SELECT ${columnsSql}, 0 as level
  FROM ${spaces}
  WHERE ${spaces.id} = ${id}
  UNION ALL
  SELECT ${columnsWithAliasSql}, ut.level - 1
  FROM ${spaces} i
  INNER JOIN upward_tree ut
    ON i.id = ut.parent_id
  WHERE ut.parent_id IS NOT NULL
),
downward_tree AS (
  SELECT ${columnsSql}, 0 as level
  FROM upward_tree
  WHERE parent_id IS NULL
  UNION ALL
  SELECT ${columnsWithAliasSql}, dt.level + 1
  FROM ${spaces} i
  INNER JOIN downward_tree dt
    ON i.parent_id = dt.id
)
SELECT * FROM downward_tree
ORDER BY level, id;
`;
  const results = await db.execute(query);

  return results.rows.map((record) => {
    const space: Partial<Space> = {};
    for (const [name, column] of columnEntires) {
      space[name as keyof Space] = record[column.name] as any;
    }
    return space as Space;
  });
};

const getSpaceDefaultFields = () => {
  return {
    id: spaces.id,
    logoUrl: spaces.logoUrl,
    ecosystemLogoUrlLight: spaces.ecosystemLogoUrlLight,
    ecosystemLogoUrlDark: spaces.ecosystemLogoUrlDark,
    leadImage: spaces.leadImage,
    title: spaces.title,
    description: spaces.description,
    slug: spaces.slug,
    web3SpaceId: spaces.web3SpaceId,
    links: spaces.links,
    categories: spaces.categories,
    parentId: spaces.parentId,
    createdAt: spaces.createdAt,
    updatedAt: spaces.updatedAt,
    address: spaces.address,
    flags: spaces.flags,
    isArchived: spaces.isArchived,
    total: sql<number>`cast(count(*) over() as integer)`,
  };
};

export const findSpaceByAddresses = async (
  addresses: string[],
  {
    pagination,
    searchTerm,
  }: { pagination?: PaginationParams<Space>; searchTerm?: string },
  { db }: DbConfig,
): Promise<PaginatedResponse<Space>> => {
  const uniqueAddresses = Array.from(
    new Set(addresses.map((addr) => addr.toUpperCase())),
  );

  const hasPagination =
    pagination?.page != null && pagination?.pageSize != null;
  const page = pagination?.page ?? 1;
  const pageSize = pagination?.pageSize ?? uniqueAddresses.length;
  const offset = hasPagination ? (page - 1) * pageSize : 0;

  const whereConditions = [
    inArray(sql`upper(${spaces.address})`, uniqueAddresses),
    eq(spaces.isArchived, false),
  ];

  if (searchTerm) {
    const term = `%${searchTerm}%`;
    whereConditions.push(
      sql`(${spaces.title} ILIKE ${term} OR ${spaces.description} ILIKE ${term})`,
    );
  }

  const [totalResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(spaces)
    .where(and(...whereConditions));

  const total = Number(totalResult?.count ?? 0);
  const totalPages = hasPagination ? Math.ceil(total / pageSize) : 1;
  const hasNextPage = hasPagination ? page < totalPages : false;
  const hasPreviousPage = hasPagination ? page > 1 : false;

  type ResultRow = Partial<Space> & { total: number };
  const resultQuery = db
    .select(getSpaceDefaultFields())
    .from(spaces)
    .where(and(...whereConditions));

  const result = hasPagination
    ? ((await resultQuery.offset(offset).limit(pageSize)) as ResultRow[])
    : ((await resultQuery) as ResultRow[]);

  return {
    data: result.map((row) => {
      const { total, ...space } = row;
      return space as Space;
    }),
    pagination: {
      total,
      page,
      pageSize: hasPagination ? pageSize : total,
      totalPages,
      hasNextPage,
      hasPreviousPage,
    },
  };
};

/**
 * A space and its direct sub-spaces, without the member rows and without the documents that
 * `findSpaceBySlug` loads. For readers that expose neither.
 */
export const findSpaceWithSubspacesBySlug = async (
  { slug }: FindSpaceBySlugInput,
  { db }: DbConfig,
): Promise<(Space & { subspaces: Space[] }) | null> => {
  const response = await db.query.spaces.findFirst({
    where: (spaces, { eq }) => eq(spaces.slug, slug),
    with: { subspaces: true },
  });
  if (!response) return null;
  const { subspaces, ...spaceRow } = response;
  return {
    ...mapDbSpaceToSpace(spaceRow),
    subspaces: (subspaces ?? []).map(mapDbSpaceToSpace),
  } as Space & { subspaces: Space[] };
};
