import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import { listSpaceCoreContributors } from '../../data-access/core-contributors';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import {
  CORE_CONTRIBUTOR_LIST_STATUSES,
  roleMatchesCoreContributorListStatus,
} from '../../space-core-contributors/list';
import { coreContributorDisplayName } from '../../space-core-contributors/types';
import type { CoreContributorStatus } from '../../space-core-contributors/constants';

const listSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    query: z.string().trim().min(1).max(100).optional(),
    status: z.enum(CORE_CONTRIBUTOR_LIST_STATUSES).optional(),
  })
  .strict();

export type ListCoreContributorsInput = z.input<typeof listSchema>;

export type CoreContributorListItem = {
  handle: string;
  name: string;
  isMe: boolean;
  roles: { title: string; status: CoreContributorStatus }[];
};

export type ListCoreContributorsData = {
  spaceSlug: string;
  items: CoreContributorListItem[];
  asOf: string;
};

/**
 * Feature function "list core contributors": the people who hold a core contributor
 * role in one space the caller may see, identified by handle (profile slug), never
 * by person id. The space's access is the whole gate, as for the detail page.
 */
export async function listCoreContributors(
  input: ListCoreContributorsInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListCoreContributorsData } | Failure> {
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) {
    return failure('invalid_input', 'The space slug is required.', {
      field: 'spaceSlug',
    });
  }
  const { spaceSlug, query, status } = parsed.data;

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

  const overview = await listSpaceCoreContributors(ctx, { spaceSlug });
  if (!overview) return failure('not_found', 'Space not found');

  const callerId = ctx.actor.kind === 'user' ? ctx.actor.person.id : null;
  const needle = query?.toLocaleLowerCase('en');
  const byPerson = new Map<number, CoreContributorListItem>();
  for (const role of overview.contributors) {
    if (!roleMatchesCoreContributorListStatus(role, status)) continue;
    const handle = role.person.slug;
    const name = coreContributorDisplayName(role.person);
    if (
      needle &&
      !handle.toLocaleLowerCase('en').includes(needle) &&
      !name.toLocaleLowerCase('en').includes(needle)
    ) {
      continue;
    }
    const existing = byPerson.get(role.person.id);
    if (existing) {
      existing.roles.push({ title: role.roleTitle, status: role.status });
    } else {
      byPerson.set(role.person.id, {
        handle,
        name,
        isMe: callerId !== null && role.person.id === callerId,
        roles: [{ title: role.roleTitle, status: role.status }],
      });
    }
  }

  const items = [...byPerson.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'en'),
  );

  return {
    ok: true,
    data: {
      spaceSlug,
      items,
      asOf: new Date().toISOString(),
    },
  };
}
