import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import {
  getSpaceCoreContributorByPersonSlug,
  listSpaceCoreContributorUpdates,
} from '../../data-access/core-contributors';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import type { OriginView } from '../../origin';

const listSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    handle: z.string().trim().min(1).max(120),
    since: z.coerce.date().optional(),
    until: z.coerce.date().optional(),
    paging: z.object({
      offset: z.number().int().min(0),
      limit: z.number().int().min(1).max(50),
    }),
  })
  .strict();

export type ListCoreContributorUpdatesInput = z.input<typeof listSchema>;

export type CoreContributorUpdateItem = {
  createdAt: string;
  text: string;
  links: { label: string; url: string }[];
  origin: OriginView;
};

export type ListCoreContributorUpdatesData = {
  spaceSlug: string;
  handle: string;
  name: string;
  items: CoreContributorUpdateItem[];
  total: number;
  asOf: string;
};

/**
 * Feature function "list core contributor updates": the activity of one core
 * contributor in a space the caller may see, newest first, optionally narrowed
 * by a time window. The space's access is the whole gate, as for the detail page.
 */
export async function listCoreContributorUpdates(
  input: ListCoreContributorUpdatesInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListCoreContributorUpdatesData } | Failure> {
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure(
      'invalid_input',
      field === 'handle'
        ? 'The handle is required.'
        : field === 'since' || field === 'until'
        ? 'since and until must be ISO 8601 instants.'
        : 'The space slug is required.',
      { field },
    );
  }
  const { spaceSlug, handle, since, until, paging } = parsed.data;

  const host = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!host) return failure('not_found', 'Space not found');

  const decision = await decideSpaceAccess(host, ctx, {
    publicData: 'open',
  });
  if (decision.outcome === 'none') {
    return decision.failure.code === 'access_check_failed'
      ? decision.failure
      : failure('not_found', 'Space not found');
  }

  const detail = await getSpaceCoreContributorByPersonSlug(ctx, {
    spaceSlug,
    personSlug: handle,
  });
  if (!detail) return failure('not_found', 'Core contributor not found');

  const listing = await listSpaceCoreContributorUpdates(ctx, {
    spaceId: detail.roles[0]!.spaceId,
    personId: detail.person.id,
    since,
    until,
    offset: paging.offset,
    limit: paging.limit,
  });

  return {
    ok: true,
    data: {
      spaceSlug,
      handle: detail.person.slug,
      name:
        [detail.person.name, detail.person.surname]
          .filter(Boolean)
          .join(' ')
          .trim() ||
        detail.person.nickname?.trim() ||
        detail.person.slug,
      items: listing.items.map((row) => ({
        createdAt: row.createdAt,
        text: row.text,
        links: row.links,
        origin: row.origin,
      })),
      total: listing.total,
      asOf: new Date().toISOString(),
    },
  };
}
